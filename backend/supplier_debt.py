"""Dette partagée commerçant ↔ fournisseur (bloc 3 Fournisseurs, Sénégal).

Une seule vérité, calculée côté serveur et renvoyée à l'identique aux deux
côtés : commande, facture, échéance, argent réellement payé, avoirs
utilisés, reste dû, paiements partiels et moyen de paiement.

Règles tenues ici, en fonctions pures testables sans base de données :
- aucun montant inventé : un paiement exige un montant explicite, positif
  et jamais supérieur au reste dû ;
- Wave et Orange Money seulement au Sénégal (XOF) et seulement si le
  propriétaire du compte fournisseur les a configurés, sinon aucun
  bouton, aucun numéro, aucun lien ;
- un avoir réduit le reste dû mais n'est pas de l'argent payé : le grand
  livre ne compte que les paiements réels ;
- le prix unitaire du bon de commande ne change qu'avec l'accord tracé
  de l'autre côté, avant expédition, facture et paiement.
"""

from __future__ import annotations

import math

import mobile_money_platform
from typing import Any, Dict, Iterable, List, Optional

# Moyens de paiement d'une dette fournisseur. « credit_note » n'est pas un
# moyen de paiement : c'est l'utilisation d'un avoir, enregistrée à part.
PAYMENT_METHODS = ("cash", "wave", "orange_money", "bank_transfer", "other")
MOBILE_MONEY_METHODS = ("wave", "orange_money")
CREDIT_NOTE_METHOD = "credit_note"

PAYMENT_STATUS_UNPAID = "unpaid"
PAYMENT_STATUS_PARTIAL = "partial"
PAYMENT_STATUS_PAID = "paid"
PAYMENT_STATUS_CANCELLED = "cancelled"

# Le prix du bon de commande peut encore être renégocié tant que rien
# n'est parti, facturé ni payé.
PRICE_CHANGE_ORDER_STATUSES = ("pending", "confirmed")


def money(value: Any) -> float:
    """Montant arrondi au centime ; toute valeur illisible vaut 0."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0.0
    amount = float(value)
    if not math.isfinite(amount):
        return 0.0
    return round(amount, 2)


def valid_payment_amount(value: Any) -> Optional[float]:
    """Montant de paiement explicite, fini et strictement positif."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    amount = float(value)
    if not math.isfinite(amount) or amount <= 0:
        return None
    rounded = round(amount, 2)
    return rounded if rounded > 0 else None


