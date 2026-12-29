"""Registre inaltérable des ventes et règlements (commerces et restauration).

Conformité visée : conditions ISCA (Inaltérabilité, Sécurisation, Conservation,
Archivage — CGI art. 286, I-3° bis / BOI-TVA-DECLA-30-10-30 / BOI-LETTRE-000242).

Principes :
- série continue et indépendante par boutique (``owner_id``, ``store_id``) ;
- copie figée des données de chaque vente, retour, annulation et règlement de dette ;
- aucune modification ni suppression d'une écriture scellée : les retours partiels ou
  complets, annulations et annulations de règlements créent une nouvelle inscription
  en négatif ;
- ventilation HT / TVA / TTC par taux de TVA sur les ventes, retours et clôtures ;
- empreinte SHA-256 chaînée avec l'inscription précédente et signature HMAC-SHA256
  via ``FISCAL_LEDGER_SECRET`` ;
- verrouillage concurrentiel par boutique (mémoire + bail distribué en base) ;
- échec bloquant (``FiscalLedgerError``) : aucun ticket définitif ne passe sans
  scellement réussi ;
- journal des événements techniques (JET) chaîné et signé (``fiscal_events``) ;
- clôtures journalières, mensuelles et annuelles incluant les périodes à zéro ;
- archivage scellé par période et archivage annuel automatique ;
- conservation légale de 6 ans après suppression du compte (``mark_retention``).

Le registre ne contient aucune donnée personnelle de client.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import html
import json
import logging
import os
import uuid
import weakref
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

try:  # Les fuseaux servent à dater les clôtures à l'heure de la boutique.
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None  # type: ignore

logger = logging.getLogger(__name__)

LEDGER_VERSION = 2
RETENTION_YEARS = 6
DEFAULT_STORE_ID = "__default__"
EDITOR_CONFIG_ID = "fiscal_editor"
FRENCH_FISCAL_COUNTRIES = {"FR", "GP", "MQ", "GF", "RE", "YT", "PM", "BL", "MF"}
EDITOR_ENV_MAP = {
    "editor_name": "FISCAL_EDITOR_NAME",
    "editor_legal_form": "FISCAL_EDITOR_LEGAL_FORM",
    "editor_siret": "FISCAL_EDITOR_SIRET",
    "editor_address": "FISCAL_EDITOR_ADDRESS",
    "signatory_name": "FISCAL_EDITOR_SIGNATORY",
    "signatory_role": "FISCAL_EDITOR_ROLE",
    "software_version": "FISCAL_SOFTWARE_VERSION",
}
EDITOR_FIELD_KEYS = tuple(EDITOR_ENV_MAP.keys())
REQUIRED_EDITOR_FIELDS = (
    "editor_name", "editor_siret", "editor_address",
    "signatory_name", "signatory_role", "software_version",
)
DEFAULT_STOCKMAN_EDITOR_CONFIG = {
    "editor_name": "Youssoupha Saer Ba (Stockman Pro)",
    "editor_legal_form": "Entreprise individuelle — RCS Compiègne 102 141 876",
    "editor_siret": "10214187600015",
    "editor_address": "19 Rue de Vez, 60800 Crépy-en-Valois, France",
    "signatory_name": "Youssoupha Saer Ba",
    "signatory_role": "Fondateur / Entrepreneur individuel",
    "software_version": "1.0.26",
}


def is_french_fiscal_country(country_code: Optional[str]) -> bool:
    return (country_code or "").strip().upper() in FRENCH_FISCAL_COUNTRIES
LEGACY_V1_STORE_ID = "__legacy_v1__"

ENTRY_SALE = "sale"
ENTRY_RETURN = "return"
ENTRY_CANCELLATION = "cancellation"
ENTRY_DEBT_PAYMENT = "debt_payment"
ENTRY_DEBT_PAYMENT_CANCELLATION = "debt_payment_cancellation"
SALE_ENTRY_TYPES = (ENTRY_SALE, ENTRY_RETURN, ENTRY_CANCELLATION)
DEBT_ENTRY_TYPES = (ENTRY_DEBT_PAYMENT, ENTRY_DEBT_PAYMENT_CANCELLATION)
PERIOD_TYPES = ("day", "month", "year")

# Codes normalisés du journal des événements techniques (JET).
EVENT_LEDGER_INIT = "LEDGER_INIT"
EVENT_PERIOD_CLOSURE = "PERIOD_CLOSURE"
EVENT_ARCHIVE_GENERATED = "ARCHIVE_GENERATED"
EVENT_INTEGRITY_CHECK = "INTEGRITY_CHECK"
EVENT_RECEIPT_DUPLICATE_PRINT = "RECEIPT_DUPLICATE_PRINT"
EVENT_TRAINING_MODE_ENABLED = "TRAINING_MODE_ENABLED"
EVENT_TRAINING_MODE_DISABLED = "TRAINING_MODE_DISABLED"
EVENT_TRAINING_SALE = "TRAINING_SALE"
EVENT_TAX_SETTINGS_CHANGED = "TAX_SETTINGS_CHANGED"
EVENT_OFFLINE_SALE_SYNCED = "OFFLINE_SALE_SYNCED"
EVENT_DEBT_PAYMENT_CANCELLED = "DEBT_PAYMENT_CANCELLED"
EVENT_RETENTION_MARKED = "RETENTION_MARKED"
EVENT_CASH_DRAWER_OPENED = "CASH_DRAWER_OPENED"

COUNTRY_TIMEZONES = {
    "FR": "Europe/Paris", "BE": "Europe/Brussels", "CH": "Europe/Zurich", "LU": "Europe/Luxembourg",
    "DE": "Europe/Berlin", "ES": "Europe/Madrid", "IT": "Europe/Rome", "PT": "Europe/Lisbon",
    "NL": "Europe/Amsterdam", "AT": "Europe/Vienna", "IE": "Europe/Dublin", "FI": "Europe/Helsinki",
    "GR": "Europe/Athens", "PL": "Europe/Warsaw", "RO": "Europe/Bucharest", "BG": "Europe/Sofia",
    "SN": "Africa/Dakar", "CI": "Africa/Abidjan", "ML": "Africa/Bamako", "BF": "Africa/Ouagadougou",
    "GN": "Africa/Conakry", "TG": "Africa/Lome", "BJ": "Africa/Porto-Novo", "NE": "Africa/Niamey",
    "CM": "Africa/Douala", "GA": "Africa/Libreville", "CG": "Africa/Brazzaville", "CD": "Africa/Kinshasa",
    "MA": "Africa/Casablanca", "TN": "Africa/Tunis", "DZ": "Africa/Algiers",
}

# Champs exclus de l'empreinte et de la signature.
_UNSIGNED_FIELDS = {"_id", "hash", "signature"}
_LOCK_TTL_SECONDS = 15
_LOCK_WAIT_SECONDS = 5.0

# Verrous asyncio indexés par boucle d'événements pour éviter tout conflit multi-boucles.
_LOOP_LOCKS: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, Dict[Tuple[str, str, str], asyncio.Lock]]" = (
    weakref.WeakKeyDictionary()
)

# Les ventes reprises d'un ancien logiciel (source « import ») n'ont pas été encaissées avec
# Stockman : elles n'entrent pas au registre et la vérification ne les réclame pas.
RECORDED_SALES = {"source": {"$ne": "import"}}


class FiscalLedgerError(RuntimeError):
    """Erreur bloquante lors de l'inscription ou du scellement dans le registre fiscal."""


def normalize_store_id(store_id: Optional[str]) -> str:
    cleaned = str(store_id or "").strip()
    return cleaned if cleaned else DEFAULT_STORE_ID


def _store_match(store_id: str) -> Any:
    if store_id == DEFAULT_STORE_ID:
        return {"$in": [None, "", DEFAULT_STORE_ID]}
    return store_id


def _secret() -> Optional[bytes]:
    value = (os.environ.get("FISCAL_LEDGER_SECRET") or "").strip()
    return value.encode("utf-8") if value else None


def is_signed() -> bool:
    return _secret() is not None


def timezone_for_country(country_code: Optional[str]) -> str:
    return COUNTRY_TIMEZONES.get((country_code or "").upper(), "UTC")


def _zone(name: Optional[str]):
    if ZoneInfo is None or not name or name == "UTC":
        return timezone.utc
    try:
        return ZoneInfo(name)
    except Exception:  # données de fuseaux absentes du serveur
        return timezone.utc


def _as_utc(value: Any) -> datetime:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            value = None
    if not isinstance(value, datetime):
        value = datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _iso(value: Any) -> str:
    # MongoDB ne garde que les millisecondes : on s'y tient pour que l'empreinte reste stable.
    return _as_utc(value).isoformat(timespec="milliseconds")


def _money(value: Any) -> float:
    try:
        return round(float(value or 0), 2)
    except (TypeError, ValueError):
        return 0.0


def _rate_key(rate: Any) -> str:
    value = round(max(0.0, float(rate or 0.0)), 4)
    return f"{value:g}"


def _canonical(payload: Dict[str, Any]) -> bytes:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str).encode("utf-8")


def _seal(document: Dict[str, Any]) -> Dict[str, Any]:
    """Ajoute l'empreinte SHA-256 et la signature HMAC calculées sur tout le contenu."""
    content = _canonical({key: value for key, value in document.items() if key not in _UNSIGNED_FIELDS})
    document["hash"] = hashlib.sha256(content).hexdigest()
    secret = _secret()
    document["signature"] = hmac.new(secret, content, hashlib.sha256).hexdigest() if secret else None
    return document


def _seal_problem(document: Dict[str, Any]) -> Optional[str]:
    content = _canonical({key: value for key, value in document.items() if key not in _UNSIGNED_FIELDS})
    if hashlib.sha256(content).hexdigest() != document.get("hash"):
        return "empreinte invalide : le contenu a été modifié"
    secret = _secret()
    if secret and document.get("signature"):
        expected = hmac.new(secret, content, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, document["signature"]):
            return "signature invalide : le contenu a été modifié"
    elif secret and not document.get("signature"):
        return "signature absente"
    return None


def _get_local_lock(kind: str, owner_id: str, store_id: str) -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    bucket = _LOOP_LOCKS.get(loop)
    if bucket is None:
        bucket = {}
        _LOOP_LOCKS[loop] = bucket
    key = (kind, owner_id, store_id)
    lock = bucket.get(key)
    if lock is None:
        lock = asyncio.Lock()
        bucket[key] = lock
    return lock


@asynccontextmanager
async def _acquire_distributed_lock(counter_coll, owner_id: str, store_id: str, kind: str, timezone_name: Optional[str] = None):
    """Verrou combiné mémoire + bail atomique en base pour garantir une chaîne strictement linéaire."""
    local_lock = _get_local_lock(kind, owner_id, store_id)
    async with local_lock:
        await counter_coll.update_one(
            {"owner_id": owner_id, "store_id": store_id},
            {"$setOnInsert": {
                "seq": 0,
                "timezone": timezone_name or "UTC",
                "version": LEDGER_VERSION,
                "started_at": datetime.now(timezone.utc),
            }},
            upsert=True,
        )
        token = uuid.uuid4().hex
        deadline = asyncio.get_running_loop().time() + _LOCK_WAIT_SECONDS
        acquired = False
        while True:
            now = datetime.now(timezone.utc)
            lease_until = now + timedelta(seconds=_LOCK_TTL_SECONDS)
            doc = await counter_coll.find_one_and_update(
                {
                    "owner_id": owner_id,
                    "store_id": store_id,
                    "$or": [
                        {"lock_until": {"$exists": False}},
                        {"lock_until": None},
                        {"lock_until": {"$lt": now}},
                    ],
                },
                {"$set": {"lock_token": token, "lock_until": lease_until}},
                return_document=True,
            )
            if doc:
                acquired = True
                break
            if asyncio.get_running_loop().time() >= deadline:
                break
            await asyncio.sleep(0.05)
        if not acquired:
            raise FiscalLedgerError("Le registre fiscal est momentanément occupé : réessayez l'opération.")
        try:
            yield
        finally:
            await counter_coll.update_one(
                {"owner_id": owner_id, "store_id": store_id, "lock_token": token},
                {"$unset": {"lock_token": "", "lock_until": ""}},
            )


