"""Checklist de mise en ligne de la boutique (bloc 4, benchmark Shopify).

Shopify ne laisse pas ouvrir une boutique vide sans le dire : produits
publiés, paiement, livraison, politiques et coordonnées sont vérifiés avant
l'ouverture. Ici, la checklist est calculée côté serveur depuis l'état réel
du compte ; l'écran commerçant l'affiche telle quelle, et la mise en ligne
d'une boutique encore fermée est refusée tant qu'un point obligatoire
manque. Une boutique déjà en ligne n'est jamais refermée par ce contrôle :
le commerçant voit ce qui reste à corriger sans perdre ses ventes.

Chaque point dit quoi faire, en langage clair, et où le faire (`step` :
étape des réglages boutique à ouvrir).
"""

from __future__ import annotations

from typing import Any, Dict, List, Mapping, Optional

import ecommerce_collections
import ecommerce_payment
import mobile_money_platform
import ecommerce_shipping


def _text(value: Any) -> str:
    return str(value or "").strip()


def payment_ready(account: Mapping[str, Any]) -> bool:
    """Un moyen de paiement réellement proposé, ou des consignes écrites."""
    if ecommerce_payment.public_options(account):
        return True
    return bool(_text(account.get("ecommerce_payment_instructions")))


def delivery_ready(account: Mapping[str, Any], *, boxtal_offered: bool = False,
                   denkma_offered: bool = False) -> bool:
    """Livraison générique, Boxtal, Denkma, ou consignes écrites (retrait…)."""
    if boxtal_offered or denkma_offered or ecommerce_shipping.offered(account):
        return True
    return bool(_text(account.get("ecommerce_delivery_info")))


def policies_ready(account: Mapping[str, Any]) -> bool:
    """Conditions de vente publiées, avec un vrai texte (pas « à compléter »)."""
    terms = ecommerce_collections.policies_of(account).get("terms") or {}
    return bool(terms.get("enabled") is True and _text(terms.get("body"))
                and not ecommerce_collections.policy_placeholder(terms.get("body")))


def contact_ready(account: Mapping[str, Any]) -> bool:
    """Au moins un moyen de joindre la boutique, saisi dans ses réglages."""
    return any(_text(account.get(field)) for field in (
        "ecommerce_contact_email", "ecommerce_contact_phone",
        "ecommerce_whatsapp_phone", "ecommerce_contact_address",
    ))


def readiness(account: Mapping[str, Any], *, online_products: int,
              boxtal_offered: bool = False, denkma_offered: bool = False) -> Dict[str, Any]:
    """État de préparation : points faits / à faire et verdict d'ouverture."""
    items: List[Dict[str, Any]] = [
        {
            "key": "products",
            "label": "Produits en ligne",
            "done": online_products > 0,
            "detail": (f"{online_products} produit(s) visible(s) et commandable(s) sur la boutique."
                       if online_products > 0 else
                       "Aucun produit visible sur la boutique : mettez au moins un produit "
                       "« En ligne » avec un prix et du stock."),
            "step": "products",
        },
        {
            "key": "payment",
            "label": "Paiement choisi",
            "done": payment_ready(account),
            "detail": ("Vos clients savent comment vous payer."
                       if payment_ready(account) else
                       "Choisissez comment vos clients vous paient : "
                       + ", ".join([label for wallet, label in (("wave", "Wave"), ("orange_money", "Orange Money")) if mobile_money_platform.enabled(wallet)] + ["carte en ligne", "paiement à la livraison"])
                       + ", ou écrivez vos consignes."),
            "step": "payment",
        },
        {
            "key": "delivery",
            "label": "Livraison ou retrait",
            "done": delivery_ready(account, boxtal_offered=boxtal_offered, denkma_offered=denkma_offered),
            "detail": ("Vos clients savent comment recevoir leur commande."
                       if delivery_ready(account, boxtal_offered=boxtal_offered, denkma_offered=denkma_offered) else
                       "Indiquez comment vos clients reçoivent leur commande : livraison, "
                       "point relais, Denkma, retrait en boutique ou vos consignes."),
            "step": "delivery",
        },
        {
            "key": "policies",
            "label": "Conditions de vente",
            "done": policies_ready(account),
            "detail": ("Vos conditions de vente sont publiées."
                       if policies_ready(account) else
                       "Écrivez et publiez vos conditions de vente (commande, paiement, "
                       "retours) : le client les accepte avant de commander."),
            "step": "collections-policies",
        },
        {
            "key": "contact",
            "label": "Coordonnées",
            "done": contact_ready(account),
            "detail": ("Vos clients peuvent vous joindre."
                       if contact_ready(account) else
                       "Ajoutez un e-mail, un téléphone, un WhatsApp ou une adresse "
                       "affichés sur la boutique."),
            "step": "contact",
        },
    ]
    missing = [item for item in items if not item["done"]]
    return {
        "ready": not missing,
        "done_count": len(items) - len(missing),
        "total_count": len(items),
        "items": items,
        "missing": [item["key"] for item in missing],
    }


def missing_labels(state: Mapping[str, Any]) -> str:
    labels = [item["label"].lower() for item in state.get("items") or [] if not item.get("done")]
    return ", ".join(labels)
