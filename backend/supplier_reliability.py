"""Règles de fiabilité du module Fournisseurs (bloc 1).

Fonctions pures, sans accès base de données, pour que les routes relisent
toujours la vérité côté serveur : catalogue du fournisseur, transitions
d'état strictes et profil public limité aux champs nécessaires.
"""

from __future__ import annotations

import math
from typing import Any, Dict, Iterable, Optional

# Champs d'un profil fournisseur visibles par les autres commerçants.
# Le téléphone, l'adresse précise et toutes les mentions légales de facture
# (SIREN, NINEA, RCCM, TVA…) ne sont jamais exposés dans le marketplace :
# ils ne servent qu'à la facturation et à la relation déjà établie.
PUBLIC_SUPPLIER_PROFILE_FIELDS = (
    "user_id",
    "company_name",
    "description",
    "city",
    "categories",
    "delivery_zones",
    "min_order_amount",
    "average_delivery_days",
    "rating_average",
    "rating_count",
    "is_verified",
)

# Transitions autorisées pour le commerçant sur sa commande.
# Commande connectée (marketplace) : le fournisseur confirme et expédie,
# le commerçant ne peut qu'annuler avant confirmation puis valider la
# réception via la confirmation de livraison (jamais un simple statut).
MERCHANT_CONNECTED_TRANSITIONS: Dict[str, tuple] = {
    "pending": ("cancelled",),
    "confirmed": (),
    "shipped": (),
    "partially_delivered": (),
    "delivered": (),
    "cancelled": (),
}

# Commande manuelle (fiche fournisseur) : le commerçant pilote tout,
# mais toujours dans l'ordre, sans retour en arrière ni saut d'étape.
MERCHANT_MANUAL_TRANSITIONS: Dict[str, tuple] = {
    "pending": ("confirmed", "cancelled"),
    "confirmed": ("shipped", "cancelled"),
    "shipped": ("delivered",),
    "partially_delivered": ("delivered",),
    "delivered": (),
    "cancelled": (),
}

# Transitions autorisées pour le fournisseur connecté.
# Il ne marque jamais « livrée » : seul le commerçant valide la réception.
SUPPLIER_TRANSITIONS: Dict[str, tuple] = {
    "pending": ("confirmed", "cancelled"),
    "confirmed": ("shipped", "cancelled"),
    "shipped": (),
    "partially_delivered": (),
    "delivered": (),
    "cancelled": (),
}


def public_supplier_profile(profile: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Ne garde que les champs publics nécessaires d'un profil fournisseur."""
    if not profile:
        return None
    return {field: profile.get(field) for field in PUBLIC_SUPPLIER_PROFILE_FIELDS}


def valid_quantity(value: Any) -> Optional[int]:
    """Quantité entière strictement positive, sinon None (rejet)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        quantity = value
    elif isinstance(value, float) and value.is_integer():
        quantity = int(value)
    else:
        return None
    return quantity if quantity > 0 else None


def valid_price(value: Any) -> Optional[float]:
    """Prix fini et positif ou nul, sinon None (rejet)."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    price = float(value)
    if not math.isfinite(price) or price < 0:
        return None
    return price


def catalog_product_orderable(product: Optional[Dict[str, Any]], supplier_user_id: str) -> bool:
    """Un produit catalogue n'est commandable que s'il appartient au
    fournisseur visé, est disponible et publié (les anciens produits sans
    statut de publication restent commandables, comme dans la recherche).
    Un brouillon, un produit archivé ou celui d'un autre fournisseur ne
    l'est jamais."""
    if not product:
        return False
    if product.get("supplier_user_id") != supplier_user_id:
        return False
    if product.get("available") is not True:
        return False
    status = product.get("publication_status")
    return status is None or status == "published"


def transition_allowed(table: Dict[str, tuple], current: Optional[str], target: Optional[str]) -> bool:
    return target in table.get(current or "", ())


def aggregate_quantities(items: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    """Total par produit, pour contrôler stock et minimum de commande
    même si le même produit apparaît sur plusieurs lignes."""
    totals: Dict[str, int] = {}
    for item in items:
        totals[item["product_id"]] = totals.get(item["product_id"], 0) + int(item["quantity"])
    return totals