def compute_tax_breakdown(
    items: Optional[List[Dict[str, Any]]],
    *,
    tax_mode: str = "ttc",
    discount_amount: float = 0.0,
    total_ttc: Optional[float] = None,
    tax_total: Optional[float] = None,
) -> Dict[str, Dict[str, float]]:
    """Ventile les bases HT, montants de TVA et totaux TTC par taux de TVA."""
    mode = "ht" if tax_mode == "ht" else "ttc"
    raw_items = [item for item in (items or []) if isinstance(item, dict) and not item.get("voided")]
    if not raw_items:
        return {}

    subtotal = round(sum(_money(item.get("total")) for item in raw_items), 2)
    discount = round(max(0.0, min(_money(discount_amount), subtotal)), 2) if subtotal > 0 else 0.0
    remaining_discount = discount
    buckets: Dict[str, Dict[str, float]] = {}

    for index, item in enumerate(raw_items):
        line_total = _money(item.get("total"))
        if line_total <= 0 and _money(item.get("tax_amount")) == 0:
            continue
        if discount <= 0 or line_total <= 0:
            allocated_discount = 0.0
        elif index == len(raw_items) - 1:
            allocated_discount = min(line_total, max(0.0, remaining_discount))
        else:
            allocated_discount = min(
                line_total,
                round(discount * line_total / subtotal, 2) if subtotal > 0 else 0.0,
            )
        remaining_discount = round(max(0.0, remaining_discount - allocated_discount), 2)
        net_line = round(max(0.0, line_total - allocated_discount), 2)
        rate = round(max(0.0, float(item.get("tax_rate") or 0.0)), 4)

        has_explicit_tax = item.get("tax_amount") is not None
        if has_explicit_tax:
            line_tax = _money(item.get("tax_amount"))
        elif rate <= 0:
            line_tax = 0.0
        elif mode == "ttc":
            line_tax = round(net_line * rate / (100.0 + rate), 2)
        else:
            line_tax = round(net_line * rate / 100.0, 2)

        if mode == "ttc":
            line_ttc = net_line
            line_ht = round(line_ttc - line_tax, 2)
        else:
            line_ht = net_line
            line_ttc = round(line_ht + line_tax, 2)

        key = _rate_key(rate)
        bucket = buckets.setdefault(key, {"rate": rate, "base_ht": 0.0, "tax_amount": 0.0, "total_ttc": 0.0})
        bucket["base_ht"] = round(bucket["base_ht"] + line_ht, 2)
        bucket["tax_amount"] = round(bucket["tax_amount"] + line_tax, 2)
        bucket["total_ttc"] = round(bucket["total_ttc"] + line_ttc, 2)

    if tax_total is not None and buckets:
        expected_tax = _money(tax_total)
        actual_tax = round(sum(b["tax_amount"] for b in buckets.values()), 2)
        diff = round(expected_tax - actual_tax, 2)
        if 0 < abs(diff) <= 0.05:
            taxable_keys = [k for k, b in buckets.items() if b["rate"] > 0]
            if taxable_keys:
                target_key = max(taxable_keys, key=lambda k: abs(buckets[k]["base_ht"]))
                target = buckets[target_key]
                target["tax_amount"] = round(target["tax_amount"] + diff, 2)
                if mode == "ttc":
                    target["base_ht"] = round(target["total_ttc"] - target["tax_amount"], 2)
                else:
                    target["total_ttc"] = round(target["base_ht"] + target["tax_amount"], 2)

    # Tri par taux croissant pour un résultat canonique et lisible.
    return {k: buckets[k] for k in sorted(buckets.keys(), key=lambda key: buckets[key]["rate"])}


def _merge_tax_breakdown(target: Dict[str, Dict[str, float]], source: Dict[str, Any], sign: int) -> None:
    for key, raw in (source or {}).items():
        if not isinstance(raw, dict):
            continue
        rate = round(max(0.0, float(raw.get("rate") or 0.0)), 4)
        bucket = target.setdefault(key, {"rate": rate, "base_ht": 0.0, "tax_amount": 0.0, "total_ttc": 0.0})
        bucket["base_ht"] = round(bucket["base_ht"] + sign * _money(raw.get("base_ht")), 2)
        bucket["tax_amount"] = round(bucket["tax_amount"] + sign * _money(raw.get("tax_amount")), 2)
        bucket["total_ttc"] = round(bucket["total_ttc"] + sign * _money(raw.get("total_ttc")), 2)


def _sale_snapshot(sale: Dict[str, Any]) -> Dict[str, Any]:
    """Copie figée des données de la vente, sans donnée personnelle de client."""
    items = []
    for item in sale.get("items") or []:
        items.append({
            "product_id": item.get("product_id"),
            "name": item.get("product_name"),
            "quantity": item.get("quantity"),
            "unit_price": _money(item.get("selling_price")),
            "discount": _money(item.get("discount_amount")),
            "total": _money(item.get("total")),
            "tax_rate": _money(item.get("tax_rate")),
            "tax_amount": _money(item.get("tax_amount")),
        })
    payments = [
        {"method": payment.get("method"), "amount": _money(payment.get("amount"))}
        for payment in (sale.get("payments") or [])
        if isinstance(payment, dict)
    ]
    tax_mode = "ht" if sale.get("tax_mode") == "ht" else "ttc"
    discount_amount = _money(sale.get("discount_amount"))
    tax_total = _money(sale.get("tax_total"))
    total_ttc = _money(sale.get("total_amount"))
    by_tax_rate = compute_tax_breakdown(
        sale.get("items") or [],
        tax_mode=tax_mode,
        discount_amount=discount_amount,
        total_ttc=total_ttc,
        tax_total=tax_total,
    )
    return {
        "store_id": sale.get("store_id"),
        "terminal_id": sale.get("terminal_id"),
        "source": sale.get("source") or "physical",
        "created_at": _iso(sale.get("created_at")),
        "offline_occurred_at": _iso(sale["offline_occurred_at"]) if sale.get("offline_occurred_at") else None,
        "is_training": bool(sale.get("is_training")),
        "total_ttc": total_ttc,
        "subtotal_ht": _money(sale.get("subtotal_ht")),
        "tax_total": tax_total,
        "tax_mode": tax_mode,
        "by_tax_rate": by_tax_rate,
        "discount_amount": discount_amount,
        "payment_method": sale.get("payment_method"),
        "payments": payments,
        "items": items,
    }


def _reconstruct_original_sale(sale: Dict[str, Any]) -> Dict[str, Any]:
    """Reconstruit les données d'origine d'une vente ayant déjà subi des retours (reprise historique)."""
    returns = sale.get("returns") or []
    if not returns:
        return dict(sale)
    reconstructed = dict(sale)
    items = []
    for item in sale.get("items") or []:
        copy_item = dict(item)
        orig_qty = copy_item.get("original_quantity")
        ret_qty = float(copy_item.get("returned_quantity") or 0)
        cur_qty = float(copy_item.get("quantity") or 0)
        target_qty = float(orig_qty) if orig_qty is not None else round(cur_qty + ret_qty, 4)
        if target_qty > 0 and cur_qty > 0:
            ratio = target_qty / cur_qty
            copy_item["total"] = _money(_money(copy_item.get("total")) * ratio)
            if copy_item.get("tax_amount") is not None:
                copy_item["tax_amount"] = _money(_money(copy_item.get("tax_amount")) * ratio)
        elif target_qty > 0 and cur_qty <= 0:
            copy_item["total"] = _money(_money(copy_item.get("selling_price")) * target_qty)
            rate = max(0.0, float(copy_item.get("tax_rate") or 0.0))
            if rate > 0:
                if (sale.get("tax_mode") or "ttc") == "ttc":
                    copy_item["tax_amount"] = _money(copy_item["total"] * rate / (100.0 + rate))
                else:
                    copy_item["tax_amount"] = _money(copy_item["total"] * rate / 100.0)
        copy_item["quantity"] = target_qty
        items.append(copy_item)
    reconstructed["items"] = items
    returned_total = _money(sale.get("returned_total")) or round(sum(_money(r.get("total_refund")) for r in returns), 2)
    orig_total = sale.get("original_total_amount")
    reconstructed["total_amount"] = _money(orig_total if orig_total is not None else (_money(sale.get("total_amount")) + returned_total))
    tax_refunds = round(sum(_money(r.get("tax_refund")) for r in returns), 2)
    reconstructed["tax_total"] = round(_money(sale.get("tax_total")) + tax_refunds, 2)
    tax_mode = "ht" if sale.get("tax_mode") == "ht" else "ttc"
    reconstructed["subtotal_ht"] = (
        round(reconstructed["total_amount"] - reconstructed["tax_total"], 2)
        if tax_mode == "ttc"
        else round(sum(_money(i.get("total")) for i in items), 2)
    )
    if sale.get("payments"):
        payments = [dict(p) for p in sale.get("payments") or [] if isinstance(p, dict)]
        refund_by_method: Dict[str, float] = {}
        for ret in returns:
            for rp in ret.get("payments") or []:
                m = str(rp.get("method") or "cash")
                refund_by_method[m] = round(refund_by_method.get(m, 0.0) + _money(rp.get("amount")), 2)
        for p in payments:
            m = str(p.get("method") or "cash")
            if m in refund_by_method:
                p["amount"] = round(_money(p.get("amount")) + refund_by_method.pop(m), 2)
        for m, amt in refund_by_method.items():
            if amt > 0:
                payments.append({"method": m, "amount": amt})
        reconstructed["payments"] = payments
    reconstructed["status"] = "completed"
    return reconstructed


def _return_snapshot(sale: Dict[str, Any], return_record: Dict[str, Any]) -> Dict[str, Any]:
    """Copie figée d'un retour produit (partiel ou total), en montant positif (signé -1 par l'écriture)."""
    tax_mode = "ht" if sale.get("tax_mode") == "ht" else "ttc"
    total_refund = _money(return_record.get("total_refund"))
    tax_refund = _money(return_record.get("tax_refund"))
    items = []
    for item in return_record.get("items") or []:
        items.append({
            "product_id": item.get("product_id"),
            "name": item.get("product_name") or item.get("name"),
            "quantity": item.get("quantity"),
            "total": _money(item.get("refund_amount") if item.get("refund_amount") is not None else item.get("total")),
            "tax_rate": _money(item.get("tax_rate")),
            "tax_amount": _money(item.get("tax_amount")),
        })
    raw_breakdown = return_record.get("tax_breakdown")
    if isinstance(raw_breakdown, dict) and raw_breakdown:
        by_tax_rate = {
            str(k): {
                "rate": round(max(0.0, float(v.get("rate") or 0.0)), 4),
                "base_ht": _money(v.get("base_ht")),
                "tax_amount": _money(v.get("tax_amount")),
                "total_ttc": _money(v.get("total_ttc")),
            }
            for k, v in raw_breakdown.items()
            if isinstance(v, dict)
        }
        by_tax_rate = {k: by_tax_rate[k] for k in sorted(by_tax_rate.keys(), key=lambda key: by_tax_rate[key]["rate"])}
    else:
        by_tax_rate = compute_tax_breakdown(items, tax_mode=tax_mode, total_ttc=total_refund, tax_total=tax_refund)

    if return_record.get("subtotal_ht_refund") is not None:
        subtotal_ht = _money(return_record.get("subtotal_ht_refund"))
    else:
        subtotal_ht = round(total_refund - tax_refund, 2)

    payments = [
        {"method": str(p.get("method") or "cash"), "amount": _money(p.get("amount"))}
        for p in (return_record.get("payments") or [])
        if isinstance(p, dict) and _money(p.get("amount")) > 0
    ]
    if not payments and total_refund > 0:
        payments = [{"method": str(sale.get("payment_method") or "cash"), "amount": total_refund}]

    return {
        "store_id": sale.get("store_id"),
        "terminal_id": sale.get("terminal_id"),
        "source": sale.get("source") or "physical",
        "return_id": return_record.get("return_id"),
        "created_at": _iso(return_record.get("created_at") or datetime.now(timezone.utc)),
        "total_ttc": total_refund,
        "subtotal_ht": subtotal_ht,
        "tax_total": tax_refund,
        "tax_mode": tax_mode,
        "by_tax_rate": by_tax_rate,
        "discount_amount": 0.0,
        "payment_method": payments[0]["method"] if payments else (sale.get("payment_method") or "cash"),
        "payments": payments,
        "items": items,
        "restock": bool(return_record.get("restock", True)),
        "reason": return_record.get("reason"),
    }


