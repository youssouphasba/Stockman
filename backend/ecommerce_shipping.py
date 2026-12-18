"""Livraison générique du commerçant, hors Boxtal et Denkma.

Le commerçant définit ses zones (pays, régions, villes, préfixes de code
postal) et ses tarifs (forfait, poids, montant du panier). Le retrait en
boutique et la livraison locale sont des modes distincts, avec leur propre
tarif saisi. Aucun montant n'est inventé : un franco de port n'existe que si
le commerçant a saisi un seuil, et un tarif au poids n'est proposé que si
chaque article du panier a un poids saisi.

Le serveur est seul juge : la vitrine demande un devis, la commande recalcule
tout et refuse un mode qui n'est pas proposé pour la destination.
Tous les montants de calcul sont en centimes entiers.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Mapping, Optional, Sequence

MAX_ZONES = 50
MAX_RATES = 100
RATE_KINDS = ("flat", "weight", "cart")


class ShippingError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def to_cents(value: Any) -> int:
    """Montant saisi ou calculé vers des centimes entiers, arrondi demi-supérieur."""
    try:
        amount = Decimal(str(value if value is not None else 0))
    except Exception:
        return 0
    return int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def from_cents(cents: int) -> float:
    return round(int(cents) / 100, 2)


def _text(value: Any, limit: int = 160) -> str:
    return str(value or "").strip()[:limit]


def _fold(value: Any) -> str:
    """Comparaison insensible à la casse et aux accents (Dakar, Thiès…)."""
    raw = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(ch for ch in raw if not unicodedata.combining(ch)).strip().casefold()


def _list_text(value: Any, limit: int = 100) -> List[str]:
    if isinstance(value, str):
        parts = re.split(r"[,;\n]", value)
    elif isinstance(value, Sequence):
        parts = list(value)
    else:
        parts = []
    out: List[str] = []
    for part in parts:
        item = _text(part, 120)
        if item and _fold(item) not in {_fold(existing) for existing in out}:
            out.append(item)
        if len(out) >= limit:
            break
    return out


def _optional_amount(value: Any, label: str) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        amount = float(value)
    except (TypeError, ValueError):
        raise ShippingError(422, f"{label} doit être un montant valide.")
    if amount < 0:
        raise ShippingError(422, f"{label} ne peut pas être négatif.")
    return from_cents(to_cents(amount))


def _amount(value: Any, label: str) -> float:
    amount = _optional_amount(value, label)
    if amount is None:
        raise ShippingError(422, f"{label} doit être saisi par le commerçant.")
    return amount


def _optional_number(value: Any, label: str) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ShippingError(422, f"{label} doit être un nombre valide.")
    if number < 0:
        raise ShippingError(422, f"{label} ne peut pas être négatif.")
    return number


def empty_settings() -> Dict[str, Any]:
    return {
        "enabled": False,
        "zones": [],
        "rates": [],
        "pickup": {"enabled": False, "name": "", "address": "", "instructions": "", "fee": None},
        "local": {
            "enabled": False, "name": "", "cities": [], "postal_prefixes": [],
            "fee": None, "free_over": None, "min_cart": None,
        },
    }


def normalize_settings(raw: Any) -> Dict[str, Any]:
    """Valide et nettoie les réglages saisis ; lève ShippingError avec un message clair."""
    data = raw if isinstance(raw, Mapping) else {}
    zones_in = data.get("zones") if isinstance(data.get("zones"), list) else []
    rates_in = data.get("rates") if isinstance(data.get("rates"), list) else []
    if len(zones_in) > MAX_ZONES:
        raise ShippingError(422, f"{MAX_ZONES} zones de livraison au maximum.")
    if len(rates_in) > MAX_RATES:
        raise ShippingError(422, f"{MAX_RATES} tarifs de livraison au maximum.")

    zones: List[Dict[str, Any]] = []
    zone_ids = set()
    for entry in zones_in:
        if not isinstance(entry, Mapping):
            continue
        name = _text(entry.get("name"), 120)
        if not name:
            raise ShippingError(422, "Chaque zone de livraison doit avoir un nom.")
        countries = [code.upper()[:2] for code in _list_text(entry.get("countries")) if len(code.strip()) == 2]
        regions = _list_text(entry.get("regions"))
        cities = _list_text(entry.get("cities"))
        prefixes = [re.sub(r"\s+", "", item).upper() for item in _list_text(entry.get("postal_prefixes"))]
        if not (countries or regions or cities or prefixes):
            raise ShippingError(
                422,
                f"La zone « {name} » doit préciser au moins un pays, une région, une ville ou un préfixe de code postal.",
            )
        zone_id = _text(entry.get("id"), 80) or f"zone_{uuid.uuid4().hex[:10]}"
        if zone_id in zone_ids:
            zone_id = f"zone_{uuid.uuid4().hex[:10]}"
        zone_ids.add(zone_id)
        zones.append({
            "id": zone_id, "name": name, "countries": countries, "regions": regions,
            "cities": cities, "postal_prefixes": prefixes,
        })

    rates: List[Dict[str, Any]] = []
    rate_ids = set()
    for entry in rates_in:
        if not isinstance(entry, Mapping):
            continue
        name = _text(entry.get("name"), 120)
        if not name:
            raise ShippingError(422, "Chaque tarif de livraison doit avoir un nom.")
        zone_id = _text(entry.get("zone_id"), 80)
        if zone_id not in zone_ids:
            raise ShippingError(422, f"Le tarif « {name} » doit être rattaché à une zone existante.")
        kind = _text(entry.get("kind"), 20) or "flat"
        if kind not in RATE_KINDS:
            raise ShippingError(422, f"Le type du tarif « {name} » est invalide.")
        price = _amount(entry.get("price"), f"Le prix du tarif « {name} »")
        min_weight = _optional_number(entry.get("min_weight_kg"), "Le poids minimum")
        max_weight = _optional_number(entry.get("max_weight_kg"), "Le poids maximum")
        min_cart = _optional_amount(entry.get("min_cart"), "Le montant minimum du panier")
        max_cart = _optional_amount(entry.get("max_cart"), "Le montant maximum du panier")
        if kind == "weight" and min_weight is None and max_weight is None:
            raise ShippingError(422, f"Le tarif au poids « {name} » doit préciser un poids minimum ou maximum.")
        if kind == "cart" and min_cart is None and max_cart is None:
            raise ShippingError(422, f"Le tarif selon le panier « {name} » doit préciser un montant minimum ou maximum.")
        if min_weight is not None and max_weight is not None and max_weight < min_weight:
            raise ShippingError(422, f"Le poids maximum du tarif « {name} » est inférieur au poids minimum.")
        if min_cart is not None and max_cart is not None and max_cart < min_cart:
            raise ShippingError(422, f"Le montant maximum du tarif « {name} » est inférieur au montant minimum.")
        rate_id = _text(entry.get("id"), 80) or f"rate_{uuid.uuid4().hex[:10]}"
        if rate_id in rate_ids:
            rate_id = f"rate_{uuid.uuid4().hex[:10]}"
        rate_ids.add(rate_id)
        rates.append({
            "id": rate_id, "zone_id": zone_id, "name": name, "kind": kind, "price": price,
            "min_weight_kg": min_weight, "max_weight_kg": max_weight,
            "min_cart": min_cart, "max_cart": max_cart,
            "free_over": _optional_amount(entry.get("free_over"), "Le seuil de livraison offerte"),
            "enabled": entry.get("enabled") is not False,
            "estimate": _text(entry.get("estimate"), 120) or None,
        })

    pickup_in = data.get("pickup") if isinstance(data.get("pickup"), Mapping) else {}
    pickup_enabled = pickup_in.get("enabled") is True
    pickup = {
        "enabled": pickup_enabled,
        "name": _text(pickup_in.get("name"), 120),
        "address": _text(pickup_in.get("address"), 300),
        "instructions": _text(pickup_in.get("instructions"), 500),
        "fee": _optional_amount(pickup_in.get("fee"), "Les frais de retrait"),
    }
    if pickup_enabled:
        if not pickup["name"]:
            raise ShippingError(422, "Le retrait en boutique doit avoir un nom affiché au client.")
        if pickup["fee"] is None:
            raise ShippingError(422, "Saisissez les frais de retrait, 0 si le retrait est gratuit.")

    local_in = data.get("local") if isinstance(data.get("local"), Mapping) else {}
    local_enabled = local_in.get("enabled") is True
    local = {
        "enabled": local_enabled,
        "name": _text(local_in.get("name"), 120),
        "cities": _list_text(local_in.get("cities")),
        "postal_prefixes": [re.sub(r"\s+", "", item).upper() for item in _list_text(local_in.get("postal_prefixes"))],
        "fee": _optional_amount(local_in.get("fee"), "Le prix de la livraison locale"),
        "free_over": _optional_amount(local_in.get("free_over"), "Le seuil de livraison locale offerte"),
        "min_cart": _optional_amount(local_in.get("min_cart"), "Le montant minimum de la livraison locale"),
    }
    if local_enabled:
        if not local["name"]:
            raise ShippingError(422, "La livraison locale doit avoir un nom affiché au client.")
        if local["fee"] is None:
            raise ShippingError(422, "Saisissez le prix de la livraison locale, 0 si elle est gratuite.")
        if not (local["cities"] or local["postal_prefixes"]):
            raise ShippingError(422, "La livraison locale doit préciser au moins une ville ou un préfixe de code postal.")

    enabled = data.get("enabled") is True
    if enabled and not (rates or pickup_enabled or local_enabled):
        raise ShippingError(422, "Ajoutez au moins un tarif, le retrait en boutique ou la livraison locale avant d'activer la livraison.")
    return {"enabled": enabled, "zones": zones, "rates": rates, "pickup": pickup, "local": local}


def settings_of(account: Mapping[str, Any]) -> Dict[str, Any]:
    raw = account.get("ecommerce_shipping")
    try:
        return normalize_settings(raw if isinstance(raw, Mapping) else {})
    except ShippingError:
        # Réglages anciens ou incomplets : rien n'est proposé plutôt qu'un tarif inventé.
        return empty_settings()


def offered(account: Mapping[str, Any]) -> bool:
    settings = settings_of(account)
    return bool(settings["enabled"] and (settings["rates"] or settings["pickup"]["enabled"] or settings["local"]["enabled"]))


def normalize_destination(raw: Any) -> Dict[str, Any]:
    data = raw if isinstance(raw, Mapping) else {}
    return {
        "country": _text(data.get("country"), 2).upper(),
        "region": _text(data.get("region"), 120),
        "city": _text(data.get("city"), 120),
        "postal_code": re.sub(r"\s+", "", _text(data.get("postal_code"), 20)).upper(),
        "address": _text(data.get("address"), 500),
    }


def _zone_specificity(zone: Mapping[str, Any], destination: Mapping[str, Any]) -> Optional[int]:
    """None si la zone ne couvre pas la destination ; sinon un score de précision.

    Chaque dimension renseignée dans la zone doit correspondre. Le préfixe de
    code postal le plus long gagne, puis la ville, puis la région, puis le pays :
    une zone « Paris 75 » passe avant une zone « France ».
    """
    score = 0
    countries = zone.get("countries") or []
    if countries:
        if destination.get("country") not in countries:
            return None
        score = max(score, 40)
    regions = zone.get("regions") or []
    if regions:
        if _fold(destination.get("region")) not in {_fold(item) for item in regions}:
            return None
        score = max(score, 60)
    cities = zone.get("cities") or []
    if cities:
        if _fold(destination.get("city")) not in {_fold(item) for item in cities}:
            return None
        score = max(score, 80)
    prefixes = zone.get("postal_prefixes") or []
    if prefixes:
        postal = destination.get("postal_code") or ""
        matched = [prefix for prefix in prefixes if postal and postal.startswith(prefix)]
        if not matched:
            return None
        score = max(score, 100 + max(len(prefix) for prefix in matched))
    return score


def _option(
    option_id: str, kind: str, name: str, fee_cents: int, free_over: Optional[float],
    subtotal_cents: int, *, zone_name: Optional[str] = None, estimate: Optional[str] = None,
    detail: Optional[str] = None,
) -> Dict[str, Any]:
    free_over_cents = to_cents(free_over) if free_over is not None else None
    free = free_over_cents is not None and subtotal_cents >= free_over_cents
    charged = 0 if free else fee_cents
    return {
        "id": option_id,
        "provider": "merchant",
        "kind": kind,
        "name": name,
        "zone_name": zone_name,
        "estimate": estimate,
        "detail": detail,
        "fee_cents": charged,
        "fee": from_cents(charged),
        "fee_before_free_cents": fee_cents,
        "free": charged == 0,
        "free_over_cents": free_over_cents,
        "free_over": from_cents(free_over_cents) if free_over_cents is not None else None,
        "remaining_for_free_cents": (
            max(0, free_over_cents - subtotal_cents) if free_over_cents is not None and not free else None
        ),
        "remaining_for_free": (
            from_cents(max(0, free_over_cents - subtotal_cents)) if free_over_cents is not None and not free else None
        ),
    }


def quote(
    settings: Mapping[str, Any],
    destination_raw: Any,
    *,
    subtotal_cents: int,
    total_weight_kg: Optional[float],
) -> Dict[str, Any]:
    """Modes proposés pour une destination et un panier, du moins cher au plus cher.

    total_weight_kg vaut None quand un article n'a pas de poids saisi : les
    tarifs au poids sont alors écartés, jamais estimés.
    """
    destination = normalize_destination(destination_raw)
    if not settings.get("enabled"):
        return {"enabled": False, "options": [], "destination": destination, "weight_kg": total_weight_kg}
    options: List[Dict[str, Any]] = []

    zones = settings.get("zones") or []
    scored = []
    for index, zone in enumerate(zones):
        specificity = _zone_specificity(zone, destination)
        if specificity is not None:
            scored.append((specificity, -index, zone))
    if scored:
        # Seule la zone la plus précise qui couvre la destination propose ses tarifs.
        best = max(score for score, _neg, _zone in scored)
        for rate in settings.get("rates") or []:
            if rate.get("enabled") is False:
                continue
            zone = next((item for item in zones if item.get("id") == rate.get("zone_id")), None)
            if not zone or _zone_specificity(zone, destination) != best:
                continue
            kind = rate.get("kind") or "flat"
            if kind == "weight":
                if total_weight_kg is None:
                    continue
                if rate.get("min_weight_kg") is not None and total_weight_kg < float(rate["min_weight_kg"]):
                    continue
                if rate.get("max_weight_kg") is not None and total_weight_kg > float(rate["max_weight_kg"]):
                    continue
            if kind == "cart":
                if rate.get("min_cart") is not None and subtotal_cents < to_cents(rate["min_cart"]):
                    continue
                if rate.get("max_cart") is not None and subtotal_cents > to_cents(rate["max_cart"]):
                    continue
            options.append(_option(
                str(rate["id"]), "shipping", str(rate["name"]), to_cents(rate["price"]),
                rate.get("free_over"), subtotal_cents,
                zone_name=str(zone.get("name") or ""), estimate=rate.get("estimate"),
            ))

    local = settings.get("local") or {}
    if local.get("enabled"):
        city_match = bool(local.get("cities")) and _fold(destination.get("city")) in {_fold(item) for item in local["cities"]}
        postal = destination.get("postal_code") or ""
        prefix_match = bool(local.get("postal_prefixes")) and any(
            postal.startswith(prefix) for prefix in local["postal_prefixes"] if prefix
        )
        # Ville ou préfixe suffit pour le local ; les deux renseignés, l'un des deux suffit aussi
        # (le client sénégalais connaît sa ville, le client français son code postal).
        if (city_match or prefix_match) and (
            local.get("min_cart") is None or subtotal_cents >= to_cents(local["min_cart"])
        ):
            options.append(_option(
                "local", "local", str(local["name"]), to_cents(local["fee"]),
                local.get("free_over"), subtotal_cents,
            ))

    pickup = settings.get("pickup") or {}
    if pickup.get("enabled"):
        detail = " · ".join(part for part in [pickup.get("address"), pickup.get("instructions")] if part) or None
        options.append(_option(
            "pickup", "pickup", str(pickup["name"]), to_cents(pickup["fee"]), None, subtotal_cents,
            detail=detail,
        ))

    options.sort(key=lambda item: (item["fee_cents"], item["name"].casefold()))
    return {"enabled": True, "options": options, "destination": destination, "weight_kg": total_weight_kg}


def choose(
    settings: Mapping[str, Any],
    option_id: Any,
    destination_raw: Any,
    *,
    subtotal_cents: int,
    total_weight_kg: Optional[float],
) -> Dict[str, Any]:
    """Mode retenu pour la commande, recalculé ; refuse tout mode non proposé."""
    result = quote(settings, destination_raw, subtotal_cents=subtotal_cents, total_weight_kg=total_weight_kg)
    wanted = _text(option_id, 80)
    for option in result["options"]:
        if option["id"] == wanted:
            return {**option, "destination": result["destination"], "weight_kg": total_weight_kg}
    if not result["options"]:
        raise ShippingError(
            422,
            "Aucun mode de livraison n'est proposé pour cette destination. Vérifiez la ville, le code postal et le pays, ou contactez la boutique.",
        )
    raise ShippingError(422, "Ce mode de livraison n'est pas proposé pour cette commande. Choisissez un mode dans la liste.")


def public_summary(settings: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
    """Ce que la vitrine peut annoncer sans destination : modes et franco saisis."""
    if not settings.get("enabled"):
        return None
    free_over_values = [
        rate["free_over"] for rate in settings.get("rates") or []
        if rate.get("enabled") is not False and rate.get("free_over") is not None
    ]
    local = settings.get("local") or {}
    if local.get("enabled") and local.get("free_over") is not None:
        free_over_values.append(local["free_over"])
    pickup = settings.get("pickup") or {}
    return {
        "enabled": True,
        "has_shipping": bool(settings.get("rates")),
        "has_local": bool(local.get("enabled")),
        "has_pickup": bool(pickup.get("enabled")),
        "pickup_name": pickup.get("name") or None,
        "local_name": local.get("name") or None,
        # Plus petit seuil saisi, pour le message « plus que X pour la livraison offerte ».
        "free_over": min(free_over_values) if free_over_values else None,
    }