def payment_options(profile: Optional[Dict[str, Any]],
                    supplier_user: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Moyens proposés au commerçant pour payer ce fournisseur.

    Espèces, virement et autre moyen sont toujours enregistrables. Wave
    et Orange Money n'apparaissent que si le compte fournisseur est au
    Sénégal, en FCFA, et si son propriétaire a configuré le numéro, le
    lien ou le code marchand correspondant : sinon ils sont absents de
    la liste, sans numéro ni lien.
    """
    options: List[Dict[str, Any]] = [
        {"method": "cash", "label": "Espèces"},
        {"method": "bank_transfer", "label": "Virement"},
        {"method": "other", "label": "Autre moyen"},
    ]
    profile = profile or {}
    supplier_user = supplier_user or {}
    country = str(supplier_user.get("country_code")
                  or profile.get("invoice_country_code") or "").upper()
    currency = str(supplier_user.get("currency") or "").upper()
    if country != "SN" or currency not in ("", "XOF"):
        return options
    wave_phone = str(profile.get("wave_phone") or "").strip()
    wave_link = str(profile.get("wave_link") or "").strip()
    if mobile_money_platform.enabled("wave") and (wave_phone or wave_link):
        options.append({
            "method": "wave", "label": "Wave",
            "phone": wave_phone or None, "link": wave_link or None,
            "name": str(profile.get("wave_name") or "").strip() or None,
        })
    orange_phone = str(profile.get("orange_money_phone") or "").strip()
    orange_code = str(profile.get("orange_money_merchant_code") or "").strip()
    if mobile_money_platform.enabled("orange_money") and (orange_phone or orange_code):
        options.append({
            "method": "orange_money", "label": "Orange Money",
            "phone": orange_phone or None,
            "merchant_code": orange_code or None,
            "name": str(profile.get("orange_money_name") or "").strip() or None,
        })
    return options


def method_allowed(method: Any, options: Iterable[Dict[str, Any]]) -> bool:
    return str(method or "") in {option.get("method") for option in options}


def _public_payment(entry: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "payment_id": entry.get("payment_id"),
        "kind": entry.get("kind") or "payment",
        "amount": money(entry.get("amount")),
        "method": entry.get("method"),
        "recorded_by_role": entry.get("recorded_by_role"),
        "recorded_by_name": entry.get("recorded_by_name"),
        "credit_note_id": entry.get("credit_note_id"),
        "note": entry.get("note"),
        "paid_at": entry.get("paid_at") or entry.get("created_at"),
        "created_at": entry.get("created_at"),
    }


def compute_debt(order: Dict[str, Any],
                 invoice: Optional[Dict[str, Any]],
                 entries: Iterable[Dict[str, Any]],
                 price_changes: Iterable[Dict[str, Any]] = ()) -> Dict[str, Any]:
    """La dette d'une commande, identique des deux côtés.

    Le total dû est celui de la facture quand elle existe, sinon celui du
    bon de commande. L'argent payé et les avoirs utilisés sont comptés
    séparément : seul l'argent payé alimente le grand livre.
    """
    invoice = invoice or None
    if invoice:
        total = money(invoice.get("total_amount", invoice.get("amount")))
        invoice_id = invoice.get("invoice_id")
        invoice_number = invoice.get("invoice_number")
        due_date = invoice.get("due_date")
    else:
        total = money(order.get("total_amount"))
        invoice_id = None
        invoice_number = None
        due_date = order.get("payment_due_date")

    payments: List[Dict[str, Any]] = []
    paid = 0.0
    credit_applied = 0.0
    for entry in entries:
        public = _public_payment(entry)
        if public["amount"] <= 0:
            continue
        payments.append(public)
        if public["kind"] == "credit_note":
            credit_applied += public["amount"]
        else:
            paid += public["amount"]
    payments.sort(key=lambda item: str(item.get("paid_at") or ""))
    paid = round(paid, 2)
    credit_applied = round(credit_applied, 2)
    settled = round(paid + credit_applied, 2)
    remaining = round(max(total - settled, 0.0), 2)

    if order.get("status") == "cancelled":
        status = PAYMENT_STATUS_CANCELLED
    elif total > 0 and remaining <= 0:
        status = PAYMENT_STATUS_PAID
    elif settled > 0:
        status = PAYMENT_STATUS_PARTIAL
    else:
        status = PAYMENT_STATUS_UNPAID

    return {
        "order_id": order.get("order_id"),
        "invoice_id": invoice_id,
        "invoice_number": invoice_number,
        "total_amount": total,
        "due_date": due_date,
        "paid_amount": paid,
        "credit_applied_amount": credit_applied,
        "settled_amount": settled,
        "remaining_amount": remaining,
        "payment_status": status,
        "payments": payments,
        "price_changes": [dict(change) for change in price_changes],
    }


def credit_note_available(credit_note: Optional[Dict[str, Any]]) -> float:
    """Reste utilisable d'un avoir actif, jamais négatif."""
    if not credit_note or credit_note.get("status") != "active":
        return 0.0
    return round(max(money(credit_note.get("amount"))
                     - money(credit_note.get("used_amount")), 0.0), 2)


def price_change_block_reason(order: Dict[str, Any], debt: Dict[str, Any]) -> Optional[str]:
    """Pourquoi le prix du bon de commande ne peut plus changer, ou None."""
    if order.get("status") not in PRICE_CHANGE_ORDER_STATUSES:
        return ("Le prix unitaire ne peut changer qu'avant l'expédition, "
                "avec l'accord de l'autre côté.")
    if debt.get("invoice_id"):
        return "Une facture existe déjà pour cette commande : son prix ne change plus."
    if debt.get("settled_amount", 0) > 0:
        return "Un paiement ou un avoir est déjà enregistré : le prix ne change plus."
    return None