def _debt_payment_snapshot(payment: Dict[str, Any]) -> Dict[str, Any]:
    """Copie figée d'un règlement de dette client, sans donnée personnelle."""
    return {
        "payment_id": payment.get("payment_id"),
        "store_id": payment.get("store_id"),
        "created_at": _iso(payment.get("created_at") or datetime.now(timezone.utc)),
        "amount": _money(payment.get("amount")),
        "payment_method": str(payment.get("payment_method") or "cash").strip().lower() or "cash",
        "source": payment.get("source") or "physical",
        "ecommerce_order_id": payment.get("ecommerce_order_id"),
    }


def _scale_breakdown(by_tax_rate: Dict[str, Any], ratio: float) -> Dict[str, Dict[str, float]]:
    out: Dict[str, Dict[str, float]] = {}
    for key, bucket in (by_tax_rate or {}).items():
        if not isinstance(bucket, dict):
            continue
        out[key] = {
            "rate": round(max(0.0, float(bucket.get("rate") or 0.0)), 4),
            "base_ht": round(_money(bucket.get("base_ht")) * ratio, 2),
            "tax_amount": round(_money(bucket.get("tax_amount")) * ratio, 2),
            "total_ttc": round(_money(bucket.get("total_ttc")) * ratio, 2),
        }
    return out


# ---------------------------------------------------------------------------
# Index et migration sécurisée v1 -> v2
# ---------------------------------------------------------------------------
async def _drop_index_if_exact_keys(collection, target_keys: List[Tuple[str, int]]) -> None:
    if not hasattr(collection, "index_information"):
        return
    try:
        info = await collection.index_information()
    except Exception:
        return
    for name, spec in (info or {}).items():
        if name == "_id_":
            continue
        keys = [(k, int(v) if isinstance(v, (int, float)) else v) for k, v in (spec.get("key") or [])]
        if keys == target_keys:
            try:
                await collection.drop_index(name)
                logger.info("Fiscal ledger migration: dropped legacy index %s on %s", name, getattr(collection, "name", ""))
            except Exception as exc:
                logger.warning("Fiscal ledger migration: unable to drop index %s: %s", name, exc)


async def ensure_indexes(db) -> None:
    # Migration sécurisée des anciens index v1 limités à owner_id (sans store_id).
    await _drop_index_if_exact_keys(db.fiscal_counters, [("owner_id", 1)])
    await _drop_index_if_exact_keys(db.fiscal_ledger, [("owner_id", 1), ("seq", 1)])
    await _drop_index_if_exact_keys(db.fiscal_ledger, [("owner_id", 1), ("sale_id", 1), ("type", 1)])
    await _drop_index_if_exact_keys(db.fiscal_closures, [("owner_id", 1), ("period_type", 1), ("period_key", 1)])
    await _drop_index_if_exact_keys(db.fiscal_archives, [("owner_id", 1), ("period_type", 1), ("period_key", 1)])

    # Les compteurs ne sont pas scellés : les éventuels compteurs v1 reçoivent l'étiquette dédiée.
    await db.fiscal_counters.update_many(
        {"$or": [{"store_id": {"$exists": False}}, {"store_id": None}]},
        {"$set": {"store_id": LEGACY_V1_STORE_ID}},
    )

    await db.fiscal_ledger.create_index([("owner_id", 1), ("store_id", 1), ("seq", 1)], unique=True)
    await db.fiscal_ledger.create_index(
        [("owner_id", 1), ("store_id", 1), ("ref_key", 1)],
        unique=True,
        partialFilterExpression={"ref_key": {"$exists": True}},
    )
    await db.fiscal_ledger.create_index([("owner_id", 1), ("store_id", 1), ("day", 1)])
    await db.fiscal_counters.create_index([("owner_id", 1), ("store_id", 1)], unique=True)
    await db.fiscal_closures.create_index(
        [("owner_id", 1), ("store_id", 1), ("period_type", 1), ("period_key", 1)],
        unique=True,
    )
    await db.fiscal_archives.create_index(
        [("owner_id", 1), ("store_id", 1), ("period_type", 1), ("period_key", 1)],
        unique=True,
    )
    await db.fiscal_events.create_index([("owner_id", 1), ("store_id", 1), ("seq", 1)], unique=True)
    await db.fiscal_events.create_index([("owner_id", 1), ("store_id", 1), ("occurred_at", -1)])
    await db.fiscal_event_counters.create_index([("owner_id", 1), ("store_id", 1)], unique=True)
    await db.fiscal_retention.create_index([("owner_id", 1)], unique=True)


# ---------------------------------------------------------------------------
# Journal des événements techniques (JET)
# ---------------------------------------------------------------------------
async def record_event(
    db,
    owner_id: str,
    store_id: Optional[str],
    event_code: str,
    description: str,
    *,
    category: str = "fiscal",
    actor_id: Optional[str] = None,
    actor_name: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
    timezone_name: Optional[str] = None,
    occurred_at: Any = None,
) -> Dict[str, Any]:
    """Inscrit un événement chaîné et signé dans le journal des événements techniques (JET)."""
    sid = normalize_store_id(store_id)
    async with _acquire_distributed_lock(db.fiscal_event_counters, owner_id, sid, "events", timezone_name):
        counter = await db.fiscal_event_counters.find_one({"owner_id": owner_id, "store_id": sid}) or {}
        zone_name = counter.get("timezone") or timezone_name or "UTC"
        seq = int(counter.get("seq") or 0) + 1
        previous = None
        if seq > 1:
            previous = await db.fiscal_events.find_one({"owner_id": owner_id, "store_id": sid, "seq": seq - 1}, {"_id": 0})
            if not previous:
                raise FiscalLedgerError(f"Chaînage du journal des événements rompu avant le n° {seq}.")
        moment = _as_utc(occurred_at or datetime.now(timezone.utc))
        event_doc: Dict[str, Any] = {
            "version": LEDGER_VERSION,
            "owner_id": owner_id,
            "store_id": sid,
            "seq": seq,
            "event_code": str(event_code).strip().upper(),
            "category": str(category or "fiscal").strip().lower(),
            "description": str(description or "").strip()[:500],
            "occurred_at": _iso(moment),
            "recorded_at": _iso(datetime.now(timezone.utc)),
            "day": moment.astimezone(_zone(zone_name)).strftime("%Y-%m-%d"),
            "timezone": zone_name,
            "actor_id": actor_id,
            "actor_name": actor_name,
            "details": details or {},
            "prev_hash": (previous or {}).get("hash"),
        }
        _seal(event_doc)
        await db.fiscal_events.insert_one(dict(event_doc))
        await db.fiscal_event_counters.update_one(
            {"owner_id": owner_id, "store_id": sid},
            {"$set": {"seq": seq, "timezone": zone_name, "version": LEDGER_VERSION}},
            upsert=True,
        )
        return event_doc


async def _insert_many_safe(collection, docs: List[Dict[str, Any]]) -> None:
    """Insère un lot de documents en une requête MongoDB (repli sur insert_one si collection simulée)."""
    if not docs:
        return
    if len(docs) == 1 or not hasattr(collection, "insert_many"):
        for doc in docs:
            await collection.insert_one(dict(doc))
        return
    await collection.insert_many([dict(doc) for doc in docs])


