"""Promotions de la boutique en ligne : codes et remises automatiques.

Le serveur est seul juge de l'éligibilité : dates, limites d'usage totales et
par client, montant minimum, produits et catégories concernés, cumul. Par
défaut une promotion ne se cumule pas avec les autres ; le commerçant coche
explicitement « cumulable » pour l'autoriser. Aucun montant n'est inventé :
chaque valeur, seuil et limite vient de la saisie du commerçant.

Le prix barré (compare_at_price) est un affichage saisi sur la fiche produit ;
il ne crée aucune remise au panier.
Tous les montants de calcul sont en centimes entiers.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_FALLBACK_TZ_OFFSETS = {
    "UTC": 0,
    "GMT": 0,
    "AFRICA/DAKAR": 0,
    "AFRICA/ABIDJAN": 0,
    "AFRICA/BAMAKO": 0,
    "AFRICA/DOUALA": 60,
    "AFRICA/CASABLANCA": 60,
    "EUROPE/PARIS": 60,
    "EUROPE/BRUSSELS": 60,
    "EUROPE/BERLIN": 60,
    "EUROPE/MADRID": 60,
    "EUROPE/ROME": 60,
    "EUROPE/LONDON": 0,
    "AMERICA/NEW_YORK": -300,
    "AMERICA/MONTREAL": -300,
    "ASIA/DUBAI": 240,
}
from typing import Any, Dict, List, Mapping, Optional, Sequence

from ecommerce_shipping import from_cents, to_cents

MAX_PROMOTIONS = 100
KINDS = ("percent", "fixed", "free_shipping")
_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$")


class PromoError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _text(value: Any, limit: int = 160) -> str:
    return str(value or "").strip()[:limit]


def _ids(value: Any) -> List[str]:
    if isinstance(value, str):
        parts = re.split(r"[,;\n]", value)
    elif isinstance(value, Sequence):
        parts = list(value)
    else:
        parts = []
    out: List[str] = []
    for part in parts:
        item = _text(part, 80)
        if item and item not in out:
            out.append(item)
    return out[:500]


def _optional_int(value: Any, label: str) -> Optional[int]:
    if value is None or value == "":
        return None
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        raise PromoError(422, f"{label} doit être un nombre entier.")
    if number < 1:
        raise PromoError(422, f"{label} doit être d'au moins 1, ou laissé vide sans limite.")
    return number


def _optional_amount(value: Any, label: str) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        amount = float(value)
    except (TypeError, ValueError):
        raise PromoError(422, f"{label} doit être un montant valide.")
    if amount < 0:
        raise PromoError(422, f"{label} ne peut pas être négatif.")
    return from_cents(to_cents(amount))


def _resolve_tz(tz_name: Any) -> tuple[str, Any]:
    name = _text(tz_name, 64)
    if not name:
        return "UTC", timezone.utc
    try:
        return name, ZoneInfo(name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        pass
    try:
        import pytz  # type: ignore
        return name, pytz.timezone(name)
    except Exception:
        pass
    offset_min = _FALLBACK_TZ_OFFSETS.get(name.upper())
    if offset_min is not None:
        return name, timezone(timedelta(minutes=offset_min))
    return "UTC", timezone.utc


def _optional_currency(value: Any, default_currency: Optional[str] = None) -> Optional[str]:
    raw = _text(value or default_currency, 10).upper()
    if not raw:
        return None
    if not re.match(r"^[A-Z]{3}$", raw):
        raise PromoError(422, f"La devise « {raw} » est invalide (code ISO à 3 lettres attendu).")
    return raw


def _optional_dt(value: Any, label: str, tz_name: Optional[str] = None) -> Optional[str]:
    text = _text(value, 40)
    if not text:
        return None
    parsed = parse_dt(text, tz_name=tz_name)
    if parsed is None:
        raise PromoError(422, f"{label} est invalide.")
    return parsed.astimezone(timezone.utc).isoformat()


def parse_dt(value: Any, *, tz_name: Optional[str] = None) -> Optional[datetime]:
    _, tz = _resolve_tz(tz_name)
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=tz)
    text = str(value or "").strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=tz)


def normalize_promotions(raw: Any, *, default_currency: Optional[str] = None, default_timezone: Optional[str] = None) -> List[Dict[str, Any]]:
    entries = raw if isinstance(raw, list) else []
    if len(entries) > MAX_PROMOTIONS:
        raise PromoError(422, f"{MAX_PROMOTIONS} promotions au maximum.")
    promotions: List[Dict[str, Any]] = []
    seen_codes: Dict[str, str] = {}
    seen_ids = set()
    for entry in entries:
        if not isinstance(entry, Mapping):
            continue
        title = _text(entry.get("title"), 120)
        if not title:
            raise PromoError(422, "Chaque promotion doit avoir un titre affiché au client.")
        kind = _text(entry.get("kind"), 20) or "percent"
        if kind not in KINDS:
            raise PromoError(422, f"Le type de la promotion « {title} » est invalide.")
        automatic = entry.get("automatic") is True
        code = _text(entry.get("code"), 40).upper() or None
        if automatic:
            code = None
        elif not code:
            raise PromoError(422, f"La promotion « {title} » doit avoir un code, ou être automatique.")
        elif not _CODE_RE.match(code):
            raise PromoError(422, f"Le code « {code} » ne peut contenir que des lettres, des chiffres, des tirets et des tirets bas.")
        elif code in seen_codes:
            raise PromoError(422, f"Le code « {code} » est déjà utilisé par la promotion « {seen_codes[code]} ».")
        if code:
            seen_codes[code] = title
        value: Optional[float] = None
        if kind == "percent":
            try:
                value = float(entry.get("value"))
            except (TypeError, ValueError):
                raise PromoError(422, f"Saisissez le pourcentage de la promotion « {title} ».")
            if value <= 0 or value > 100:
                raise PromoError(422, f"Le pourcentage de la promotion « {title} » doit être entre 1 et 100.")
            value = round(value, 2)
        elif kind == "fixed":
            value = _optional_amount(entry.get("value"), f"Le montant de la promotion « {title} »")
            if not value:
                raise PromoError(422, f"Saisissez le montant de la promotion « {title} ».")
        tz_label, _ = _resolve_tz(entry.get("timezone") or default_timezone)
        promo_currency = _optional_currency(entry.get("currency"), default_currency)
        starts_at = _optional_dt(entry.get("starts_at"), "La date de début", tz_name=tz_label)
        ends_at = _optional_dt(entry.get("ends_at"), "La date de fin", tz_name=tz_label)
        if starts_at and ends_at and parse_dt(ends_at) <= parse_dt(starts_at):  # type: ignore[operator]
            raise PromoError(422, f"La date de fin de la promotion « {title} » doit être après sa date de début.")
        promo_id = _text(entry.get("id"), 80) or f"promo_{uuid.uuid4().hex[:10]}"
        if promo_id in seen_ids:
            promo_id = f"promo_{uuid.uuid4().hex[:10]}"
        seen_ids.add(promo_id)
        promotions.append({
            "id": promo_id,
            "title": title,
            "kind": kind,
            "value": value,
            "automatic": automatic,
            "code": code,
            "currency": promo_currency,
            "timezone": tz_label,
            "starts_at": starts_at,
            "ends_at": ends_at,
            "usage_limit_total": _optional_int(entry.get("usage_limit_total"), "La limite totale d'utilisation"),
            "usage_limit_per_customer": _optional_int(entry.get("usage_limit_per_customer"), "La limite par client"),
            "min_subtotal": _optional_amount(entry.get("min_subtotal"), "Le montant minimum du panier"),
            "min_quantity": _optional_int(entry.get("min_quantity"), "La quantité minimum"),
            "product_ids": _ids(entry.get("product_ids")),
            "category_ids": _ids(entry.get("category_ids")),
            # Défaut explicite : non cumulable. Seule la case cochée autorise le cumul.
            "combinable": entry.get("combinable") is True,
            "enabled": entry.get("enabled") is not False,
        })
    return promotions


def promotions_of(account: Mapping[str, Any]) -> List[Dict[str, Any]]:
    try:
        return normalize_promotions(
            account.get("ecommerce_promotions") or [],
            default_currency=account.get("currency"),
            default_timezone=account.get("timezone"),
        )
    except PromoError:
        return []


def customer_key(email: Any, phone: Any) -> Optional[str]:
    """Identité du client pour la limite par client : e-mail, sinon téléphone en chiffres."""
    mail = str(email or "").strip().lower()
    if "@" in mail:
        return f"email:{mail}"
    digits = re.sub(r"\D", "", str(phone or ""))
    if len(digits) >= 6:
        return f"phone:{digits}"
    return None


def _eligible(promo: Mapping[str, Any], lines: Sequence[Mapping[str, Any]]) -> List[Mapping[str, Any]]:
    product_ids = set(promo.get("product_ids") or [])
    category_ids = set(promo.get("category_ids") or [])
    if not product_ids and not category_ids:
        return list(lines)
    return [
        line for line in lines
        if line.get("product_id") in product_ids or (line.get("category_id") and line.get("category_id") in category_ids)
    ]


def _benefit(promo: Mapping[str, Any], eligible_cents: int, delivery_fee_cents: int) -> int:
    kind = promo.get("kind")
    if kind == "percent":
        # Arrondi demi-supérieur au centime, comme le reste du calcul serveur.
        return min(eligible_cents, (eligible_cents * int(round(float(promo.get("value") or 0) * 100)) + 5000) // 10000)
    if kind == "fixed":
        return min(eligible_cents, to_cents(promo.get("value")))
    if kind == "free_shipping":
        return max(0, delivery_fee_cents)
    return 0


def _ineligibility_reason(
    promo: Mapping[str, Any],
    lines: Sequence[Mapping[str, Any]],
    *,
    delivery_fee_cents: int,
    now: datetime,
    usage_total: int,
    usage_customer: Optional[int],
    has_customer_identity: bool,
    currency: Optional[str] = None,
) -> Optional[str]:
    if promo.get("enabled") is False:
        return "cette promotion n'est plus active"
    promo_currency = (promo.get("currency") or "").strip().upper()
    order_currency = (currency or "").strip().upper()
    if promo_currency and order_currency and promo_currency != order_currency:
        if promo.get("kind") == "fixed" or promo.get("min_subtotal") is not None:
            return f"cette promotion est libellée en {promo_currency} et ne s'applique pas aux commandes en {order_currency}"
    promo_tz = promo.get("timezone")
    starts_at = parse_dt(promo.get("starts_at"), tz_name=promo_tz)
    ends_at = parse_dt(promo.get("ends_at"), tz_name=promo_tz)
    if starts_at and now < starts_at:
        return "cette promotion n'a pas encore commencé"
    if ends_at and now >= ends_at:
        return "cette promotion est terminée"
    eligible = _eligible(promo, lines)
    if not eligible:
        return "aucun article du panier n'est concerné par cette promotion"
    eligible_cents = sum(int(line.get("total_cents") or 0) for line in eligible)
    if promo.get("min_subtotal") is not None and eligible_cents < to_cents(promo["min_subtotal"]):
        return "le montant minimum du panier n'est pas atteint pour cette promotion"
    if promo.get("min_quantity") is not None:
        quantity = sum(float(line.get("quantity") or 0) for line in eligible)
        if quantity < float(promo["min_quantity"]):
            return "la quantité minimum n'est pas atteinte pour cette promotion"
    if promo.get("usage_limit_total") is not None and usage_total >= int(promo["usage_limit_total"]):
        return "cette promotion a atteint sa limite d'utilisation"
    if promo.get("usage_limit_per_customer") is not None:
        if not has_customer_identity:
            return "indiquez votre e-mail ou votre téléphone pour utiliser cette promotion"
        if usage_customer is not None and usage_customer >= int(promo["usage_limit_per_customer"]):
            return "vous avez déjà utilisé cette promotion le nombre de fois autorisé"
    if _benefit(promo, eligible_cents, delivery_fee_cents) <= 0:
        if promo.get("kind") == "free_shipping":
            return "la livraison est déjà offerte pour cette commande"
        return "cette promotion ne donne aucune remise sur ce panier"
    return None


def evaluate(
    promotions: Sequence[Mapping[str, Any]],
    lines: Sequence[Mapping[str, Any]],
    *,
    delivery_fee_cents: int,
    code: Optional[str] = None,
    usage_totals: Optional[Mapping[str, int]] = None,
    usage_customer: Optional[Mapping[str, int]] = None,
    has_customer_identity: bool = False,
    now: Optional[datetime] = None,
    currency: Optional[str] = None,
) -> Dict[str, Any]:
    """Remises applicables, recalculées côté serveur.

    Un code saisi mais invalide ou inéligible lève PromoError avec un message
    clair : la commande ne part jamais avec un code silencieusement ignoré.
    Les automatiques inéligibles sont simplement écartées.
    """
    moment = now or datetime.now(timezone.utc)
    totals = usage_totals or {}
    per_customer = usage_customer or {}
    wanted_code = str(code or "").strip().upper() or None

    candidates: List[Dict[str, Any]] = []
    code_promo: Optional[Mapping[str, Any]] = None
    for promo in promotions:
        if promo.get("code") and wanted_code and promo["code"] == wanted_code:
            code_promo = promo
        if not promo.get("automatic") and promo is not code_promo:
            continue
        reason = _ineligibility_reason(
            promo, lines, delivery_fee_cents=delivery_fee_cents, now=moment,
            usage_total=int(totals.get(str(promo.get("id"))) or 0),
            usage_customer=per_customer.get(str(promo.get("id"))),
            has_customer_identity=has_customer_identity,
            currency=currency,
        )
        if reason:
            if promo is code_promo:
                raise PromoError(422, f"Code promo invalide : {reason}.")
            continue
        eligible_cents = sum(int(line.get("total_cents") or 0) for line in _eligible(promo, lines))
        candidates.append({
            "promo": promo,
            "benefit_cents": _benefit(promo, eligible_cents, delivery_fee_cents),
            "eligible_cents": eligible_cents,
        })
    if wanted_code and code_promo is None:
        raise PromoError(422, "Code promo invalide : ce code n'existe pas pour cette boutique.")

    # Cumul explicite : les cumulables s'additionnent entre elles ; une non
    # cumulable ne s'applique que seule. On retient l'ensemble le plus
    # avantageux pour le client, à égalité celui qui contient le code saisi.
    combinable = [item for item in candidates if item["promo"].get("combinable") is True]
    singles = [item for item in candidates if item["promo"].get("combinable") is not True]

    def capped_total(items: Sequence[Dict[str, Any]]) -> int:
        subtotal = sum(int(line.get("total_cents") or 0) for line in lines)
        item_discount = sum(item["benefit_cents"] for item in items if item["promo"].get("kind") != "free_shipping")
        shipping_discount = sum(item["benefit_cents"] for item in items if item["promo"].get("kind") == "free_shipping")
        return min(item_discount, subtotal) + min(shipping_discount, delivery_fee_cents)

    options: List[List[Dict[str, Any]]] = []
    if combinable:
        options.append(combinable)
    options.extend([item] for item in singles)
    if not options:
        return {"discounts": [], "discount_cents": 0, "shipping_discount_cents": 0}

    def rank(items: List[Dict[str, Any]]) -> Any:
        has_code = any(item["promo"] is code_promo for item in items)
        return (capped_total(items), 1 if has_code else 0, len(items))

    chosen = max(options, key=rank)
    if wanted_code and code_promo is not None and all(item["promo"] is not code_promo for item in chosen):
        # Le code est éligible mais une automatique non cumulable vaut mieux :
        # le client garde la meilleure remise, le code n'est pas consommé.
        pass

    subtotal = sum(int(line.get("total_cents") or 0) for line in lines)
    remaining_items = subtotal
    remaining_shipping = delivery_fee_cents
    discounts: List[Dict[str, Any]] = []
    for item in chosen:
        promo = item["promo"]
        if promo.get("kind") == "free_shipping":
            amount = min(item["benefit_cents"], remaining_shipping)
            remaining_shipping -= amount
            target = "shipping"
        else:
            amount = min(item["benefit_cents"], remaining_items)
            remaining_items -= amount
            target = "items"
        if amount <= 0:
            continue
        discounts.append({
            "promotion_id": promo.get("id"),
            "title": promo.get("title"),
            "code": promo.get("code"),
            "automatic": bool(promo.get("automatic")),
            "kind": promo.get("kind"),
            "value": promo.get("value"),
            "combinable": bool(promo.get("combinable")),
            "target": target,
            "amount_cents": amount,
            "amount": from_cents(amount),
            "currency": promo.get("currency") or currency,
        })
    return {
        "discounts": discounts,
        "discount_cents": sum(d["amount_cents"] for d in discounts if d["target"] == "items"),
        "shipping_discount_cents": sum(d["amount_cents"] for d in discounts if d["target"] == "shipping"),
    }


def public_summary(promotions: Sequence[Mapping[str, Any]], now: Optional[datetime] = None) -> Optional[Dict[str, Any]]:
    """Ce que la vitrine peut annoncer : automatiques en cours, sans dévoiler les codes."""
    moment = now or datetime.now(timezone.utc)
    automatic = []
    for promo in promotions:
        if not promo.get("automatic") or promo.get("enabled") is False:
            continue
        promo_tz = promo.get("timezone")
        starts_at = parse_dt(promo.get("starts_at"), tz_name=promo_tz)
        ends_at = parse_dt(promo.get("ends_at"), tz_name=promo_tz)
        if starts_at and moment < starts_at:
            continue
        if ends_at and moment >= ends_at:
            continue
        automatic.append({
            "title": promo.get("title"), "kind": promo.get("kind"), "value": promo.get("value"),
            "min_subtotal": promo.get("min_subtotal"), "min_quantity": promo.get("min_quantity"),
            "currency": promo.get("currency"), "timezone": promo.get("timezone"),
        })
    has_codes = any(promo.get("code") and promo.get("enabled") is not False for promo in promotions)
    if not automatic and not has_codes:
        return None
    return {"has_codes": has_codes, "automatic": automatic}
