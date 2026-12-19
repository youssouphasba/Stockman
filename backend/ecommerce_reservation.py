"""Réservation du stock des commandes en ligne et expiration des impayées.

À la création d'une commande, ses articles sortent du stock disponible
(``ecommerce_sale.reserve``) : la vitrine, la caisse et les autres commandes
voient le même disponible, et deux clients ne peuvent pas promettre le même
article. La livraison convertit la réservation en vente sans seconde sortie.

Une commande à payer avant la livraison (Wave, Orange Money, Stripe, consignes
du commerçant) qui reste impayée et non confirmée expire : elle est annulée,
le stock revient et les limites de promotion consommées sont rendues.
Exceptions, jamais expirées automatiquement :

- paiement à la livraison : le client paie à la réception, le commerçant
  confirme, prépare ou annule lui-même ;
- paiement déclaré par le client : le commerçant vérifie sur son compte, la
  réservation tient pendant sa vérification ;
- commande confirmée ou en préparation : le commerçant l'a prise en charge ;
- paiement en ligne en cours de confirmation chez Stripe (prélèvement différé).

Le commerçant règle la durée dans « Paiement des commandes » (1 heure à
7 jours, 24 heures par défaut). Une commande Stripe expire au plus tard
2 heures après sa création : sa session de paiement dure 30 minutes et le
client peut en rouvrir une jusque-là ; un paiement Stripe reçu après
l'annulation est remboursé automatiquement par le service Stripe existant.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Mapping, Optional

import ecommerce_payment

DEFAULT_EXPIRY_HOURS = 24
MIN_EXPIRY_HOURS = 1
MAX_EXPIRY_HOURS = 7 * 24
# Plafond propre au paiement en ligne, quelle que soit la durée réglée.
STRIPE_MAX_EXPIRY_HOURS = 2

SETTINGS_FIELD = "ecommerce_reservation_settings"


class ReservationError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def default_settings() -> Dict[str, Any]:
    return {"enabled": True, "unpaid_expiry_hours": DEFAULT_EXPIRY_HOURS}


def normalize_settings(raw: Any) -> Dict[str, Any]:
    """Réglages lus depuis le compte ; une valeur illisible retombe sur le défaut."""
    if not isinstance(raw, Mapping):
        return default_settings()
    hours = raw.get("unpaid_expiry_hours")
    try:
        hours = int(hours)
    except (TypeError, ValueError):
        hours = DEFAULT_EXPIRY_HOURS
    hours = max(MIN_EXPIRY_HOURS, min(MAX_EXPIRY_HOURS, hours))
    return {"enabled": raw.get("enabled") is not False, "unpaid_expiry_hours": hours}


def settings_of(account: Mapping[str, Any]) -> Dict[str, Any]:
    return normalize_settings(account.get(SETTINGS_FIELD))


def validate_settings(data: Mapping[str, Any], current: Mapping[str, Any]) -> Dict[str, Any]:
    """Réglage saisi par le commerçant : seuls les champs fournis changent."""
    settings = normalize_settings(current)
    if data.get("reservation_enabled") is not None:
        settings["enabled"] = bool(data["reservation_enabled"])
    if data.get("unpaid_expiry_hours") is not None:
        hours = data["unpaid_expiry_hours"]
        if isinstance(hours, bool) or not isinstance(hours, (int, float)) or int(hours) != hours:
            raise ReservationError(422, "La durée de réservation doit être un nombre entier d'heures.")
        if not MIN_EXPIRY_HOURS <= int(hours) <= MAX_EXPIRY_HOURS:
            raise ReservationError(
                422,
                f"La durée de réservation va de {MIN_EXPIRY_HOURS} heure à {MAX_EXPIRY_HOURS // 24} jours.",
            )
        settings["unpaid_expiry_hours"] = int(hours)
    return settings


def settings_view(account: Mapping[str, Any]) -> Dict[str, Any]:
    settings = settings_of(account)
    return {
        "reservation_enabled": settings["enabled"],
        "unpaid_expiry_hours": settings["unpaid_expiry_hours"],
    }


def expiry_for(settings: Mapping[str, Any], payment_method: Optional[str], now: datetime) -> Optional[datetime]:
    """Échéance d'une nouvelle commande, ou None si elle n'expire pas automatiquement."""
    if not settings.get("enabled"):
        return None
    if payment_method == ecommerce_payment.ON_DELIVERY:
        return None
    hours = int(settings.get("unpaid_expiry_hours") or DEFAULT_EXPIRY_HOURS)
    if payment_method == ecommerce_payment.STRIPE:
        hours = min(hours, STRIPE_MAX_EXPIRY_HOURS)
    return now + timedelta(hours=hours)


def _aware(value: Any) -> Optional[datetime]:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def is_expired(order: Mapping[str, Any], now: datetime) -> bool:
    """Commande impayée dont l'échéance est passée et que le balayage doit annuler.

    Les anciennes commandes sans échéance ne sont jamais annulées après coup.
    """
    if order.get("status") not in {"pending", "awaiting_payment"} or order.get("sale_id"):
        return False
    payment = order.get("payment") if isinstance(order.get("payment"), dict) else {}
    if payment.get("status") != ecommerce_payment.AWAITING:
        return False
    if payment.get("method") == ecommerce_payment.ON_DELIVERY:
        return False
    if payment.get("checkout_status") == "processing":
        return False
    expires_at = _aware(order.get("stock_reservation_expires_at"))
    return bool(expires_at and expires_at <= now)


def expired_query(now: datetime) -> Dict[str, Any]:
    """Sélection Mongo du balayage, alignée sur ``is_expired``."""
    return {
        "status": {"$in": ["pending", "awaiting_payment"]},
        "sale_id": None,
        "payment.status": ecommerce_payment.AWAITING,
        "payment.method": {"$ne": ecommerce_payment.ON_DELIVERY},
        "payment.checkout_status": {"$ne": "processing"},
        "stock_reservation_expires_at": {"$ne": None, "$lte": now},
    }