async def record_events_batch(
    db,
    owner_id: str,
    store_id: Optional[str],
    events: List[Dict[str, Any]],
    *,
    timezone_name: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Inscrit un lot d'événements chaînés et signés dans le JET en un seul verrou et un seul lot MongoDB."""
    if not events:
        return []
    sid = normalize_store_id(store_id)
    async with _acquire_distributed_lock(db.fiscal_event_counters, owner_id, sid, "events", timezone_name):
        counter = await db.fiscal_event_counters.find_one({"owner_id": owner_id, "store_id": sid}) or {}
        zone_name = counter.get("timezone") or timezone_name or "UTC"
        zone = _zone(zone_name)
        seq = int(counter.get("seq") or 0)
        prev_hash: Optional[str] = None
        if seq > 0:
            previous = await db.fiscal_events.find_one(
                {"owner_id": owner_id, "store_id": sid, "seq": seq},
                {"_id": 0, "hash": 1},
            )
            if not previous:
                raise FiscalLedgerError(f"Chaînage du journal des événements rompu avant le n° {seq + 1}.")
            prev_hash = previous.get("hash")

        recorded_now = _iso(datetime.now(timezone.utc))
        created_docs: List[Dict[str, Any]] = []
        for item in events:
            seq += 1
            moment = _as_utc(item.get("occurred_at") or datetime.now(timezone.utc))
            event_doc: Dict[str, Any] = {
                "version": LEDGER_VERSION,
                "owner_id": owner_id,
                "store_id": sid,
                "seq": seq,
                "event_code": str(item.get("event_code") or "").strip().upper(),
                "category": str(item.get("category") or "fiscal").strip().lower(),
                "description": str(item.get("description") or "").strip()[:500],
                "occurred_at": _iso(moment),
                "recorded_at": recorded_now,
                "day": moment.astimezone(zone).strftime("%Y-%m-%d"),
                "timezone": zone_name,
                "actor_id": item.get("actor_id"),
                "actor_name": item.get("actor_name"),
                "details": item.get("details") or {},
                "prev_hash": prev_hash,
            }
            _seal(event_doc)
            prev_hash = event_doc["hash"]
            created_docs.append(event_doc)

        await _insert_many_safe(db.fiscal_events, created_docs)
        await db.fiscal_event_counters.update_one(
            {"owner_id": owner_id, "store_id": sid},
            {"$set": {"seq": seq, "timezone": zone_name, "version": LEDGER_VERSION}},
            upsert=True,
        )
        return created_docs


async def list_events(db, owner_id: str, store_id: Optional[str], limit: int = 100) -> List[Dict[str, Any]]:
    sid = normalize_store_id(store_id)
    capped = max(1, min(int(limit or 100), 500))
    return await db.fiscal_events.find(
        {"owner_id": owner_id, "store_id": sid},
        {"_id": 0},
    ).sort("seq", -1).limit(capped).to_list(None)


# ---------------------------------------------------------------------------
# Compteur et écriture atomique du registre
# ---------------------------------------------------------------------------
async def _get_counter(db, owner_id: str, store_id: str, timezone_name: Optional[str]) -> Dict[str, Any]:
    await db.fiscal_counters.update_one(
        {"owner_id": owner_id, "store_id": store_id},
        {"$setOnInsert": {
            "seq": 0,
            "timezone": timezone_name or "UTC",
            "version": LEDGER_VERSION,
            "started_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )
    return await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": store_id}) or {}


async def _append_locked(
    db,
    owner_id: str,
    store_id: str,
    entry_type: str,
    *,
    ref_key: str,
    occurred_at: Any,
    timezone_name: Optional[str],
    sale_id: Optional[str] = None,
    return_id: Optional[str] = None,
    payment_id: Optional[str] = None,
    sale_snapshot: Optional[Dict[str, Any]] = None,
    debt_snapshot: Optional[Dict[str, Any]] = None,
    amount: float = 0.0,
    debt_payment_amount: float = 0.0,
    actor_id: Optional[str] = None,
    reason: Optional[str] = None,
    training: bool = False,
    backfilled: bool = False,
    offline_occurred_at: Any = None,
) -> Dict[str, Any]:
    """Ajoute une inscription chaînée. Doit être appelée sous le verrou de la boutique."""
    existing = await db.fiscal_ledger.find_one(
        {"owner_id": owner_id, "store_id": store_id, "ref_key": ref_key},
        {"_id": 0},
    )
    if existing:
        return existing

    counter = await _get_counter(db, owner_id, store_id, timezone_name)
    zone_name = counter.get("timezone") or timezone_name or "UTC"
    seq = int(counter.get("seq") or 0) + 1
    previous: Optional[Dict[str, Any]] = None
    if seq > 1:
        previous = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": store_id, "seq": seq - 1},
            {"_id": 0},
        )
        if previous is None:
            raise FiscalLedgerError(
                f"Inscription précédente n° {seq - 1} introuvable pour la boutique {store_id} : écriture refusée."
            )

    moment = _as_utc(occurred_at)
    prev_cumulative = _money((previous or {}).get("cumulative_total"))
    prev_debt_cumulative = _money((previous or {}).get("cumulative_debt_payments"))
    clean_amount = 0.0 if training else _money(amount)
    clean_debt = 0.0 if training else _money(debt_payment_amount)

    entry: Dict[str, Any] = {
        "version": LEDGER_VERSION,
        "owner_id": owner_id,
        "store_id": store_id,
        "seq": seq,
        "type": entry_type,
        "ref_key": ref_key,
        "sale_id": sale_id,
        "return_id": return_id,
        "payment_id": payment_id,
        "occurred_at": _iso(moment),
        "recorded_at": _iso(datetime.now(timezone.utc)),
        "offline_occurred_at": _iso(offline_occurred_at) if offline_occurred_at else None,
        "day": moment.astimezone(_zone(zone_name)).strftime("%Y-%m-%d"),
        "timezone": zone_name,
        "actor_id": actor_id,
        "reason": reason,
        "training": bool(training),
        "backfilled": bool(backfilled),
        "amount": clean_amount,
        "cumulative_total": round(prev_cumulative + clean_amount, 2),
        "debt_payment_amount": clean_debt,
        "cumulative_debt_payments": round(prev_debt_cumulative + clean_debt, 2),
        "sale": sale_snapshot,
        "debt_payment": debt_snapshot,
        "prev_hash": (previous or {}).get("hash"),
        "chain_gap": False,
    }
    _seal(entry)
    await db.fiscal_ledger.insert_one(dict(entry))
    await db.fiscal_counters.update_one(
        {"owner_id": owner_id, "store_id": store_id},
        {"$set": {"seq": seq, "timezone": zone_name, "version": LEDGER_VERSION}},
    )
    return entry


async def _backfill_locked(
    db,
    owner_id: str,
    store_id: str,
    timezone_name: Optional[str],
    *,
    skip_sale_id: Optional[str] = None,
    skip_payment_id: Optional[str] = None,
) -> int:
    """Première utilisation d'une boutique : reprend l'historique existant dans l'ordre chronologique."""
    sm = _store_match(store_id)
    sales = await db.sales.find(
        {"user_id": owner_id, "store_id": sm, "status": {"$in": ["completed", "cancelled"]}, **RECORDED_SALES},
        {"_id": 0},
    ).to_list(None)
    payments = await db.customer_payments.find(
        {"user_id": owner_id, "store_id": sm},
        {"_id": 0},
    ).to_list(None)

    events: List[Tuple[datetime, int, str, Any, Any]] = []
    for sale in sales:
        sid = sale.get("sale_id")
        if not sid or (skip_sale_id and sid == skip_sale_id):
            continue
        orig_sale = _reconstruct_original_sale(sale)
        events.append((_as_utc(sale.get("created_at")), 0, ENTRY_SALE, orig_sale, None))
        returned_sum = 0.0
        for ret in sale.get("returns") or []:
            if not isinstance(ret, dict) or not ret.get("return_id"):
                continue
            returned_sum = round(returned_sum + _money(ret.get("total_refund")), 2)
            events.append((_as_utc(ret.get("created_at") or sale.get("created_at")), 1, ENTRY_RETURN, sale, ret))
        if sale.get("status") == "cancelled":
            remaining = round(_money(orig_sale.get("total_amount")) - returned_sum, 2)
            if not (sale.get("returns") and remaining <= 0.005):
                events.append((
                    _as_utc(sale.get("cancelled_at") or sale.get("created_at")),
                    2,
                    ENTRY_CANCELLATION,
                    {"sale": sale, "remaining": remaining if sale.get("returns") else _money(orig_sale.get("total_amount")), "orig_sale": orig_sale},
                    None,
                ))

    for payment in payments:
        pid = payment.get("payment_id")
        if not pid or (skip_payment_id and pid == skip_payment_id):
            continue
        events.append((_as_utc(payment.get("created_at")), 3, ENTRY_DEBT_PAYMENT, payment, None))
        if payment.get("status") == "cancelled":
            events.append((_as_utc(payment.get("cancelled_at") or payment.get("created_at")), 4, ENTRY_DEBT_PAYMENT_CANCELLATION, payment, None))

    events.sort(key=lambda item: (item[0], item[1]))
    count = 0
    for moment, _order, entry_type, payload, extra in events:
        if entry_type == ENTRY_SALE:
            snap = _sale_snapshot(payload)
            is_train = bool(payload.get("is_training"))
            await _append_locked(
                db, owner_id, store_id, ENTRY_SALE,
                ref_key=f"sale:{payload['sale_id']}",
                sale_id=payload["sale_id"],
                sale_snapshot=snap,
                amount=snap["total_ttc"],
                occurred_at=moment,
                timezone_name=timezone_name,
                training=is_train,
                backfilled=True,
                offline_occurred_at=payload.get("offline_occurred_at"),
            )
        elif entry_type == ENTRY_RETURN:
            snap = _return_snapshot(payload, extra)
            await _append_locked(
                db, owner_id, store_id, ENTRY_RETURN,
                ref_key=f"return:{extra['return_id']}",
                sale_id=payload["sale_id"],
                return_id=extra["return_id"],
                sale_snapshot=snap,
                amount=-snap["total_ttc"],
                occurred_at=moment,
                timezone_name=timezone_name,
                actor_id=extra.get("created_by_user_id"),
                reason=extra.get("reason"),
                training=bool(payload.get("is_training")),
                backfilled=True,
            )
        elif entry_type == ENTRY_CANCELLATION:
            sale = payload["sale"]
            orig_sale = payload["orig_sale"]
            remaining = _money(payload["remaining"])
            snap = _sale_snapshot(orig_sale)
            orig_total = snap["total_ttc"]
            if remaining < orig_total and orig_total > 0:
                ratio = max(0.0, remaining / orig_total)
                snap["total_ttc"] = remaining
                snap["subtotal_ht"] = round(snap["subtotal_ht"] * ratio, 2)
                snap["tax_total"] = round(snap["tax_total"] * ratio, 2)
                snap["by_tax_rate"] = _scale_breakdown(snap["by_tax_rate"], ratio)
                snap["payments"] = [{"method": p.get("method"), "amount": round(_money(p.get("amount")) * ratio, 2)} for p in snap.get("payments") or []]
            await _append_locked(
                db, owner_id, store_id, ENTRY_CANCELLATION,
                ref_key=f"cancellation:{sale['sale_id']}",
                sale_id=sale["sale_id"],
                sale_snapshot=snap,
                amount=-snap["total_ttc"],
                occurred_at=moment,
                timezone_name=timezone_name,
                actor_id=sale.get("cancelled_by_user_id"),
                reason=sale.get("cancellation_reason"),
                training=bool(sale.get("is_training")),
                backfilled=True,
            )
        elif entry_type == ENTRY_DEBT_PAYMENT:
            dsnap = _debt_payment_snapshot(payload)
            await _append_locked(
                db, owner_id, store_id, ENTRY_DEBT_PAYMENT,
                ref_key=f"debt_payment:{payload['payment_id']}",
                payment_id=payload["payment_id"],
                debt_snapshot=dsnap,
                debt_payment_amount=dsnap["amount"],
                occurred_at=moment,
                timezone_name=timezone_name,
                backfilled=True,
            )
        elif entry_type == ENTRY_DEBT_PAYMENT_CANCELLATION:
            dsnap = _debt_payment_snapshot(payload)
            await _append_locked(
                db, owner_id, store_id, ENTRY_DEBT_PAYMENT_CANCELLATION,
                ref_key=f"debt_payment_cancellation:{payload['payment_id']}",
                payment_id=payload["payment_id"],
                debt_snapshot=dsnap,
                debt_payment_amount=-dsnap["amount"],
                occurred_at=moment,
                timezone_name=timezone_name,
                actor_id=payload.get("cancelled_by_user_id"),
                reason=payload.get("cancellation_reason"),
                backfilled=True,
            )
        count += 1
    return count


async def _ensure_prepared_locked(
    db,
    owner_id: str,
    store_id: str,
    timezone_name: Optional[str],
    *,
    skip_sale_id: Optional[str] = None,
    skip_payment_id: Optional[str] = None,
) -> bool:
    """Initialise la boutique et reprend son historique si nécessaire. Retourne True si initialisée ici."""
    counter = await _get_counter(db, owner_id, store_id, timezone_name)
    if counter.get("backfill_done"):
        return False
    await db.fiscal_counters.update_one(
        {"owner_id": owner_id, "store_id": store_id},
        {"$set": {"backfill_started": True}},
    )
    count = await _backfill_locked(
        db, owner_id, store_id, timezone_name,
        skip_sale_id=skip_sale_id,
        skip_payment_id=skip_payment_id,
    )
    await db.fiscal_counters.update_one(
        {"owner_id": owner_id, "store_id": store_id},
        {"$set": {"backfill_done": True}},
    )
    await record_event(
        db, owner_id, store_id, EVENT_LEDGER_INIT,
        f"Initialisation du registre fiscal ({count} écriture(s) reprise(s)).",
        details={"backfilled_count": count, "timezone": counter.get("timezone") or timezone_name or "UTC"},
        timezone_name=timezone_name,
    )
    return True


async def is_ready(db, owner_id: str, store_id: Optional[str] = None) -> bool:
    sid = normalize_store_id(store_id)
    counter = await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": sid}, {"_id": 0, "backfill_done": 1})
    return bool(counter and counter.get("backfill_done"))


# ---------------------------------------------------------------------------
# Inscriptions publiques (toutes bloquantes — lèvent FiscalLedgerError)
# ---------------------------------------------------------------------------
async def record_sale(
    db,
    owner_id: str,
    store_id: Optional[str],
    sale: Dict[str, Any],
    *,
    timezone_name: Optional[str] = None,
    actor_id: Optional[str] = None,
    training: bool = False,
) -> Optional[Dict[str, Any]]:
    """Inscrit une vente terminée (ou d'entraînement explicite) de manière bloquante."""
    if sale.get("source") == RECORDED_SALES["source"]["$ne"]:
        return None
    sale_id = sale.get("sale_id")
    if not sale_id:
        raise FiscalLedgerError("Impossible d'inscrire une vente sans identifiant.")
    sid = normalize_store_id(store_id or sale.get("store_id"))
    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "ledger", timezone_name):
        await _ensure_prepared_locked(db, owner_id, sid, timezone_name, skip_sale_id=sale_id)
        sale_with_flag = {**sale, "is_training": bool(training or sale.get("is_training"))}
        snapshot = _sale_snapshot(sale_with_flag)
        entry = await _append_locked(
            db, owner_id, sid, ENTRY_SALE,
            ref_key=f"sale:{sale_id}",
            sale_id=sale_id,
            sale_snapshot=snapshot,
            amount=snapshot["total_ttc"],
            occurred_at=sale.get("created_at"),
            timezone_name=timezone_name,
            actor_id=actor_id,
            training=bool(training),
            offline_occurred_at=sale.get("offline_occurred_at"),
        )
    await ensure_closures(db, owner_id, sid)
    return entry


async def record_return(
    db,
    owner_id: str,
    store_id: Optional[str],
    sale: Dict[str, Any],
    return_record: Dict[str, Any],
    *,
    timezone_name: Optional[str] = None,
    actor_id: Optional[str] = None,
    reason: Optional[str] = None,
) -> Dict[str, Any]:
    """Inscrit un retour produit (partiel ou final) en négatif sans modifier la vente d'origine."""
    sale_id = sale.get("sale_id")
    return_id = (return_record or {}).get("return_id")
    if not sale_id or not return_id:
        raise FiscalLedgerError("Impossible d'inscrire un retour sans identifiant de vente et de retour.")
    sid = normalize_store_id(store_id or sale.get("store_id"))
    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "ledger", timezone_name):
        await _ensure_prepared_locked(db, owner_id, sid, timezone_name)
        original = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": sid, "ref_key": f"sale:{sale_id}"},
            {"_id": 0},
        )
        if not original:
            orig_sale = _reconstruct_original_sale(sale)
            orig_snap = _sale_snapshot(orig_sale)
            original = await _append_locked(
                db, owner_id, sid, ENTRY_SALE,
                ref_key=f"sale:{sale_id}",
                sale_id=sale_id,
                sale_snapshot=orig_snap,
                amount=orig_snap["total_ttc"],
                occurred_at=sale.get("created_at"),
                timezone_name=timezone_name,
                training=bool(sale.get("is_training")),
                backfilled=True,
            )
        snapshot = _return_snapshot(sale, return_record)
        entry = await _append_locked(
            db, owner_id, sid, ENTRY_RETURN,
            ref_key=f"return:{return_id}",
            sale_id=sale_id,
            return_id=return_id,
            sale_snapshot=snapshot,
            amount=-snapshot["total_ttc"],
            occurred_at=return_record.get("created_at") or datetime.now(timezone.utc),
            timezone_name=timezone_name,
            actor_id=actor_id or return_record.get("created_by_user_id"),
            reason=reason or return_record.get("reason"),
            training=bool(original.get("training")),
        )
    await ensure_closures(db, owner_id, sid)
    return entry


