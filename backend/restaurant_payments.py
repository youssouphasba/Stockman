"""Règlement partiel d'une addition restaurant et visibilité Wave / Orange Money.

Règle absolue (Youssoupha) : Wave et Orange Money n'existent qu'au Sénégal et
uniquement si le propriétaire les a configurés (numéro/lien Wave, numéro ou code
marchand Orange Money — la configuration e-commerce existante, pas un second
système). Hors Sénégal ou non configuré : aucun bouton, et le serveur refuse
l'encaissement. Le générique « mobile_money » n'est jamais stocké : il est
rattaché à l'opérateur configuré (anciens clients), sinon refusé.

Ce module est pur (aucune base, aucun réseau) pour être testé unitairement.
Le serveur calcule le reste dû ; le client ne fait qu'afficher.
"""

import re
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

CASH = "cash"
CARD = "card"
WAVE = "wave"
ORANGE_MONEY = "orange_money"
CREDIT = "credit"  # « Ardoise » à l'écran
GENERIC_MOBILE_MONEY = "mobile_money"

METHOD_LABELS: Dict[str, str] = {
    CASH: "Espèces",
    CARD: "Carte",
    WAVE: "Wave",
    ORANGE_MONEY: "Orange Money",
    CREDIT: "Ardoise",
}


class RestaurantPaymentError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _clean(value: Any) -> Optional[str]:
    text = str(value or "").strip()
    return text or None


def payment_options(account: Mapping[str, Any], *, mobile_money_offered: bool, wave_platform_enabled: bool = True, orange_money_platform_enabled: bool = True) -> Dict[str, Any]:
    """Ce que la caisse a le droit d'afficher.

    mobile_money_offered vient de ecommerce_payment.mobile_money_offered
    (Sénégal + XOF). Si c'est faux, on ne renvoie ni numéro ni lien : rien à
    afficher, nulle part.
    """
    wave_phone = _clean(account.get("ecommerce_wave_phone"))
    wave_link = _clean(account.get("ecommerce_wave_link"))
    wave_qr = bool(account.get("ecommerce_wave_api_key_encrypted"))
    om_phone = _clean(account.get("ecommerce_orange_money_phone"))
    om_merchant_code = _clean(account.get("ecommerce_orange_money_merchant_code"))
    if not mobile_money_offered:
        return {
            "mobile_money_available": False,
            "wave": {"available": False, "phone": None, "link": None, "qr_available": False},
            "orange_money": {
                "available": False,
                "phone": None,
                "merchant_code": None,
                "qr_available": False,
            },
        }
    wave_available = bool(wave_platform_enabled and (wave_phone or wave_link or wave_qr))
    om_available = bool(orange_money_platform_enabled and (om_phone or om_merchant_code))
    return {
        "mobile_money_available": wave_available or om_available,
        "wave": {
            "available": wave_available,
            "phone": wave_phone if wave_available else None,
            "link": wave_link if wave_available else None,
            "qr_available": bool(wave_available and wave_qr),
        },
        "orange_money": {
            "available": om_available,
            "phone": om_phone if om_available else None,
            "merchant_code": om_merchant_code if om_available else None,
            "qr_available": bool(om_available and om_merchant_code),
        },
    }


def _round_money(value: Any) -> float:
    try:
        return round(float(value or 0), 2)
    except (TypeError, ValueError):
        raise RestaurantPaymentError(422, "payment_amount_invalid", "Montant de paiement invalide.")


def normalize_method(raw_method: Any, options: Mapping[str, Any]) -> str:
    """Méthode stockée, ou refus. Wave/Orange Money exigent la configuration."""
    method = str(raw_method or "").strip().lower()
    if method in (CASH, CARD, CREDIT):
        return method
    if method == GENERIC_MOBILE_MONEY:
        # Anciens clients : rattacher à l'opérateur réellement configuré.
        if options.get("orange_money", {}).get("available"):
            return ORANGE_MONEY
        if options.get("wave", {}).get("available"):
            return WAVE
        raise RestaurantPaymentError(
            422,
            "mobile_money_unavailable",
            "Wave et Orange Money ne sont pas configurés pour cet établissement.",
        )
    if method in (WAVE, ORANGE_MONEY):
        if options.get(method, {}).get("available"):
            return method
        raise RestaurantPaymentError(
            422,
            "mobile_money_unavailable",
            f"{METHOD_LABELS[method]} n'est pas configuré pour cet établissement.",
        )
    raise RestaurantPaymentError(422, "payment_method_invalid", "Moyen de paiement inconnu.")