async def record_cancellation(
    db,
    owner_id: str,
    store_id: Optional[str],
    sale: Dict[str, Any],
    *,
    timezone_name: Optional[str] = None,
    actor_id: Optional[str] = None,
    reason: Optional[str] = None,
) -> Dict[str, Any]:
    """Inscrit l'annulation directe d'une vente (ou du solde non encore retourné)."""
    sale_id = sale.get("sale_id")
    if not sale_id:
        raise FiscalLedgerError("Impossible d'inscrire une annulation sans identifiant de vente.")
    sid = normalize_store_id(store_id or sale.get("store_id"))
    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "ledger", timezone_name):
        await _ensure_prepared_locked(db, owner_id, sid, timezone_name)
        original = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": sid, "ref_key": f"sale:{sale_id}"},
            {"_id": 0},
        )
        if not original:
            orig_sale = _reconstruct_original_sale(sale)
            orig_snap = _sale_snapshot(orig_sale)
            original = await _append_locked(
                db, owner_id, sid, ENTRY_SALE,
                ref_key=f"sale:{sale_id}",
                sale_id=sale_id,
                sale_snapshot=orig_snap,
                amount=orig_snap["total_ttc"],
                occurred_at=sale.get("created_at"),
                timezone_name=timezone_name,
                training=bool(sale.get("is_training")),
                backfilled=True,
            )

        existing_cancel = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": sid, "ref_key": f"cancellation:{sale_id}"},
            {"_id": 0},
        )
        if existing_cancel:
            return existing_cancel

        # Déduit d'éventuels retours partiels déjà inscrits pour éviter toute double annulation.
        prior_returns = await db.fiscal_ledger.find(
            {"owner_id": owner_id, "store_id": sid, "sale_id": sale_id, "type": ENTRY_RETURN},
            {"_id": 0},
        ).to_list(None)
        orig_snap = dict(original.get("sale") or _sale_snapshot(sale))
        orig_total = _money(orig_snap.get("total_ttc"))
        returned_total = round(sum(_money((r.get("sale") or {}).get("total_ttc")) for r in prior_returns), 2)
        remaining_total = max(0.0, round(orig_total - returned_total, 2)) if prior_returns else orig_total
        if prior_returns and orig_total > 0:
            ratio = remaining_total / orig_total
            orig_snap["total_ttc"] = remaining_total
            orig_snap["subtotal_ht"] = round(_money(orig_snap.get("subtotal_ht")) * ratio, 2)
            orig_snap["tax_total"] = round(_money(orig_snap.get("tax_total")) * ratio, 2)
            orig_snap["by_tax_rate"] = _scale_breakdown(orig_snap.get("by_tax_rate") or {}, ratio)
            orig_snap["payments"] = [
                {"method": p.get("method"), "amount": round(_money(p.get("amount")) * ratio, 2)}
                for p in (orig_snap.get("payments") or [])
            ]

        entry = await _append_locked(
            db, owner_id, sid, ENTRY_CANCELLATION,
            ref_key=f"cancellation:{sale_id}",
            sale_id=sale_id,
            sale_snapshot=orig_snap,
            amount=-remaining_total,
            occurred_at=sale.get("cancelled_at") or datetime.now(timezone.utc),
            timezone_name=timezone_name,
            actor_id=actor_id,
            reason=reason,
            training=bool(original.get("training")),
        )
    await ensure_closures(db, owner_id, sid)
    return entry


async def record_debt_payment(
    db,
    owner_id: str,
    store_id: Optional[str],
    payment: Dict[str, Any],
    *,
    timezone_name: Optional[str] = None,
    actor_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Inscrit l'encaissement d'un règlement de dette client (hors CA pour éviter le double comptage)."""
    payment_id = payment.get("payment_id")
    if not payment_id:
        raise FiscalLedgerError("Impossible d'inscrire un règlement de dette sans identifiant.")
    sid = normalize_store_id(store_id or payment.get("store_id"))
    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "ledger", timezone_name):
        await _ensure_prepared_locked(db, owner_id, sid, timezone_name, skip_payment_id=payment_id)
        snapshot = _debt_payment_snapshot(payment)
        entry = await _append_locked(
            db, owner_id, sid, ENTRY_DEBT_PAYMENT,
            ref_key=f"debt_payment:{payment_id}",
            payment_id=payment_id,
            debt_snapshot=snapshot,
            debt_payment_amount=snapshot["amount"],
            occurred_at=payment.get("created_at") or datetime.now(timezone.utc),
            timezone_name=timezone_name,
            actor_id=actor_id,
        )
    await ensure_closures(db, owner_id, sid)
    return entry


async def record_debt_payment_cancellation(
    db,
    owner_id: str,
    store_id: Optional[str],
    payment: Dict[str, Any],
    *,
    timezone_name: Optional[str] = None,
    actor_id: Optional[str] = None,
    reason: Optional[str] = None,
) -> Dict[str, Any]:
    """Inscrit l'annulation en négatif d'un règlement de dette (sans suppression physique)."""
    payment_id = payment.get("payment_id")
    if not payment_id:
        raise FiscalLedgerError("Impossible d'inscrire l'annulation d'un règlement sans identifiant.")
    sid = normalize_store_id(store_id or payment.get("store_id"))
    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "ledger", timezone_name):
        await _ensure_prepared_locked(db, owner_id, sid, timezone_name)
        original = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": sid, "ref_key": f"debt_payment:{payment_id}"},
            {"_id": 0},
        )
        snapshot = _debt_payment_snapshot(payment)
        if not original:
            await _append_locked(
                db, owner_id, sid, ENTRY_DEBT_PAYMENT,
                ref_key=f"debt_payment:{payment_id}",
                payment_id=payment_id,
                debt_snapshot=snapshot,
                debt_payment_amount=snapshot["amount"],
                occurred_at=payment.get("created_at") or datetime.now(timezone.utc),
                timezone_name=timezone_name,
                backfilled=True,
            )
        entry = await _append_locked(
            db, owner_id, sid, ENTRY_DEBT_PAYMENT_CANCELLATION,
            ref_key=f"debt_payment_cancellation:{payment_id}",
            payment_id=payment_id,
            debt_snapshot=snapshot,
            debt_payment_amount=-snapshot["amount"],
            occurred_at=payment.get("cancelled_at") or datetime.now(timezone.utc),
            timezone_name=timezone_name,
            actor_id=actor_id,
            reason=reason or payment.get("cancellation_reason"),
        )
    await ensure_closures(db, owner_id, sid)
    return entry


# ---------------------------------------------------------------------------
# Clôtures (y compris périodes à zéro) et ventilation TVA
# ---------------------------------------------------------------------------
def _empty_totals() -> Dict[str, Any]:
    return {
        "sales_count": 0,
        "returns_count": 0,
        "cancellations_count": 0,
        "training_count": 0,
        "gross_total": 0.0,
        "returned_total": 0.0,
        "cancelled_total": 0.0,
        "net_total": 0.0,
        "subtotal_ht": 0.0,
        "tax_total": 0.0,
        "by_tax_rate": {},
        "by_payment_method": {},
        "debt_payments_count": 0,
        "debt_payments_cancelled_count": 0,
        "debt_payments_net_total": 0.0,
        "debt_payments_by_method": {},
    }


def _add_entry(totals: Dict[str, Any], entry: Dict[str, Any]) -> None:
    if entry.get("training"):
        totals["training_count"] += 1
        return

    entry_type = entry.get("type")
    if entry_type in DEBT_ENTRY_TYPES:
        dsnap = entry.get("debt_payment") or {}
        sign = -1 if entry_type == ENTRY_DEBT_PAYMENT_CANCELLATION else 1
        amt = _money(dsnap.get("amount"))
        method = str(dsnap.get("payment_method") or "cash")
        if sign > 0:
            totals["debt_payments_count"] += 1
        else:
            totals["debt_payments_cancelled_count"] += 1
        totals["debt_payments_net_total"] = round(totals["debt_payments_net_total"] + sign * amt, 2)
        totals["debt_payments_by_method"][method] = round(
            totals["debt_payments_by_method"].get(method, 0.0) + sign * amt, 2,
        )
        return

    snapshot = entry.get("sale") or {}
    sign = -1 if entry_type in (ENTRY_CANCELLATION, ENTRY_RETURN) else 1
    total = _money(snapshot.get("total_ttc"))
    tax = _money(snapshot.get("tax_total"))
    ht = _money(snapshot.get("subtotal_ht")) if snapshot.get("subtotal_ht") is not None else round(total - tax, 2)
    if entry_type == ENTRY_SALE:
        totals["sales_count"] += 1
        totals["gross_total"] = round(totals["gross_total"] + total, 2)
    elif entry_type == ENTRY_RETURN:
        totals["returns_count"] += 1
        totals["returned_total"] = round(totals["returned_total"] + total, 2)
    else:
        totals["cancellations_count"] += 1
        totals["cancelled_total"] = round(totals["cancelled_total"] + total, 2)

    totals["net_total"] = round(totals["net_total"] + sign * total, 2)
    totals["subtotal_ht"] = round(totals["subtotal_ht"] + sign * ht, 2)
    totals["tax_total"] = round(totals["tax_total"] + sign * tax, 2)

    breakdown = snapshot.get("by_tax_rate")
    if not isinstance(breakdown, dict) or not breakdown:
        breakdown = compute_tax_breakdown(
            snapshot.get("items") or [],
            tax_mode=str(snapshot.get("tax_mode") or "ttc"),
            discount_amount=_money(snapshot.get("discount_amount")),
            total_ttc=total,
            tax_total=tax,
        )
    _merge_tax_breakdown(totals["by_tax_rate"], breakdown, sign)

    payments = snapshot.get("payments") or [{"method": snapshot.get("payment_method") or "cash", "amount": total}]
    for payment in payments:
        method = str(payment.get("method") or "cash")
        totals["by_payment_method"][method] = round(
            totals["by_payment_method"].get(method, 0.0) + sign * _money(payment.get("amount")), 2,
        )


def _period_key(period_type: str, day: str) -> str:
    return {"day": day, "month": day[:7], "year": day[:4]}[period_type]


def _iter_period_keys(period_type: str, first_day: date, today: date) -> List[str]:
    """Génère toutes les clés calendaires closes entre ``first_day`` et la veille de ``today``."""
    keys: List[str] = []
    if period_type == "day":
        cursor = first_day
        while cursor < today:
            keys.append(cursor.strftime("%Y-%m-%d"))
            cursor += timedelta(days=1)
    elif period_type == "month":
        y, m = first_day.year, first_day.month
        while (y, m) < (today.year, today.month):
            keys.append(f"{y:04d}-{m:02d}")
            if m == 12:
                y, m = y + 1, 1
            else:
                m += 1
    else:
        for y in range(first_day.year, today.year):
            keys.append(f"{y:04d}")
    return keys


async def ensure_closures(
    db,
    owner_id: str,
    store_id: Optional[str] = None,
    now: Optional[datetime] = None,
) -> int:
    """Crée les clôtures manquantes (jour, mois, année), y compris les périodes à zéro."""
    sid = normalize_store_id(store_id)
    counter = await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": sid})
    if not counter:
        return 0
    zone_name = counter.get("timezone") or "UTC"
    zone = _zone(zone_name)
    now_utc = _as_utc(now or datetime.now(timezone.utc))
    today_date = now_utc.astimezone(zone).date()
    today_str = today_date.strftime("%Y-%m-%d")
    if counter.get("closures_checked_day") == today_str:
        return 0

    async with _acquire_distributed_lock(db.fiscal_counters, owner_id, sid, "closures", zone_name):
        counter = await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": sid}) or {}
        if counter.get("closures_checked_day") == today_str:
            return 0

        entries = await db.fiscal_ledger.find(
            {"owner_id": owner_id, "store_id": sid},
            {"_id": 0},
        ).sort("seq", 1).to_list(None)

        candidate_dates: List[date] = []
        if entries:
            try:
                candidate_dates.append(date.fromisoformat(entries[0]["day"]))
            except (KeyError, ValueError):
                pass
        if counter.get("started_at"):
            candidate_dates.append(_as_utc(counter["started_at"]).astimezone(zone).date())
        if not candidate_dates:
            await db.fiscal_counters.update_one(
                {"owner_id": owner_id, "store_id": sid},
                {"$set": {"closures_checked_day": today_str}},
            )
            return 0
        first_day = min(candidate_dates)

        created = 0
        new_closures: List[Dict[str, Any]] = []
        pending_events: List[Dict[str, Any]] = []
        closed_at_iso = _iso(datetime.now(timezone.utc))
        for period_type in PERIOD_TYPES:
            current_key = _period_key(period_type, today_str)
            grouped: Dict[str, List[Dict[str, Any]]] = {}
            for entry in entries:
                key = _period_key(period_type, entry["day"])
                if key < current_key:
                    grouped.setdefault(key, []).append(entry)

            existing = await db.fiscal_closures.find(
                {"owner_id": owner_id, "store_id": sid, "period_type": period_type},
                {"_id": 0},
            ).sort("period_key", 1).to_list(None)
            done = {closure["period_key"] for closure in existing}
            max_existing = existing[-1]["period_key"] if existing else ""
            previous_hash = existing[-1]["hash"] if existing else None

            # Les clôtures déjà existantes sont intouchables ; les périodes vides ne sont
            # générées qu'à partir de la dernière clôture existante pour préserver le chaînage.
            calendar_keys = _iter_period_keys(period_type, first_day, today_date)
            all_keys = sorted(set(grouped.keys()) | {k for k in calendar_keys if not max_existing or k > max_existing})

            running_cum_total = 0.0
            running_cum_debt = 0.0
            last_known_seq: Optional[int] = None
            last_known_hash: Optional[str] = None
            entry_idx = 0
            n_entries = len(entries)

            for key in all_keys:
                # Avance l'état cumulé jusqu'à la fin de la période ``key``.
                while entry_idx < n_entries and _period_key(period_type, entries[entry_idx]["day"]) <= key:
                    running_cum_total = _money(entries[entry_idx].get("cumulative_total"))
                    running_cum_debt = _money(entries[entry_idx].get("cumulative_debt_payments"))
                    last_known_seq = entries[entry_idx].get("seq")
                    last_known_hash = entries[entry_idx].get("hash")
                    entry_idx += 1

                if key in done:
                    continue

                period_entries = grouped.get(key, [])
                totals = _empty_totals()
                for entry in period_entries:
                    _add_entry(totals, entry)
                totals["by_tax_rate"] = {
                    k: totals["by_tax_rate"][k]
                    for k in sorted(totals["by_tax_rate"].keys(), key=lambda rk: totals["by_tax_rate"][rk]["rate"])
                }

                zero_activity = len(period_entries) == 0
                closure = {
                    "version": LEDGER_VERSION,
                    "owner_id": owner_id,
                    "store_id": sid,
                    "period_type": period_type,
                    "period_key": key,
                    "timezone": zone_name,
                    "closed_at": closed_at_iso,
                    "zero_activity": zero_activity,
                    "entries_count": len(period_entries),
                    "first_seq": period_entries[0]["seq"] if period_entries else last_known_seq,
                    "last_seq": period_entries[-1]["seq"] if period_entries else last_known_seq,
                    "last_entry_hash": period_entries[-1]["hash"] if period_entries else last_known_hash,
                    "cumulative_total": period_entries[-1]["cumulative_total"] if period_entries else running_cum_total,
                    "cumulative_debt_payments": (
                        _money(period_entries[-1].get("cumulative_debt_payments"))
                        if period_entries
                        else running_cum_debt
                    ),
                    "totals": totals,
                    "prev_hash": previous_hash,
                }
                _seal(closure)
                new_closures.append(closure)
                previous_hash = closure["hash"]
                created += 1
                pending_events.append({
                    "event_code": EVENT_PERIOD_CLOSURE,
                    "description": f"Clôture {period_type} {key}" + (" (aucun mouvement — zéro)" if zero_activity else f" ({len(period_entries)} écriture(s))"),
                    "details": {"period_type": period_type, "period_key": key, "zero_activity": zero_activity, "hash": closure["hash"]},
                })

        if new_closures:
            await _insert_many_safe(db.fiscal_closures, new_closures)
            await record_events_batch(db, owner_id, sid, pending_events, timezone_name=zone_name)

        await db.fiscal_counters.update_one(
            {"owner_id": owner_id, "store_id": sid},
            {"$set": {"closures_checked_day": today_str}},
        )
        return created


async def list_closures(
    db,
    owner_id: str,
    store_id: Optional[str] = None,
    period_type: Optional[str] = None,
    limit: int = 400,
) -> List[Dict[str, Any]]:
    sid = normalize_store_id(store_id)
    await ensure_closures(db, owner_id, sid)
    query: Dict[str, Any] = {"owner_id": owner_id, "store_id": sid}
    if period_type in PERIOD_TYPES:
        query["period_type"] = period_type
    return await db.fiscal_closures.find(query, {"_id": 0}).sort("period_key", -1).limit(limit).to_list(None)


# ---------------------------------------------------------------------------
# Archives et tâche planifiée
# ---------------------------------------------------------------------------
async def build_archive(
    db,
    owner_id: str,
    store_id: Optional[str],
    period_type: str,
    period_key: str,
    *,
    auto: bool = False,
    actor_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Archive scellée d'une période close (y compris à zéro), incluant ses événements JET."""
    if period_type not in PERIOD_TYPES:
        return None
    sid = normalize_store_id(store_id)
    await ensure_closures(db, owner_id, sid)
    closure = await db.fiscal_closures.find_one(
        {"owner_id": owner_id, "store_id": sid, "period_type": period_type, "period_key": period_key},
        {"_id": 0},
    )
    if not closure:
        return None

    entries: List[Dict[str, Any]] = []
    if not closure.get("zero_activity") and closure.get("first_seq") is not None and closure.get("last_seq") is not None:
        raw_entries = await db.fiscal_ledger.find(
            {"owner_id": owner_id, "store_id": sid, "seq": {"$gte": closure["first_seq"], "$lte": closure["last_seq"]}},
            {"_id": 0},
        ).sort("seq", 1).to_list(None)
        entries = [entry for entry in raw_entries if _period_key(period_type, entry["day"]) == period_key]

    all_events = await db.fiscal_events.find(
        {"owner_id": owner_id, "store_id": sid},
        {"_id": 0},
    ).sort("seq", 1).to_list(None)
    period_events = [ev for ev in all_events if _period_key(period_type, ev["day"]) == period_key]

    record = await db.fiscal_archives.find_one(
        {"owner_id": owner_id, "store_id": sid, "period_type": period_type, "period_key": period_key},
        {"_id": 0},
    )
    archive: Dict[str, Any] = {
        "format": "stockman-fiscal-archive",
        "version": LEDGER_VERSION,
        "owner_id": owner_id,
        "store_id": sid,
        "period_type": period_type,
        "period_key": period_key,
        "closure": closure,
        "entries": entries,
        "events": period_events,
    }
    _seal(archive)
    first_creation = record is None
    if first_creation:
        record = {
            "owner_id": owner_id,
            "store_id": sid,
            "period_type": period_type,
            "period_key": period_key,
            "archived_at": _iso(datetime.now(timezone.utc)),
            "auto_archived": bool(auto),
            "entries_count": len(entries),
            "events_count": len(period_events),
            "hash": archive["hash"],
            "signature": archive["signature"],
        }
        await db.fiscal_archives.insert_one(dict(record))
        await record_event(
            db, owner_id, sid, EVENT_ARCHIVE_GENERATED,
            f"Archive {'automatique ' if auto else ''}{period_type} {period_key} créée ({len(entries)} écriture(s)).",
            actor_id=actor_id,
            details={"period_type": period_type, "period_key": period_key, "auto": bool(auto), "hash": archive["hash"]},
            timezone_name=closure.get("timezone"),
        )
    elif not auto:
        await record_event(
            db, owner_id, sid, EVENT_ARCHIVE_GENERATED,
            f"Export d'archive {period_type} {period_key}.",
            actor_id=actor_id,
            details={"period_type": period_type, "period_key": period_key, "auto": False, "hash": archive["hash"]},
            timezone_name=closure.get("timezone"),
        )

    archive["archived_at"] = record["archived_at"]
    archive["auto_archived"] = bool(record.get("auto_archived"))
    archive["first_archive_hash"] = record["hash"]
    archive["matches_first_archive"] = record["hash"] == archive["hash"]
    return archive


async def run_scheduled_closures_and_archives(db, now: Optional[datetime] = None) -> Dict[str, int]:
    """Tâche planifiée : clôture toutes les périodes échues (y compris à zéro) et archive les années closes."""
    counters = await db.fiscal_counters.find(
        {"store_id": {"$exists": True, "$ne": LEGACY_V1_STORE_ID}},
        {"_id": 0, "owner_id": 1, "store_id": 1},
    ).to_list(None)
    closures_created = 0
    archives_created = 0
    errors = 0
    for counter in counters:
        owner_id = counter.get("owner_id")
        sid = counter.get("store_id")
        if not owner_id or not sid:
            continue
        try:
            closures_created += await ensure_closures(db, owner_id, sid, now=now)
            year_closures = await db.fiscal_closures.find(
                {"owner_id": owner_id, "store_id": sid, "period_type": "year"},
                {"_id": 0, "period_key": 1},
            ).to_list(None)
            for yc in year_closures:
                pkey = yc["period_key"]
                exists = await db.fiscal_archives.find_one(
                    {"owner_id": owner_id, "store_id": sid, "period_type": "year", "period_key": pkey},
                    {"_id": 0, "hash": 1},
                )
                if not exists:
                    arch = await build_archive(db, owner_id, sid, "year", pkey, auto=True)
                    if arch:
                        archives_created += 1
        except Exception as exc:
            errors += 1
            logger.error("Fiscal scheduler error for %s/%s: %s", owner_id, sid, exc)
    return {"stores_checked": len(counters), "closures_created": closures_created, "archives_created": archives_created, "errors": errors}


# ---------------------------------------------------------------------------
# Vérification complète d'intégrité
# ---------------------------------------------------------------------------
async def verify(
    db,
    owner_id: str,
    store_id: Optional[str] = None,
    max_problems: int = 50,
    *,
    record_check: bool = True,
    actor_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Contrôle le registre, les retours, les dettes, les clôtures et le JET d'une boutique."""
    sid = normalize_store_id(store_id)
    sm = _store_match(sid)
    problems: List[Dict[str, Any]] = []

    def report(kind: str, message: str, **extra: Any) -> None:
        if len(problems) < max_problems:
            problems.append({"kind": kind, "message": message, **extra})

    # 1. Chaîne du registre principal
    entries = await db.fiscal_ledger.find({"owner_id": owner_id, "store_id": sid}, {"_id": 0}).sort("seq", 1).to_list(None)
    counter = await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": sid}) or {}
    previous: Optional[Dict[str, Any]] = None
    cumulative = 0.0
    cumulative_debt = 0.0
    recorded_sales: Dict[str, Dict[str, Any]] = {}
    recorded_returns: Dict[str, Dict[str, Any]] = {}
    cancelled_sales = set()
    sale_net_by_id: Dict[str, float] = {}
    recorded_payments: Dict[str, Dict[str, Any]] = {}
    cancelled_payments = set()

    for entry in entries:
        seq = entry.get("seq")
        expected_seq = (previous["seq"] + 1) if previous else 1
        if seq != expected_seq:
            report("sequence", f"Numéro attendu {expected_seq}, trouvé {seq} : une inscription manque.", seq=seq)
        seal_problem = _seal_problem(entry)
        if seal_problem:
            report("integrity", f"Inscription n° {seq} : {seal_problem}.", seq=seq)
        if entry.get("chain_gap"):
            report("chain", f"Inscription n° {seq} : la précédente n'a pas pu être lue à l'écriture.", seq=seq)
        elif entry.get("prev_hash") != ((previous or {}).get("hash")):
            report("chain", f"Inscription n° {seq} : le chaînage avec la précédente est rompu.", seq=seq)

        cumulative = round(cumulative + _money(entry.get("amount")), 2)
        if not entry.get("chain_gap") and _money(entry.get("cumulative_total")) != cumulative:
            report("total", f"Inscription n° {seq} : le total cumulé ne correspond pas.", seq=seq)
            cumulative = _money(entry.get("cumulative_total"))

        if int(entry.get("version") or 1) >= 2:
            cumulative_debt = round(cumulative_debt + _money(entry.get("debt_payment_amount")), 2)
            if _money(entry.get("cumulative_debt_payments")) != cumulative_debt:
                report("total", f"Inscription n° {seq} : le cumul des règlements de dettes ne correspond pas.", seq=seq)
                cumulative_debt = _money(entry.get("cumulative_debt_payments"))

        etype = entry.get("type")
        if etype == ENTRY_SALE and entry.get("sale_id"):
            recorded_sales[entry["sale_id"]] = entry
            sale_net_by_id[entry["sale_id"]] = round(sale_net_by_id.get(entry["sale_id"], 0.0) + _money(entry.get("amount")), 2)
        elif etype == ENTRY_RETURN and entry.get("return_id"):
            recorded_returns[entry["return_id"]] = entry
            if entry.get("sale_id"):
                sale_net_by_id[entry["sale_id"]] = round(sale_net_by_id.get(entry["sale_id"], 0.0) + _money(entry.get("amount")), 2)
        elif etype == ENTRY_CANCELLATION and entry.get("sale_id"):
            cancelled_sales.add(entry["sale_id"])
            sale_net_by_id[entry["sale_id"]] = round(sale_net_by_id.get(entry["sale_id"], 0.0) + _money(entry.get("amount")), 2)
        elif etype == ENTRY_DEBT_PAYMENT and entry.get("payment_id"):
            recorded_payments[entry["payment_id"]] = entry
        elif etype == ENTRY_DEBT_PAYMENT_CANCELLATION and entry.get("payment_id"):
            cancelled_payments.add(entry["payment_id"])
        previous = entry

    if entries and int(counter.get("seq") or 0) != entries[-1]["seq"]:
        report("sequence", "Le compteur ne correspond pas à la dernière inscription : des inscriptions manquent en fin de série.")

    # 2. Concordance avec les ventes
    sales = await db.sales.find(
        {"user_id": owner_id, "store_id": sm, "status": {"$in": ["completed", "cancelled", "training"]}, **RECORDED_SALES},
        {"_id": 0},
    ).to_list(None)
    seen_sales = set()
    for sale in sales:
        sale_id = sale.get("sale_id")
        if not sale_id:
            continue
        seen_sales.add(sale_id)
        entry = recorded_sales.get(sale_id)
        if not entry:
            report("missing_entry", f"Vente {sale_id} absente du registre.", sale_id=sale_id)
            continue

        returns_list = [r for r in (sale.get("returns") or []) if isinstance(r, dict) and r.get("return_id")]
        if returns_list:
            # Vente ayant subi un ou plusieurs retours (partiels ou jusqu'à total).
            orig_expected = _money(
                sale.get("original_total_amount")
                if sale.get("original_total_amount") is not None
                else (_money(sale.get("total_amount")) + _money(sale.get("returned_total")))
            )
            orig_recorded = _money((entry.get("sale") or {}).get("total_ttc"))
            if abs(orig_expected - orig_recorded) > 0.01:
                report("modified_sale", f"Vente {sale_id} : montant d'origine incohérent avec l'inscription n° {entry['seq']}.", sale_id=sale_id)
            ret_sum = 0.0
            for ret in returns_list:
                rid = ret["return_id"]
                ret_entry = recorded_returns.get(rid)
                if not ret_entry:
                    report("missing_entry", f"Retour {rid} de la vente {sale_id} absent du registre.", sale_id=sale_id)
                    continue
                expected_refund = _money(ret.get("total_refund"))
                recorded_refund = _money((ret_entry.get("sale") or {}).get("total_ttc"))
                if abs(expected_refund - recorded_refund) > 0.01:
                    report("modified_sale", f"Retour {rid} de la vente {sale_id} : montant remboursé altéré.", sale_id=sale_id)
                if ret.get("tax_refund") is not None:
                    expected_tax_ret = _money(ret.get("tax_refund"))
                    recorded_tax_ret = _money((ret_entry.get("sale") or {}).get("tax_total"))
                    if abs(expected_tax_ret - recorded_tax_ret) > 0.01:
                        report("modified_sale", f"Retour {rid} de la vente {sale_id} : TVA retournée altérée.", sale_id=sale_id)
                ret_sum = round(ret_sum + expected_refund, 2)
            expected_current = round(max(0.0, orig_recorded - ret_sum), 2)
            if abs(expected_current - _money(sale.get("total_amount"))) > 0.01:
                report("modified_sale", f"Vente {sale_id} : total net après retours ({_money(sale.get('total_amount'))}) incohérent avec le registre ({expected_current}).", sale_id=sale_id)
            if abs(_money(sale.get("returned_total")) - ret_sum) > 0.01:
                report("modified_sale", f"Vente {sale_id} : total retourné altéré.", sale_id=sale_id)
            if sale.get("status") == "cancelled" and not entry.get("training") and abs(sale_net_by_id.get(sale_id, 0.0)) > 0.01:
                report("missing_entry", f"Vente annulée {sale_id} : solde net non nul au registre ({sale_net_by_id.get(sale_id)}).", sale_id=sale_id)
        else:
            snapshot = _sale_snapshot(sale)
            for field in ("total_ttc", "tax_total", "payment_method", "items", "payments"):
                if snapshot[field] != (entry.get("sale") or {}).get(field):
                    report("modified_sale", f"Vente {sale_id} : « {field} » diffère de l'inscription n° {entry['seq']}.", sale_id=sale_id)
                    break
            if sale.get("status") == "cancelled" and sale_id not in cancelled_sales:
                report("missing_entry", f"Annulation de la vente {sale_id} absente du registre.", sale_id=sale_id)
            if sale.get("status") != "cancelled" and sale_id in cancelled_sales:
                report("modified_sale", f"Vente {sale_id} : annulée au registre mais active en base.", sale_id=sale_id)

    for sale_id, entry in recorded_sales.items():
        if sale_id not in seen_sales and not entry.get("training"):
            report("deleted_sale", f"Vente {sale_id} (inscription n° {entry['seq']}) supprimée de la base.", sale_id=sale_id)

    # 3. Concordance avec les règlements de dettes
    payments = await db.customer_payments.find({"user_id": owner_id, "store_id": sm}, {"_id": 0}).to_list(None)
    seen_payments = set()
    for payment in payments:
        pid = payment.get("payment_id")
        if not pid:
            continue
        seen_payments.add(pid)
        pentry = recorded_payments.get(pid)
        if not pentry:
            report("missing_entry", f"Règlement de dette {pid} absent du registre.", payment_id=pid)
            continue
        snap = pentry.get("debt_payment") or {}
        if abs(_money(payment.get("amount")) - _money(snap.get("amount"))) > 0.01:
            report("modified_payment", f"Règlement {pid} : le montant diffère du registre.", payment_id=pid)
        pmethod = str(payment.get("payment_method") or "cash").strip().lower() or "cash"
        if pmethod != str(snap.get("payment_method") or "cash"):
            report("modified_payment", f"Règlement {pid} : le moyen de paiement diffère du registre.", payment_id=pid)
        if payment.get("status") == "cancelled" and pid not in cancelled_payments:
            report("missing_entry", f"Annulation du règlement {pid} absente du registre.", payment_id=pid)
        if payment.get("status") != "cancelled" and pid in cancelled_payments:
            report("modified_payment", f"Règlement {pid} : annulé au registre mais actif en base.", payment_id=pid)
    for pid, pentry in recorded_payments.items():
        if pid not in seen_payments:
            report("deleted_debt_payment", f"Règlement de dette {pid} (inscription n° {pentry['seq']}) supprimé de la base.", payment_id=pid)

    # 4. Chaînage des clôtures
    closures = await db.fiscal_closures.find({"owner_id": owner_id, "store_id": sid}, {"_id": 0}).sort("period_key", 1).to_list(None)
    last_by_type: Dict[str, Optional[str]] = {}
    for closure in closures:
        label = f"Clôture {closure.get('period_type')} {closure.get('period_key')}"
        seal_problem = _seal_problem(closure)
        if seal_problem:
            report("closure", f"{label} : {seal_problem}.")
        if closure.get("prev_hash") != last_by_type.get(closure.get("period_type")):
            report("closure", f"{label} : le chaînage avec la clôture précédente est rompu.")
        last_by_type[closure.get("period_type")] = closure.get("hash")

    # 5. Chaînage du journal des événements techniques (JET)
    events = await db.fiscal_events.find({"owner_id": owner_id, "store_id": sid}, {"_id": 0}).sort("seq", 1).to_list(None)
    event_counter = await db.fiscal_event_counters.find_one({"owner_id": owner_id, "store_id": sid}) or {}
    prev_ev: Optional[Dict[str, Any]] = None
    for ev in events:
        eseq = ev.get("seq")
        expected_eseq = (prev_ev["seq"] + 1) if prev_ev else 1
        if eseq != expected_eseq:
            report("event_sequence", f"Journal technique : numéro attendu {expected_eseq}, trouvé {eseq}.")
        ev_problem = _seal_problem(ev)
        if ev_problem:
            report("event_integrity", f"Journal technique n° {eseq} : {ev_problem}.")
        if ev.get("prev_hash") != ((prev_ev or {}).get("hash")):
            report("event_chain", f"Journal technique n° {eseq} : le chaînage est rompu.")
        prev_ev = ev
    if events and int(event_counter.get("seq") or 0) != events[-1]["seq"]:
        report("event_sequence", "Journal technique : le compteur ne correspond pas au dernier événement.")

    result = {
        "ok": not problems,
        "signed": is_signed(),
        "store_id": sid,
        "entries": len(entries),
        "events": len(events),
        "last_seq": entries[-1]["seq"] if entries else 0,
        "cumulative_total": entries[-1]["cumulative_total"] if entries else 0.0,
        "cumulative_debt_payments": _money(entries[-1].get("cumulative_debt_payments")) if entries else 0.0,
        "closures": len(closures),
        "problems": problems,
        "checked_at": _iso(datetime.now(timezone.utc)),
    }
    if record_check:
        try:
            await record_event(
                db, owner_id, sid, EVENT_INTEGRITY_CHECK,
                "Vérification d'intégrité réussie." if result["ok"] else f"Vérification d'intégrité : {len(problems)} anomalie(s) détectée(s).",
                actor_id=actor_id,
                details={"ok": result["ok"], "entries": result["entries"], "problems_count": len(problems)},
                timezone_name=counter.get("timezone"),
            )
        except Exception as exc:
            logger.error("Fiscal event log failed during verify for %s/%s: %s", owner_id, sid, exc)
    return result


async def status(db, owner_id: str, store_id: Optional[str] = None, *, country_code: Optional[str] = None) -> Dict[str, Any]:
    sid = normalize_store_id(store_id)
    counter = await db.fiscal_counters.find_one({"owner_id": owner_id, "store_id": sid}, {"_id": 0})
    last = None
    if counter and counter.get("seq"):
        last = await db.fiscal_ledger.find_one(
            {"owner_id": owner_id, "store_id": sid, "seq": counter["seq"]},
            {"_id": 0},
        )
    return {
        "started": bool(counter),
        "signed": is_signed(),
        "store_id": sid,
        "country_code": (country_code or "").strip().upper() or None,
        "attestation_applicable": is_french_fiscal_country(country_code),
        "timezone": (counter or {}).get("timezone"),
        "entries": int((counter or {}).get("seq") or 0),
        "events": await db.fiscal_events.count_documents({"owner_id": owner_id, "store_id": sid}),
        "last_entry_at": (last or {}).get("recorded_at"),
        "cumulative_total": (last or {}).get("cumulative_total", 0.0),
        "cumulative_debt_payments": _money((last or {}).get("cumulative_debt_payments")),
        "closures": await db.fiscal_closures.count_documents({"owner_id": owner_id, "store_id": sid}),
        "retention_years": RETENTION_YEARS,
    }


async def mark_retention(db, owner_id: str, business_name: Optional[str] = None) -> bool:
    """Compte supprimé : le registre de chaque boutique est gardé jusqu'à la fin du délai légal."""
    if not await db.fiscal_ledger.count_documents({"owner_id": owner_id}):
        return False
    counters = await db.fiscal_counters.find({"owner_id": owner_id}, {"_id": 0, "store_id": 1, "timezone": 1}).to_list(None)
    for counter in counters:
        sid = counter.get("store_id")
        if sid and sid != LEGACY_V1_STORE_ID:
            await ensure_closures(db, owner_id, sid)
            await record_event(
                db, owner_id, sid, EVENT_RETENTION_MARKED,
                "Compte supprimé : registre placé sous conservation légale de 6 ans.",
                details={"retention_years": RETENTION_YEARS},
                timezone_name=counter.get("timezone"),
            )
    now = datetime.now(timezone.utc)
    await db.fiscal_retention.update_one(
        {"owner_id": owner_id},
        {"$set": {
            "business_name": business_name,
            "account_deleted_at": now,
            "purge_after": now + timedelta(days=365 * RETENTION_YEARS + 2),
        }},
        upsert=True,
    )
    return True


# ---------------------------------------------------------------------------
# Attestation individuelle éditeur (BOI-LETTRE-000242)
# ---------------------------------------------------------------------------
async def get_editor_config(db) -> Dict[str, Any]:
    """Lit les mentions légales de l'éditeur (base ``system_configs``, repli sur les variables d'env)."""
    doc: Dict[str, Any] = {}
    if hasattr(db, "system_configs"):
        doc = await db.system_configs.find_one({"config_id": EDITOR_CONFIG_ID}, {"_id": 0}) or {}
    resolved: Dict[str, Any] = {}
    for key, env_name in EDITOR_ENV_MAP.items():
        db_val = str(doc.get(key) or "").strip()
        env_val = str(os.environ.get(env_name) or "").strip()
        resolved[key] = db_val or env_val or None
    missing = [key for key in REQUIRED_EDITOR_FIELDS if not resolved.get(key)]
    updated_at = doc.get("updated_at")
    return {
        **resolved,
        "updated_at": _iso(updated_at) if updated_at else None,
        "updated_by": doc.get("updated_by"),
        "missing_editor_fields": missing,
    }


async def save_editor_config(db, payload: Dict[str, Any], *, updated_by: Optional[str] = None) -> Dict[str, Any]:
    """Enregistre les mentions légales de l'éditeur modifiables dans l'Admin."""
    cleaned: Dict[str, Optional[str]] = {}
    for key in EDITOR_FIELD_KEYS:
        raw = str((payload or {}).get(key) or "").strip()
        if key == "editor_siret" and raw:
            digits = "".join(ch for ch in raw if ch.isdigit())
            if len(digits) != 14:
                raise ValueError("Le SIRET de l'éditeur doit contenir exactement 14 chiffres.")
            raw = digits
        cleaned[key] = raw[:300] if raw else None
    await db.system_configs.update_one(
        {"config_id": EDITOR_CONFIG_ID},
        {"$set": {
            "config_id": EDITOR_CONFIG_ID,
            **cleaned,
            "updated_at": datetime.now(timezone.utc),
            "updated_by": updated_by,
        }},
        upsert=True,
    )
    return await get_editor_config(db)


async def admin_overview(db) -> Dict[str, Any]:
    """Vue d'ensemble légère pour le panneau Superadmin (Admin → Légal)."""
    active_stores = await db.fiscal_counters.count_documents({"store_id": {"$exists": True, "$ne": LEGACY_V1_STORE_ID}})
    total_entries = await db.fiscal_ledger.count_documents({})
    total_closures = await db.fiscal_closures.count_documents({})
    total_archives = await db.fiscal_archives.count_documents({})
    retention_accounts = await db.fiscal_retention.count_documents({})
    editor_config = await get_editor_config(db)
    return {
        "signed_hmac": is_signed(),
        "active_stores_count": int(active_stores),
        "total_entries": int(total_entries),
        "total_closures": int(total_closures),
        "total_archives": int(total_archives),
        "retention_accounts_count": int(retention_accounts),
        "editor_config": editor_config,
    }


async def admin_user_summary(db, owner_id: str, stores: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Résumé fiscal compact des boutiques d'un commerçant pour la fiche détail Admin."""
    items: List[Dict[str, Any]] = []
    owner_country = None
    if hasattr(db, "users"):
        owner_doc = await db.users.find_one({"user_id": owner_id}, {"_id": 0, "country_code": 1}) or {}
        owner_country = owner_doc.get("country_code")
    for store in stores or []:
        sid = store.get("store_id")
        if not sid:
            continue
        country = store.get("invoice_country_code") or store.get("country_code") or owner_country
        st = await status(db, owner_id, sid, country_code=country)
        items.append({
            "store_id": sid,
            "store_name": store.get("name") or sid,
            "country_code": st.get("country_code"),
            "attestation_applicable": bool(st.get("attestation_applicable")),
            "started": bool(st.get("started")),
            "entries": int(st.get("entries") or 0),
            "closures": int(st.get("closures") or 0),
            "events": int(st.get("events") or 0),
            "cumulative_total": _money(st.get("cumulative_total")),
            "cumulative_debt_payments": _money(st.get("cumulative_debt_payments")),
            "last_entry_at": st.get("last_entry_at"),
        })
    return {"signed_hmac": is_signed(), "stores": items}


async def build_attestation_data(
    db,
    owner_id: str,
    store_id: Optional[str],
    store_doc: Optional[Dict[str, Any]] = None,
    owner_doc: Optional[Dict[str, Any]] = None,
    *,
    skip_verify: bool = False,
) -> Dict[str, Any]:
    """Prépare les données réelles de l'attestation individuelle éditeur (CGI art. 286, I-3° bis).

    Lit d'abord les mentions enregistrées dans ``Admin → Légal`` (``system_configs``),
    puis les variables d'environnement ``FISCAL_EDITOR_*``. Aucun identifiant n'est inventé.
    """
    sid = normalize_store_id(store_id)
    verification = (
        {"ok": True, "entries": 0, "events": 0, "closures": 0, "problems": []}
        if skip_verify
        else await verify(db, owner_id, sid, record_check=False)
    )
    editor_cfg = await get_editor_config(db)
    editor_fields = {key: editor_cfg.get(key) for key in EDITOR_FIELD_KEYS}
    missing_editor_fields = list(editor_cfg.get("missing_editor_fields") or [])
    store = store_doc or {}
    owner = owner_doc or {}
    return {
        "template_ref": "BOI-LETTRE-000242",
        "legal_basis": "Article 286, I-3° bis du CGI (attestation individuelle rétablie par la loi de finances pour 2026)",
        "software_name": "Stockman",
        **editor_fields,
        "missing_editor_fields": missing_editor_fields,
        "merchant_name": store.get("invoice_business_name") or store.get("name") or owner.get("name") or "",
        "merchant_store_id": sid,
        "merchant_siret": store.get("invoice_siret") or None,
        "merchant_address": store.get("address") or None,
        "generated_at": _iso(datetime.now(timezone.utc)),
        "signed_hmac": is_signed(),
        "verification": {
            "ok": verification["ok"],
            "entries": verification["entries"],
            "events": verification["events"],
            "closures": verification["closures"],
            "problems_count": len(verification["problems"]),
        },
        "ready_to_sign": bool(verification["ok"] and is_signed() and not missing_editor_fields),
        "conditions_isca": {
            "inalterabilite": "Chaînage SHA-256 + signature HMAC-SHA256, retours et annulations en écritures inverses, suppression physique interdite.",
            "securisation": "Numérotation continue par boutique, journal d'événements techniques (JET) chaîné, compteur serveur DUPLICATA, mode formation explicite.",
            "conservation": f"Conservation minimale de {RETENTION_YEARS} ans y compris après clôture du compte (fiscal_retention).",
            "archivage": "Clôtures journalières, mensuelles et annuelles (y compris à zéro) avec ventilation TVA par taux et archivage annuel automatique scellé.",
        },
    }


def render_attestation_html(data: Dict[str, Any]) -> str:
    """Génère le document HTML imprimable de l'attestation individuelle éditeur."""
    def val(key: str) -> str:
        raw = data.get(key)
        return html.escape(str(raw)) if raw else "<span style='color:#b91c1c'>[À compléter par l'éditeur]</span>"

    ready = bool(data.get("ready_to_sign"))
    status_banner = (
        "<div style='padding:12px;border:1px solid #059669;background:#ecfdf5;color:#065f46;font-weight:700;border-radius:8px;margin-bottom:20px;'>"
        "Contrôles techniques validés : prête pour signature."
        "</div>"
        if ready
        else "<div style='padding:12px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-weight:700;border-radius:8px;margin-bottom:20px;'>"
        "Projet non signable en l'état : complétez les mentions éditeur manquantes et vérifiez la signature HMAC ainsi que l'intégrité du registre."
        "</div>"
    )
    ver = data.get("verification") or {}
    return f"""<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>Attestation individuelle — {html.escape(str(data.get("template_ref") or ""))}</title>
  <style>
    body {{ font-family: Arial, sans-serif; color: #0f172a; margin: 32px auto; max-width: 780px; line-height: 1.55; padding: 0 20px; }}
    h1 {{ font-size: 20px; text-align: center; margin-bottom: 4px; }}
    .sub {{ text-align: center; color: #475569; font-size: 13px; margin-bottom: 24px; }}
    h2 {{ font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 22px; }}
    ul {{ margin: 8px 0; padding-left: 20px; }}
    .sig {{ margin-top: 32px; display: flex; justify-content: space-between; gap: 24px; }}
    .box {{ flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; min-height: 100px; }}
    @media print {{ .no-print {{ display: none; }} body {{ margin: 12px; }} }}
  </style>
</head>
<body>
  <p class="no-print" style="text-align:right;"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button></p>
  <h1>Attestation individuelle de conformité d'un logiciel de caisse</h1>
  <p class="sub">Modèle {html.escape(str(data.get("template_ref") or ""))} — {html.escape(str(data.get("legal_basis") or ""))}</p>
  {status_banner}
  <h2>1. Identification de l'éditeur</h2>
  <p>
    Raison sociale : {val("editor_name")}<br />
    Forme juridique : {val("editor_legal_form")}<br />
    SIRET : {val("editor_siret")}<br />
    Adresse : {val("editor_address")}<br />
    Signataire : {val("signatory_name")} ({val("signatory_role")})
  </p>
  <h2>2. Identification du logiciel et du commerce utilisateur</h2>
  <p>
    Logiciel : {html.escape(str(data.get("software_name") or "Stockman"))} — version {val("software_version")}<br />
    Commerce / Établissement : {html.escape(str(data.get("merchant_name") or ""))}<br />
    Identifiant boutique : {html.escape(str(data.get("merchant_store_id") or ""))}<br />
    SIRET du commerce : {html.escape(str(data.get("merchant_siret") or "Non renseigné"))}<br />
    Adresse : {html.escape(str(data.get("merchant_address") or "Non renseignée"))}
  </p>
  <h2>3. Déclaration de respect des conditions ISCA</h2>
  <p>L'éditeur atteste que le logiciel de caisse identifié ci-dessus satisfait aux conditions d'inaltérabilité, de sécurisation, de conservation et d'archivage des données en vue du contrôle de l'administration fiscale :</p>
  <ul>
    <li><strong>Inaltérabilité :</strong> {html.escape(str((data.get("conditions_isca") or {}).get("inalterabilite") or ""))}</li>
    <li><strong>Sécurisation :</strong> {html.escape(str((data.get("conditions_isca") or {}).get("securisation") or ""))}</li>
    <li><strong>Conservation :</strong> {html.escape(str((data.get("conditions_isca") or {}).get("conservation") or ""))}</li>
    <li><strong>Archivage :</strong> {html.escape(str((data.get("conditions_isca") or {}).get("archivage") or ""))}</li>
  </ul>
  <h2>4. État technique constaté le {html.escape(str(data.get("generated_at") or ""))}</h2>
  <p>
    Signature HMAC active : {"Oui" if data.get("signed_hmac") else "Non"}<br />
    Intégrité du registre : {"Intacte" if ver.get("ok") else f"{ver.get('problems_count', 0)} anomalie(s)"}<br />
    Inscriptions : {int(ver.get("entries") or 0)} · Événements JET : {int(ver.get("events") or 0)} · Clôtures : {int(ver.get("closures") or 0)}
  </p>
  <div class="sig">
    <div class="box"><strong>Fait le :</strong> {html.escape(str(data.get("generated_at") or "")[:10])}</div>
    <div class="box"><strong>Signature et cachet de l'éditeur</strong><br /><br />{val("signatory_name")}</div>
  </div>
</body>
</html>"""