def normalize_payment(entry: Mapping[str, Any], options: Mapping[str, Any]) -> Dict[str, Any]:
    if not isinstance(entry, Mapping):
        raise RestaurantPaymentError(422, "payment_invalid", "Paiement invalide.")
    amount = _round_money(entry.get("amount"))
    if amount <= 0:
        raise RestaurantPaymentError(422, "payment_amount_invalid", "Le montant encaissé doit être supérieur à zéro.")
    payment: Dict[str, Any] = {
        "method": normalize_method(entry.get("method"), options),
        "amount": amount,
    }
    client_payment_id = _clean(entry.get("client_payment_id"))
    if client_payment_id:
        payment["client_payment_id"] = client_payment_id[:80]
    reference = _clean(entry.get("reference"))
    if reference:
        payment["reference"] = reference[:80]
    guest_index = entry.get("guest_index")
    if isinstance(guest_index, int) and guest_index >= 0:
        payment["guest_index"] = guest_index
    return payment


def paid_amount(partial_payments: Sequence[Mapping[str, Any]] | None) -> float:
    return round(sum(_round_money(p.get("amount")) for p in (partial_payments or []) if isinstance(p, Mapping)), 2)


def remaining_due(total_amount: Any, partial_payments: Sequence[Mapping[str, Any]] | None) -> float:
    return max(0.0, round(_round_money(total_amount) - paid_amount(partial_payments), 2))


def merge_partial_payments(
    existing: Sequence[Mapping[str, Any]] | None,
    new_entries: Sequence[Mapping[str, Any]],
    *,
    total_amount: Any,
    options: Mapping[str, Any],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], float]:
    """Ajoute des règlements partiels, idempotent par client_payment_id.

    Renvoie (tous les paiements, ceux réellement ajoutés, reste dû serveur).
    Rejouer le même client_payment_id avec le même montant/moyen ne double
    rien ; le rejouer avec un autre montant est refusé. Dépasser le reste dû
    est refusé : la table ne se clôture que soldée, jamais en trop-perçu.
    """
    merged: List[Dict[str, Any]] = [dict(p) for p in (existing or []) if isinstance(p, Mapping)]
    by_client_id = {
        str(p["client_payment_id"]): p for p in merged if _clean(p.get("client_payment_id"))
    }
    added: List[Dict[str, Any]] = []
    for entry in new_entries or []:
        payment = normalize_payment(entry, options)
        client_id = payment.get("client_payment_id")
        if client_id and client_id in by_client_id:
            previous = by_client_id[client_id]
            if _round_money(previous.get("amount")) != payment["amount"] or str(previous.get("method")) != payment["method"]:
                raise RestaurantPaymentError(
                    409,
                    "payment_id_conflict",
                    "Ce règlement a déjà été enregistré avec un autre montant ou moyen de paiement.",
                )
            continue
        merged.append(payment)
        added.append(payment)
        if client_id:
            by_client_id[client_id] = payment
    total = _round_money(total_amount)
    paid = paid_amount(merged)
    if paid > total + 0.01:
        raise RestaurantPaymentError(
            422,
            "payment_exceeds_remaining",
            f"Les règlements ({paid}) dépassent le reste dû de l'addition ({total}).",
        )
    return merged, added, remaining_due(total, merged)


def whatsapp_digits(phone: Any) -> str:
    """Numéro pour un lien wa.me : chiffres uniquement, jamais de « + »."""
    digits = re.sub(r"\D", "", str(phone or ""))
    if digits.startswith("00"):
        digits = digits[2:]
    return digits
