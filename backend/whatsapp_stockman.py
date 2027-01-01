"""WhatsApp Stockman Pro, sur le modèle technique de Denkma.

Numéro Stockman dédié, API WhatsApp Cloud de Meta en direct, modèles approuvés
hors fenêtre de 24 heures et réponses libres dans la fenêtre ouverte par le
commerçant. Aucun envoi d'activation sans consentement explicite ni numéro
configuré. L'interrupteur plateforme est ouvert par défaut dès que le
numéro est configuré ; le superadmin peut le couper dans l'admin.

Les secrets restent côté serveur, dans les variables d'environnement :
WHATSAPP_STOCKMAN_PHONE_NUMBER_ID, WHATSAPP_STOCKMAN_ACCESS_TOKEN,
WHATSAPP_STOCKMAN_APP_SECRET et WHATSAPP_STOCKMAN_VERIFY_TOKEN.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import mimetypes
import os
import re
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, quote, urlparse

logger = logging.getLogger(__name__)

CONSENT_TEXT_VERSION = "2026-12-18-v1"
CONSENT_TEXT = (
    "J'accepte de recevoir sur WhatsApp les messages de Stockman Pro liés à mon "
    "compte et à l'aide au démarrage. Je peux répondre STOP à tout moment."
)

# Nouveau texte bienvenue : modèle Meta v2 à soumettre et faire approuver avant
# mise en production (l'ancien stockman_bienvenue_v1 reste celui approuvé).
WELCOME_BODY = (
    "Bonjour {{1}}, bienvenue chez Stockman. Votre boutique est prête. Pour "
    "commencer, ajoutez vos produits comme vous voulez : collez une liste en "
    "texte, importez un fichier CSV ou Excel, ou reprenez les données de votre "
    "ancien logiciel. Stockman prépare votre catalogue, vous vérifiez, puis vous "
    "vendez. Notre équipe vous accompagne jusqu'à votre première vente. Touchez "
    "Commencer, ou répondez AIDE si vous avez besoin d'aide. Répondez STOP pour arrêter."
)

RESTAURANT_WELCOME_BODY = (
    "Bienvenue chez Stockman Pro. Nous vous accompagnons pour créer votre carte "
    "et gérer votre restaurant avec précision. Touchez Commencer pour ajouter vos "
    "plats et boissons, ou répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
)

# Catalogue des modèles à faire approuver chez Meta. Le nom peut être remplacé
# par variable d'environnement si Meta impose un autre nom lors de l'approbation.
TEMPLATES: Dict[str, Dict[str, Any]] = {
    "welcome": {
        "account_type": "shop",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_WELCOME",
        "default_name": "stockman_bienvenue_v2",
        "category": "marketing",
        "language": "fr",
        "body": WELCOME_BODY,
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_welcome", "action": "create"},
        "params": ["name"],
    },
    "verification_reminder": {
        "account_type": "shop",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION",
        "default_name": "stockman_verification_v1",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre compte Stockman Pro attend toujours sa vérification. "
            "Touchez Reprendre pour la terminer. Nous vous accompagnons pour créer vos "
            "produits et gérer votre commerce avec précision. Répondez AIDE si vous "
            "bloquez, STOP pour arrêter."
        ),
        "button_label": "Reprendre",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_verification"},
        "params": ["name"],
    },
    "add_first_products": {
        "account_type": "shop",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_PRODUCTS",
        "default_name": "stockman_produits_v2",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre boutique Stockman est encore sans produits. Ajoutez-les "
            "comme vous voulez : collez une liste en texte, importez un fichier CSV ou "
            "Excel, ou reprenez les données de votre ancien logiciel. Stockman prépare "
            "votre catalogue, vous vérifiez, puis vous vendez. Touchez Commencer, ou "
            "répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
        ),
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_products", "action": "create"},
        "params": ["name"],
    },
    "first_sale_reminder": {
        "account_type": "shop",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SALE",
        "default_name": "stockman_premiere_vente_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, vos produits sont prêts dans Stockman Pro. Touchez Caisse "
            "pour enregistrer votre première vente et voir votre résultat du jour. "
            "Nous vous accompagnons pour gérer votre commerce avec précision. "
            "Répondez AIDE si vous bloquez, STOP pour arrêter."
        ),
        "button_label": "Caisse",
        "deeplink_path": "pos",
        "deeplink_params": {"source": "whatsapp_first_sale"},
        "params": ["name"],
    },
    "first_sale_done": {
        "account_type": "shop",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SALE_DONE",
        "default_name": "stockman_premiere_vente_faite_v2",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre première vente a été enregistrée dans Stockman. "
            "Touchez Voir la vente pour consulter son détail. Répondez STOP pour arrêter."
        ),
        "button_label": "Voir la vente",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_first_sale_done"},
        "params": ["name"],
    },
    "welcome_restaurant": {
        "account_type": "restaurant",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_WELCOME_RESTAURANT",
        "default_name": "stockman_bienvenue_restaurant_v1",
        "category": "marketing",
        "language": "fr",
        "body": RESTAURANT_WELCOME_BODY,
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_welcome_restaurant", "action": "create"},
        "params": [],
    },
    "verification_reminder_restaurant": {
        "account_type": "restaurant",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION_RESTAURANT",
        "default_name": "stockman_verification_restaurant_v1",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre compte Stockman Pro attend toujours sa vérification. "
            "Touchez Reprendre pour la terminer. Nous vous accompagnons pour créer votre "
            "carte et gérer votre restaurant avec précision. Répondez AIDE si vous "
            "bloquez, STOP pour arrêter."
        ),
        "button_label": "Reprendre",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_verification_restaurant"},
        "params": ["name"],
    },
    "add_first_dishes": {
        "account_type": "restaurant",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_DISHES",
        "default_name": "stockman_carte_restaurant_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, la carte de votre restaurant Stockman Pro est encore vide. "
            "Nous vous accompagnons pour créer votre carte et gérer votre restaurant "
            "avec précision. Touchez Commencer pour ajouter vos plats et boissons les plus "
            "demandés, ou répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
        ),
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_dishes", "action": "create"},
        "params": ["name"],
    },
    "first_order_reminder": {
        "account_type": "restaurant",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_ORDER",
        "default_name": "stockman_premiere_commande_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre carte est prête dans Stockman Pro. Touchez Caisse "
            "pour prendre votre première commande et voir votre résultat du jour. "
            "Nous vous accompagnons pour gérer votre restaurant avec précision. "
            "Répondez AIDE si vous bloquez, STOP pour arrêter."
        ),
        "button_label": "Caisse",
        "deeplink_path": "pos",
        "deeplink_params": {"source": "whatsapp_first_order"},
        "params": ["name"],
    },
    "first_order_done": {
        "account_type": "restaurant",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_ORDER_DONE",
        "default_name": "stockman_premiere_commande_faite_v2",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre première commande a été enregistrée dans Stockman. "
            "Touchez Voir la commande pour consulter son détail. Répondez STOP pour arrêter."
        ),
        "button_label": "Voir la commande",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_first_order_done"},
        "params": ["name"],
    },
    "welcome_bakery": {
        "account_type": "bakery", "env": "WHATSAPP_STOCKMAN_TEMPLATE_WELCOME_BAKERY",
        "default_name": "stockman_bienvenue_boulangerie_v2", "category": "marketing", "language": "fr",
        "body": ("Bonjour {{1}}, bienvenue chez Stockman. Votre boulangerie est prête. Pour "
                 "commencer, ajoutez vos pains, viennoiseries et pâtisseries comme vous voulez : "
                 "collez une liste en texte, importez un fichier CSV ou Excel, ou reprenez les "
                 "données de votre ancien logiciel. Stockman prépare votre vitrine, vous vérifiez, "
                 "puis vous vendez. Notre équipe vous accompagne jusqu'à votre première vente. "
                 "Touchez Commencer, ou répondez AIDE si vous avez besoin d'aide. Répondez STOP pour arrêter."),
        "button_label": "Commencer", "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_welcome_bakery", "action": "create"}, "params": ["name"],
    },
    "verification_reminder_bakery": {
        "account_type": "bakery", "env": "WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION_BAKERY",
        "default_name": "stockman_verification_boulangerie_v1", "category": "utility", "language": "fr",
        "body": ("Bonjour {{1}}, votre compte Stockman Pro attend toujours sa vérification. "
                 "Touchez Reprendre pour la terminer. Nous vous accompagnons pour créer vos "
                 "pains, viennoiseries et pâtisseries et gérer votre boulangerie avec précision. "
                 "Répondez AIDE si vous bloquez, STOP pour arrêter."),
        "button_label": "Reprendre", "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_verification_bakery"}, "params": ["name"],
    },
    "add_first_bakery_products": {
        "account_type": "bakery", "env": "WHATSAPP_STOCKMAN_TEMPLATE_BAKERY_PRODUCTS",
        "default_name": "stockman_produits_boulangerie_v2", "category": "marketing", "language": "fr",
        "body": ("Bonjour {{1}}, votre boulangerie Stockman n'a pas encore de produits. "
                 "Ajoutez vos pains, viennoiseries et pâtisseries comme vous voulez : collez "
                 "une liste en texte, importez un fichier CSV ou Excel, ou reprenez les données "
                 "de votre ancien logiciel. Stockman prépare votre vitrine, vous vérifiez, puis "
                 "vous vendez. Touchez Commencer, ou répondez AIDE et on vous guide pas à pas. "
                 "Répondez STOP pour arrêter."),
        "button_label": "Commencer", "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_bakery_products", "action": "create"}, "params": ["name"],
    },
    "first_bakery_sale_reminder": {
        "account_type": "bakery", "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_BAKERY_SALE",
        "default_name": "stockman_premiere_vente_boulangerie_v1", "category": "marketing", "language": "fr",
        "body": ("Bonjour {{1}}, vos pains, viennoiseries et pâtisseries sont prêts dans "
                 "Stockman Pro. Touchez Caisse pour enregistrer votre première vente et voir "
                 "votre résultat du jour. Nous vous accompagnons pour gérer votre boulangerie "
                 "avec précision. Répondez AIDE si vous bloquez, STOP pour arrêter."),
        "button_label": "Caisse", "deeplink_path": "pos",
        "deeplink_params": {"source": "whatsapp_first_bakery_sale"}, "params": ["name"],
    },
    "first_bakery_sale_done": {
        "account_type": "bakery", "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_BAKERY_SALE_DONE",
        "default_name": "stockman_premiere_vente_boulangerie_faite_v1", "category": "utility", "language": "fr",
        "body": ("Bravo {{1}}, votre première vente est enregistrée dans Stockman Pro. Touchez "
                 "Voir mes chiffres pour suivre vos ventes, votre stock et vos dettes. "
                 "Répondez AIDE si vous avez une question, STOP pour arrêter."),
        "button_label": "Voir mes chiffres", "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_first_bakery_sale_done"}, "params": ["name"],
    },
    "welcome_supplier": {
        "account_type": "supplier",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_WELCOME_SUPPLIER",
        "default_name": "stockman_bienvenue_fournisseur_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bienvenue chez Stockman Pro. Vendez vos produits aux commerçants : "
            "publiez votre catalogue avec vos prix en FCFA, rendez-le visible et "
            "recevez leurs commandes. Touchez Publier mon catalogue pour commencer, "
            "ou répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
        ),
        "button_label": "Publier mon catalogue",
        "deeplink_path": "catalog",
        "deeplink_params": {"source": "whatsapp_welcome_supplier"},
        "params": [],
    },
    "verification_reminder_supplier": {
        "account_type": "supplier",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_VERIFICATION_SUPPLIER",
        "default_name": "stockman_verification_fournisseur_v1",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre compte fournisseur Stockman Pro attend toujours sa "
            "vérification. Touchez Reprendre pour la terminer, publier votre catalogue "
            "et vendre vos produits aux commerçants. Répondez AIDE si vous bloquez, "
            "STOP pour arrêter."
        ),
        "button_label": "Reprendre",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_verification_supplier"},
        "params": ["name"],
    },
    "publish_supplier_catalog": {
        "account_type": "supplier",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_SUPPLIER_CATALOG",
        "default_name": "stockman_catalogue_fournisseur_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre catalogue fournisseur n'est pas encore visible par "
            "les commerçants. Publiez vos produits avec prix en FCFA, stock et photo "
            "pour qu'ils puissent vous commander. Touchez Publier mon catalogue, ou "
            "répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
        ),
        "button_label": "Publier mon catalogue",
        "deeplink_path": "catalog",
        "deeplink_params": {"source": "whatsapp_supplier_catalog"},
        "params": ["name"],
    },
    "first_supplier_order_reminder": {
        "account_type": "supplier",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SUPPLIER_ORDER",
        "default_name": "stockman_premiere_commande_fournisseur_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre catalogue est visible par les commerçants. Vérifiez "
            "vos prix, votre stock, vos photos et vos zones de livraison pour recevoir "
            "votre première commande. Touchez Voir mon catalogue, ou répondez AIDE si "
            "vous bloquez. Répondez STOP pour arrêter."
        ),
        "button_label": "Voir mon catalogue",
        "deeplink_path": "catalog",
        "deeplink_params": {"source": "whatsapp_first_supplier_order"},
        "params": ["name"],
    },
    "first_supplier_order_done": {
        "account_type": "supplier",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SUPPLIER_ORDER_DONE",
        "default_name": "stockman_premiere_commande_fournisseur_faite_v2",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, une première commande de commerçant a été reçue dans Stockman. "
            "Touchez Voir la commande pour la consulter et la traiter. Répondez STOP pour arrêter."
        ),
        "button_label": "Voir la commande",
        "deeplink_path": "orders",
        "deeplink_params": {"source": "whatsapp_first_supplier_order_done"},
        "params": ["name"],
    },
    "support_reopen": {
        "account_type": "all",
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_SUPPORT",
        "default_name": "stockman_support_v1",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, l'équipe Stockman Pro vous répond au sujet de votre demande. "
            "Répondez à ce message pour continuer la conversation. Répondez STOP pour arrêter."
        ),
        "button_label": None,
        "deeplink_path": None,
        "deeplink_params": {},
        "params": ["name"],
    },
    # Suivi client Denkma (Sénégal) : modèles utilitaires, consentement du
    # client recueilli à la commande. Ils ne partent que lorsque Meta les a
    # approuvés et que WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED=1 est
    # posé côté serveur ; avant cela, les demandes consenties sont en file.
    "denkma_order_received": {
        "account_type": "customer", "env": "WHATSAPP_STOCKMAN_TEMPLATE_DENKMA_ORDER_RECEIVED",
        "default_name": "stockman_denkma_commande_recue_v1", "category": "utility", "language": "fr",
        "body": ("Bonjour {{1}}, votre commande {{2}} chez {{3}} est reçue : {{4}}. "
                 "Code de suivi Denkma : {{5}}. Suivez-la sans compte ni application : {{6}}. "
                 "Répondez STOP pour arrêter."),
        "button_label": None, "deeplink_path": None, "deeplink_params": {},
        "params": ["customer_name", "order_number", "store_name", "status_label", "tracking_code", "tracking_link"],
    },
    "denkma_delivery_update": {
        "account_type": "customer", "env": "WHATSAPP_STOCKMAN_TEMPLATE_DENKMA_DELIVERY_UPDATE",
        "default_name": "stockman_denkma_suivi_livraison_v1", "category": "utility", "language": "fr",
        "body": ("Bonjour {{1}}, votre commande {{2}} chez {{3}} : {{4}}. "
                 "Code de suivi Denkma : {{5}}. Suivez votre colis sans application : {{6}}. "
                 "Répondez STOP pour arrêter."),
        "button_label": None, "deeplink_path": None, "deeplink_params": {},
        "params": ["customer_name", "order_number", "store_name", "status_label", "tracking_code", "tracking_link"],
    },
    # Relances manuelles admin (choix selon situation, jamais automatiques).
    "relance_support": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_SUPPORT","default_name":"stockman_relance_support_v1","category":"utility","language":"fr","body":"Bonjour {{1}}, l'équipe Stockman Pro vous répond au sujet de votre demande. Touchez Ouvrir Stockman ou répondez à ce message pour continuer. Répondez STOP pour arrêter.","button_label":"Ouvrir Stockman","deeplink_path":"dashboard","deeplink_params":{"source":"whatsapp_relance_support"},"params":["name"]},
    "relance_verification": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_VERIFICATION","default_name":"stockman_relance_verification_v1","category":"utility","language":"fr","body":"Bonjour {{1}}, votre compte Stockman Pro attend toujours sa vérification. Touchez Reprendre pour la terminer, nous vous guidons pas à pas. Répondez STOP pour arrêter.","button_label":"Reprendre","deeplink_path":"dashboard","deeplink_params":{"source":"whatsapp_relance_verification"},"params":["name"]},
    "relance_produits": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_PRODUITS","default_name":"stockman_relance_produits_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, votre boutique Stockman Pro est encore sans produits. Touchez Ajouter mes produits, nous vous accompagnons pour créer vos meilleures ventes. Répondez STOP pour arrêter.","button_label":"Ajouter mes produits","deeplink_path":"products","deeplink_params":{"source":"whatsapp_relance_produits","action":"create"},"params":["name"]},
    "relance_premiere_vente": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_PREMIERE_VENTE","default_name":"stockman_relance_premiere_vente_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, vos produits sont prêts dans Stockman Pro. Touchez Caisse pour enregistrer votre première vente et voir votre résultat du jour. Répondez STOP pour arrêter.","button_label":"Caisse","deeplink_path":"pos","deeplink_params":{"source":"whatsapp_relance_premiere_vente"},"params":["name"]},
    "relance_boutique_en_ligne": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_BOUTIQUE","default_name":"stockman_relance_boutique_en_ligne_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, activez votre boutique en ligne gratuite pour recevoir des commandes de vos clients. Touchez Activer ma boutique, nous vous guidons pas à pas. Répondez STOP pour arrêter.","button_label":"Activer ma boutique","deeplink_path":"ecommerce","deeplink_params":{"source":"whatsapp_relance_boutique","section":"online_shop"},"params":["name"]},
    "relance_livraison": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_LIVRAISON","default_name":"stockman_relance_livraison_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, configurez la livraison des commandes de votre boutique en ligne. Touchez Configurer la livraison, nous vous accompagnons pas à pas. Répondez STOP pour arrêter.","button_label":"Configurer la livraison","deeplink_path":"ecommerce","deeplink_params":{"source":"whatsapp_relance_livraison","section":"delivery"},"params":["name"]},
    "relance_paiement_en_ligne": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_PAIEMENT","default_name":"stockman_relance_paiement_en_ligne_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, activez le paiement en ligne pour vos clients. Touchez Activer le paiement, nous vous guidons dans la configuration. Répondez STOP pour arrêter.","button_label":"Activer le paiement","deeplink_path":"ecommerce","deeplink_params":{"source":"whatsapp_relance_paiement","section":"payment"},"params":["name"]},
    "relance_inactivite": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_INACTIVITE","default_name":"stockman_relance_inactivite_v1","category":"marketing","language":"fr","body":"Bonjour {{1}}, nous pouvons vous aider à reprendre la gestion de votre commerce sur Stockman Pro. Touchez Reprendre ou répondez AIDE. Répondez STOP pour arrêter.","button_label":"Reprendre","deeplink_path":"dashboard","deeplink_params":{"source":"whatsapp_relance_inactivite"},"params":["name"]},
    "relance_avis": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_AVIS","default_name":"stockman_relance_avis_v1","category":"marketing","language":"fr","body":"Bravo {{1}} pour votre première vente sur Stockman Pro. Touchez Voir mes chiffres, puis dites-nous ce qui vous a aidé ou bloqué. Répondez STOP pour arrêter.","button_label":"Voir mes chiffres","deeplink_path":"dashboard","deeplink_params":{"source":"whatsapp_relance_avis"},"params":["name"]},
    "relance_aide": {"account_type":"all","env":"WHATSAPP_STOCKMAN_TEMPLATE_RELANCE_AIDE","default_name":"stockman_relance_aide_v1","category":"utility","language":"fr","body":"Bonjour {{1}}, l'équipe Stockman Pro peut vous aider personnellement. Touchez Ouvrir Stockman ou répondez à ce message. Répondez STOP pour arrêter.","button_label":"Ouvrir Stockman","deeplink_path":"dashboard","deeplink_params":{"source":"whatsapp_relance_aide"},"params":["name"]},
}

MARKETING_SCENARIOS = {
    "welcome", "add_first_products", "first_sale_reminder",
    "welcome_restaurant", "add_first_dishes", "first_order_reminder",
    "welcome_bakery", "add_first_bakery_products", "first_bakery_sale_reminder",
    "welcome_supplier", "publish_supplier_catalog", "first_supplier_order_reminder",
    "relance_produits", "relance_premiere_vente", "relance_boutique_en_ligne",
    "relance_livraison", "relance_paiement_en_ligne", "relance_inactivite", "relance_avis",
}

# Variantes anglaises : même nom de modèle Meta, langue en. Le français reste
# le repli pour toute autre langue ; le pays ne crée pas de modèle séparé,
# sauf le fournisseur, limité au Sénégal et libellé en FCFA ci-dessus.
TEMPLATE_VARIANTS_EN: Dict[str, Dict[str, str]] = {
    "welcome": {"body": "Hello {{1}}, welcome to Stockman. Your shop is ready. To get started, add your products however you like: paste a text list, import a CSV or Excel file, or bring over the data from your old software. Stockman prepares your catalogue, you check it, then you sell. Our team supports you until your first sale. Tap Start, or reply HELP if you need help. Reply STOP to stop.", "button_label": "Start"},
    "verification_reminder": {"body": "Hello {{1}}, your Stockman Pro account still needs verification. Tap Resume to finish it. We help you create your products and manage your shop with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Resume"},
    "add_first_products": {"body": "Hello {{1}}, your Stockman shop still has no products. Add them however you like: paste a text list, import a CSV or Excel file, or bring over the data from your old software. Stockman prepares your catalogue, you check it, then you sell. Tap Start, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Start"},
    "first_sale_reminder": {"body": "Hello {{1}}, your products are ready in Stockman Pro. Tap Till to record your first sale and see today's result. We help you manage your shop with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Till"},
    "first_sale_done": {"body": "Hello {{1}}, your first sale has been recorded in Stockman. Tap View sale to see its details. Reply STOP to stop.", "button_label": "View sale"},
    "welcome_restaurant": {"body": "Welcome to Stockman Pro. We help you create your menu and manage your restaurant with precision. Tap Start to add your dishes and drinks, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Start"},
    "verification_reminder_restaurant": {"body": "Hello {{1}}, your Stockman Pro account still needs verification. Tap Resume to finish it. We help you create your menu and manage your restaurant with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Resume"},
    "add_first_dishes": {"body": "Hello {{1}}, your Stockman Pro restaurant menu is still empty. We help you create your menu and manage your restaurant with precision. Tap Start to add your most requested dishes and drinks, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Start"},
    "first_order_reminder": {"body": "Hello {{1}}, your menu is ready in Stockman Pro. Tap Till to take your first order and see today's result. We help you manage your restaurant with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Till"},
    "first_order_done": {"body": "Hello {{1}}, your first order has been recorded in Stockman. Tap View order to see its details. Reply STOP to stop.", "button_label": "View order"},
    "welcome_bakery": {"body": "Hello {{1}}, welcome to Stockman. Your bakery is ready. To get started, add your breads, pastries and cakes however you like: paste a text list, import a CSV or Excel file, or bring over the data from your old software. Stockman prepares your showcase, you check it, then you sell. Our team supports you until your first sale. Tap Start, or reply HELP if you need help. Reply STOP to stop.", "button_label": "Start"},
    "verification_reminder_bakery": {"body": "Hello {{1}}, your Stockman Pro account still needs verification. Tap Resume to finish it. We help you create your breads, pastries and cakes and manage your bakery with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Resume"},
    "add_first_bakery_products": {"body": "Hello {{1}}, your Stockman bakery still has no products. Add your breads, pastries and cakes however you like: paste a text list, import a CSV or Excel file, or bring over the data from your old software. Stockman prepares your showcase, you check it, then you sell. Tap Start, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Start"},
    "first_bakery_sale_reminder": {"body": "Hello {{1}}, your breads, pastries and cakes are ready in Stockman Pro. Tap Till to record your first sale and see today's result. We help you manage your bakery with precision. Reply HELP if you are stuck, STOP to stop.", "button_label": "Till"},
    "first_bakery_sale_done": {"body": "Well done {{1}}, your first sale is recorded in Stockman Pro. Tap See my figures to follow your sales, stock and debts. Reply HELP if you have a question, STOP to stop.", "button_label": "See my figures"},
    "welcome_supplier": {"body": "Welcome to Stockman Pro. Sell your products to merchants: publish your catalogue with prices in FCFA, make it visible and receive their orders. Tap Publish my catalogue to start, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Publish my catalogue"},
    "verification_reminder_supplier": {"body": "Hello {{1}}, your Stockman Pro supplier account still needs verification. Tap Resume to finish it, publish your catalogue and sell your products to merchants. Reply HELP if you are stuck, STOP to stop.", "button_label": "Resume"},
    "publish_supplier_catalog": {"body": "Hello {{1}}, your supplier catalogue is not visible to merchants yet. Publish your products with FCFA prices, stock and photos so they can order from you. Tap Publish my catalogue, or reply HELP and we will guide you step by step. Reply STOP to stop.", "button_label": "Publish my catalogue"},
    "first_supplier_order_reminder": {"body": "Hello {{1}}, your catalogue is visible to merchants. Check your prices, stock, photos and delivery areas to receive your first order. Tap See my catalogue, or reply HELP if you are stuck. Reply STOP to stop.", "button_label": "See my catalogue"},
    "first_supplier_order_done": {"body": "Hello {{1}}, a first merchant order has been received in Stockman. Tap View order to review and process it. Reply STOP to stop.", "button_label": "View order"},
    "support_reopen": {"body": "Hello {{1}}, the Stockman Pro team is replying about your request. Reply to this message to continue the conversation. Reply STOP to stop.", "button_label": ""},
    "denkma_order_received": {"body": "Hello {{1}}, your order {{2}} from {{3}} has been received: {{4}}. Denkma tracking code: {{5}}. Track it without an account or app: {{6}}. Reply STOP to stop.", "button_label": ""},
    "denkma_delivery_update": {"body": "Hello {{1}}, your order {{2}} from {{3}}: {{4}}. Denkma tracking code: {{5}}. Track your parcel without an app: {{6}}. Reply STOP to stop.", "button_label": ""},
    "relance_support": {"body": "Hello {{1}}, the Stockman Pro team is replying about your request. Tap Open Stockman or reply to this message to continue. Reply STOP to stop.", "button_label": "Open Stockman"},
    "relance_verification": {"body": "Hello {{1}}, your Stockman Pro account still needs verification. Tap Resume to finish it, we will guide you step by step. Reply STOP to stop.", "button_label": "Resume"},
    "relance_produits": {"body": "Hello {{1}}, your Stockman Pro shop still has no products. Tap Add my products, we help you create your best sellers. Reply STOP to stop.", "button_label": "Add my products"},
    "relance_premiere_vente": {"body": "Hello {{1}}, your products are ready in Stockman Pro. Tap Till to record your first sale and see today's result. Reply STOP to stop.", "button_label": "Till"},
    "relance_boutique_en_ligne": {"body": "Hello {{1}}, activate your free online shop to receive orders from your customers. Tap Activate my shop, we will guide you step by step. Reply STOP to stop.", "button_label": "Activate my shop"},
    "relance_livraison": {"body": "Hello {{1}}, set up delivery for your online shop orders. Tap Set up delivery, we will guide you step by step. Reply STOP to stop.", "button_label": "Set up delivery"},
    "relance_paiement_en_ligne": {"body": "Hello {{1}}, activate online payment for your customers. Tap Activate payment, we will guide you through the setup. Reply STOP to stop.", "button_label": "Activate payment"},
    "relance_inactivite": {"body": "Hello {{1}}, we can help you resume managing your business on Stockman Pro. Tap Resume or reply HELP. Reply STOP to stop.", "button_label": "Resume"},
    "relance_avis": {"body": "Well done {{1}} on your first sale on Stockman Pro. Tap See my figures, then tell us what helped or blocked you. Reply STOP to stop.", "button_label": "See my figures"},
    "relance_aide": {"body": "Hello {{1}}, the Stockman Pro team can help you personally. Tap Open Stockman or reply to this message. Reply STOP to stop.", "button_label": "Open Stockman"},
}


def template_language(user_doc: Optional[Dict[str, Any]] = None) -> str:
    raw = str((user_doc or {}).get("language") or (user_doc or {}).get("locale") or "fr").lower()
    return "en" if raw.startswith("en") else "fr"


def template_spec(scenario: str, user_doc: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    spec = dict(TEMPLATES[scenario])
    language = template_language(user_doc)
    spec["language"] = language
    if language == "en" and scenario in TEMPLATE_VARIANTS_EN:
        variant = TEMPLATE_VARIANTS_EN[scenario]
        spec["body"] = variant["body"]
        spec["button_label"] = variant["button_label"] or None
    return spec

# Médias WhatsApp, alignés sur Denkma : téléchargement immédiat chez Meta,
# stockage privé GridFS, lecture seulement depuis l'admin authentifié.
MAX_MEDIA_BYTES = 16 * 1024 * 1024
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MEDIA_MIME_TYPES: Dict[str, Dict[str, int]] = {
    "audio": {
        "audio/aac": MAX_MEDIA_BYTES,
        "audio/amr": MAX_MEDIA_BYTES,
        "audio/mp4": MAX_MEDIA_BYTES,
        "audio/mpeg": MAX_MEDIA_BYTES,
        "audio/ogg": MAX_MEDIA_BYTES,
    },
    "image": {
        "image/jpeg": MAX_IMAGE_BYTES,
        "image/png": MAX_IMAGE_BYTES,
        "image/webp": MAX_IMAGE_BYTES,
    },
    "document": {
        "application/pdf": MAX_MEDIA_BYTES,
        "text/plain": MAX_MEDIA_BYTES,
        "text/csv": MAX_MEDIA_BYTES,
        "application/msword": MAX_MEDIA_BYTES,
        "application/vnd.ms-excel": MAX_MEDIA_BYTES,
        "application/vnd.ms-powerpoint": MAX_MEDIA_BYTES,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": MAX_MEDIA_BYTES,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": MAX_MEDIA_BYTES,
        "application/vnd.openxmlformats-officedocument.presentationml.presentation": MAX_MEDIA_BYTES,
    },
    "video": {
        "video/mp4": MAX_MEDIA_BYTES,
        "video/3gpp": MAX_MEDIA_BYTES,
    },
    "sticker": {"image/webp": 500 * 1024},
}
TRANSCODABLE_AUDIO_MIME_TYPES = {"audio/webm", "video/webm", "audio/wav", "audio/x-wav", "audio/x-m4a"}
MEDIA_EXTENSIONS = {
    "audio/aac": ".aac", "audio/amr": ".amr", "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3", "audio/ogg": ".ogg", "audio/webm": ".webm",
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
    "application/pdf": ".pdf", "text/plain": ".txt", "text/csv": ".csv",
    "application/msword": ".doc", "application/vnd.ms-excel": ".xls",
    "application/vnd.ms-powerpoint": ".ppt",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "video/mp4": ".mp4", "video/3gpp": ".3gp",
}


def clean_mime_type(value: Optional[str]) -> str:
    return str(value or "").split(";", 1)[0].strip().lower()


def classify_media(mime_type: Optional[str], filename: Optional[str] = None) -> Tuple[str, str, int]:
    """Type WhatsApp, type MIME propre et taille maximale, ou refus explicite."""
    mime = clean_mime_type(mime_type)
    if (not mime or mime == "application/octet-stream") and filename:
        mime = clean_mime_type(mimetypes.guess_type(filename)[0])
    if mime in TRANSCODABLE_AUDIO_MIME_TYPES:
        return "audio", mime, MAX_MEDIA_BYTES
    for kind, allowed in MEDIA_MIME_TYPES.items():
        if mime in allowed and kind != "sticker":
            return kind, mime, allowed[mime]
    raise ValueError(
        "Format non pris en charge par WhatsApp : vocal, image JPEG/PNG/WebP, "
        "PDF, texte, CSV ou document Office uniquement."
    )


def safe_media_filename(filename: Optional[str], mime_type: str, fallback: str = "fichier") -> str:
    raw = str(filename or fallback).replace("\\", "/").rsplit("/", 1)[-1]
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", raw).strip(".-_") or fallback
    extension = MEDIA_EXTENSIONS.get(clean_mime_type(mime_type)) or mimetypes.guess_extension(clean_mime_type(mime_type)) or ""
    if extension and not stem.lower().endswith(extension):
        stem = f"{stem.rsplit('.', 1)[0] if '.' in stem else stem}{extension}"
    return stem[:120]
DEFAULT_DAILY_CAP = 500
DEFAULT_PER_USER_DAILY_CAP = 3
DEFAULT_MARKETING_CAP_PER_USER = 3
SETTINGS_ID = "stockman_whatsapp"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_dt(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


# Indicatifs des pays d'inscription Stockman. Le pays du compte sert
# uniquement à compléter un numéro local saisi sans indicatif ; un numéro
# déjà international (+ ou 00) n'est jamais réécrit avec un autre pays.
COUNTRY_CALLING_CODES = {
    "SN": "221", "CI": "225", "ML": "223", "BF": "226", "TG": "228",
    "BJ": "229", "NE": "227", "GN": "224", "GW": "245", "CM": "237",
    "GA": "241", "CG": "242", "CD": "243", "MR": "222", "GM": "220",
    "FR": "33", "BE": "32", "CH": "41", "LU": "352", "MC": "377",
    "ES": "34", "PT": "351", "IT": "39", "DE": "49", "NL": "31",
    "GB": "44", "IE": "353", "CA": "1", "US": "1", "MA": "212",
    "DZ": "213", "TN": "216", "EG": "20", "NG": "234", "GH": "233",
    "KE": "254", "ZA": "27", "AE": "971", "SA": "966", "TR": "90",
}


def normalize_phone(
    value: Optional[str], country_code: Optional[str] = None
) -> Optional[str]:
    """Numéro international en chiffres, format attendu par Meta, sans plus.

    Exemples : Sénégal 77 123 45 67 -> 221771234567 ; France
    06 12 34 56 78 -> 33612345678. Pour les autres pays d'inscription,
    l'indicatif du pays du compte est ajouté et le zéro national retiré.
    """
    if not value:
        return None
    raw = str(value).strip()
    cleaned = re.sub(r"[^\d+]", "", raw)
    international = cleaned.startswith("+") or cleaned.startswith("00")
    if cleaned.startswith("00"):
        cleaned = cleaned[2:]
    digits = re.sub(r"\D", "", cleaned)
    # Saisie locale française concaténée à l'indicatif : +33 06... devient
    # +336... (Meta attend le numéro sans zéro national).
    if len(digits) == 12 and digits.startswith("330") and digits[3] in "123456789":
        digits = "33" + digits[3:]
    calling = COUNTRY_CALLING_CODES.get((country_code or "").strip().upper())
    # Indicatif pays saisi en double (ex. +2202209424600, +221221771234567) :
    # retire le préfixe dupliqué dès que la partie restante fait au moins 7 chiffres.
    if calling and digits.startswith(calling + calling) and len(digits) - len(calling) >= len(calling) + 7:
        digits = digits[len(calling):]
    elif not calling:
        for known_code in set(COUNTRY_CALLING_CODES.values()):
            if len(known_code) >= 2 and digits.startswith(known_code + known_code) and len(digits) - len(known_code) >= len(known_code) + 7:
                digits = digits[len(known_code):]
                break
    if calling and digits and not digits.startswith(calling):
        country = (country_code or "").strip().upper()
        # Anciens consentements parfois stockés « +77... » ou « +06... » :
        # le plus ne doit pas empêcher de compléter un numéro manifestement
        # local du pays du compte. Un vrai numéro étranger n'est pas touché.
        manifestly_local = (
            digits.startswith("0")
            or (country == "SN" and len(digits) == 9 and digits[0] in "357")
            or (country == "FR" and len(digits) == 9 and digits[0] in "123456789")
        )
        if not international or manifestly_local:
            digits = calling + digits.lstrip("0")
    if len(digits) < 8 or len(digits) > 15:
        return None
    return digits


def phone_e164(
    value: Optional[str], country_code: Optional[str] = None
) -> Optional[str]:
    digits = normalize_phone(value, country_code)
    return f"+{digits}" if digits else None


def _fold(value: str) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9 ]", " ", text.lower()).strip()


def is_stop_message(value: str) -> bool:
    return _fold(value) in {"stop", "arret", "desinscription", "ne plus recevoir"}


def is_help_message(value: str) -> bool:
    folded = _fold(value)
    return folded in {"aide", "help", "assistance", "accompagnement"} or folded.startswith("aide ")


def is_otp_code_request(value: str) -> bool:
    if is_stop_message(value):
        return False
    folded = _fold(value)
    if not folded:
        return False
    exact_matches = {
        "code",
        "otp",
        "mon code",
        "le code",
        "code otp",
        "my code",
        "verification code",
        "code de verification",
        "code verification",
        "envoie mon code",
        "envoyer mon code",
        "envoie le code",
        "envoyer le code",
        "renvoie mon code",
        "renvoyer mon code",
        "renvoie le code",
        "renvoyer le code",
        "send my code",
        "send code",
        "resend code",
    }
    if folded in exact_matches:
        return True
    phrases = (
        "envoie mon code",
        "envoyer mon code",
        "envoie le code",
        "envoyer le code",
        "renvoie mon code",
        "renvoyer mon code",
        "renvoie le code",
        "renvoyer le code",
        "code de verification",
        "code verification",
        "code otp",
        "code sms",
        "pas recu le code",
        "pas recu mon code",
        "recu aucun code",
        "send my code",
        "verification code",
        "resend my code",
        "resend the code",
        "didn t receive code",
        "did not receive code",
    )
    return any(phrase in folded for phrase in phrases)


def template_name(scenario: str) -> str:
    spec = TEMPLATES[scenario]
    return (os.environ.get(spec["env"]) or spec["default_name"]).strip()


REOPEN_SITUATIONS: Dict[str, List[Tuple[str, str]]] = {
    "shop": [
        ("support_reopen", "Répondre à sa demande"),
        ("welcome", "Bienvenue et accompagnement"),
        ("verification_reminder", "Compte à vérifier"),
        ("add_first_products", "Aucun produit ajouté"),
        ("first_sale_reminder", "Produits prêts, première vente à faire"),
        ("first_sale_done", "Féliciter pour la première vente"),
    ],
    "restaurant": [
        ("support_reopen", "Répondre à sa demande"),
        ("welcome_restaurant", "Bienvenue et accompagnement"),
        ("verification_reminder_restaurant", "Compte à vérifier"),
        ("add_first_dishes", "Carte encore vide"),
        ("first_order_reminder", "Carte prête, première commande à prendre"),
        ("first_order_done", "Féliciter pour la première commande"),
    ],
    "bakery": [
        ("support_reopen", "Répondre à sa demande"),
        ("welcome_bakery", "Bienvenue et accompagnement"),
        ("verification_reminder_bakery", "Compte à vérifier"),
        ("add_first_bakery_products", "Aucun produit ajouté"),
        ("first_bakery_sale_reminder", "Produits prêts, première vente à faire"),
        ("first_bakery_sale_done", "Féliciter pour la première vente"),
    ],
    "supplier": [
        ("support_reopen", "Répondre à sa demande"),
        ("welcome_supplier", "Bienvenue et accompagnement"),
        ("verification_reminder_supplier", "Compte à vérifier"),
        ("publish_supplier_catalog", "Catalogue à publier"),
        ("first_supplier_order_reminder", "Catalogue visible, première commande attendue"),
        ("first_supplier_order_done", "Féliciter pour la première commande"),
    ],
}

# Seul modèle refusé par Meta au 21/12/2026 : vérification boulangerie en anglais.
REJECTED_TEMPLATE_VARIANTS = {("verification_reminder_bakery", "en")}


def reopen_profile(user_doc: Optional[Dict[str, Any]] = None) -> str:
    user_doc = user_doc or {}
    if str(user_doc.get("role") or "").strip().lower() == "supplier":
        return "supplier"
    raw = str(user_doc.get("business_type") or user_doc.get("account_type") or "").strip().lower()
    if raw in {"restaurant", "restauration", "fast_food", "fast-food", "cafe", "café", "bar", "traiteur"}:
        return "restaurant"
    if raw in {"bakery", "boulangerie", "patisserie", "pâtisserie", "boulangerie_patisserie"}:
        return "bakery"
    return "shop"


MANUAL_RELANCE_SITUATIONS: List[Tuple[str, str]] = [
    ("relance_support", "Relance manuelle · Reprise support"),
    ("relance_verification", "Relance manuelle · Vérification bloquée"),
    ("relance_produits", "Relance manuelle · Aucun produit"),
    ("relance_premiere_vente", "Relance manuelle · Première vente à faire"),
    ("relance_boutique_en_ligne", "Relance manuelle · Boutique en ligne à activer"),
    ("relance_livraison", "Relance manuelle · Livraison à configurer"),
    ("relance_paiement_en_ligne", "Relance manuelle · Paiement en ligne à activer"),
    ("relance_inactivite", "Relance manuelle · Retour après inactivité"),
    ("relance_avis", "Relance manuelle · Avis après première vente"),
    ("relance_aide", "Relance manuelle · Aide personnalisée"),
]


def reopen_templates(user_doc: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Relances manuelles et modèles du compte, choix admin selon situation."""
    user_doc = user_doc or {}
    language = template_language(user_doc)
    name = str(user_doc.get("name") or "cher commerçant").strip()
    items = []
    for scenario, label in MANUAL_RELANCE_SITUATIONS + REOPEN_SITUATIONS[reopen_profile(user_doc)]:
        if (scenario, language) in REJECTED_TEMPLATE_VARIANTS:
            continue
        spec = template_spec(scenario, user_doc)
        items.append({
            "scenario": scenario,
            "label": label,
            "name": template_name(scenario),
            "language": language,
            "category": spec["category"],
            "body": spec["body"].replace("{{1}}", name),
            "button_label": spec["button_label"],
            "deeplink_path": spec.get("deeplink_path"),
            "manual": scenario.startswith("relance_"),
        })
    return items


def template_catalog() -> List[Dict[str, Any]]:
    catalog = []
    for scenario in TEMPLATES:
        for language in ("fr", "en"):
            spec = template_spec(scenario, {"language": language})
            catalog.append({
                "scenario": scenario,
                "account_type": spec.get("account_type", "shop"),
                "name": template_name(scenario),
                "category": spec["category"],
                "language": language,
                "body": spec["body"],
                "button_label": spec["button_label"],
                "button_url_base": (
                    "https://app.stockman.pro/api/open-app?t={{1}}"
                    if spec["button_label"]
                    else None
                ),
                "env_var": spec["env"],
            })
    return catalog


def verify_webhook_signature(raw_body: bytes, signature_header: Optional[str], app_secret: Optional[str]) -> bool:
    if not app_secret or not signature_header:
        return False
    expected = "sha256=" + hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


class WhatsAppWindowClosed(Exception):
    """Réponse libre impossible hors fenêtre de 24 heures."""


class MetaWhatsAppError(RuntimeError):
    """Erreur Meta structurée, sans jeton ni numéro complet dans le journal."""

    def __init__(self, status_code, error):
        self.status_code = status_code
        self.code = error.get("code")
        self.subcode = error.get("error_subcode")
        self.details = str(error.get("error_data", {}).get("details") or "")[:500] if isinstance(error.get("error_data"), dict) else ""
        self.trace_id = error.get("fbtrace_id")
        message = str(error.get("message") or "erreur Meta")[:300]
        super().__init__(
            f"Meta WhatsApp {status_code}: code={self.code} subcode={self.subcode} "
            f"{message} details={self.details} fbtrace_id={self.trace_id}".strip()
        )


class WhatsAppStockmanService:
    def __init__(
        self,
        db,
        *,
        deeplink_builder: Optional[Callable[..., str]] = None,
        signed_link_builder: Optional[Callable[..., str]] = None,
        http_client_factory: Optional[Callable[..., Any]] = None,
        media_bucket_factory: Optional[Callable[[], Any]] = None,
        admin_alert: Optional[Callable[..., Any]] = None,
        otp_code_issuer: Optional[Callable[[Dict[str, Any]], Any]] = None,
    ):
        self.db = db
        self.deeplink_builder = deeplink_builder
        self.signed_link_builder = signed_link_builder
        self.http_client_factory = http_client_factory
        self.media_bucket_factory = media_bucket_factory
        self.admin_alert = admin_alert
        self.otp_code_issuer = otp_code_issuer

    # --- configuration -------------------------------------------------
    def config(self) -> Dict[str, Any]:
        return {
            "phone_number_id": (os.environ.get("WHATSAPP_STOCKMAN_PHONE_NUMBER_ID") or "").strip(),
            "access_token": (os.environ.get("WHATSAPP_STOCKMAN_ACCESS_TOKEN") or "").strip(),
            "app_secret": (os.environ.get("WHATSAPP_STOCKMAN_APP_SECRET") or "").strip(),
            "verify_token": (os.environ.get("WHATSAPP_STOCKMAN_VERIFY_TOKEN") or "").strip(),
            "graph_version": (os.environ.get("WHATSAPP_STOCKMAN_GRAPH_VERSION") or "v25.0").strip(),
            "display_number": (os.environ.get("WHATSAPP_STOCKMAN_DISPLAY_NUMBER") or "").strip(),
            "business_account_id": (
                os.environ.get("WHATSAPP_STOCKMAN_BUSINESS_ACCOUNT_ID")
                or os.environ.get("WHATSAPP_STOCKMAN_WABA_ID")
                or ""
            ).strip(),
        }

    def is_configured(self) -> bool:
        config = self.config()
        return bool(config["phone_number_id"] and config["access_token"])

    async def get_settings(self) -> Dict[str, Any]:
        doc = await self.db.whatsapp_settings.find_one({"_id": SETTINGS_ID}, {"_id": 0}) or {}
        # Ouvert par défaut dès que le numéro est configuré (is_configured
        # reste vérifié avant chaque envoi). Migration : une ancienne valeur
        # fermée jamais manipulée par un admin (aucun updated_by, aucun
        # enabled_set_by_admin) ne vaut pas coupure volontaire ; seule une
        # coupure explicite dans l'admin ferme l'interrupteur.
        admin_set = bool(doc.get("enabled_set_by_admin") or doc.get("updated_by"))
        enabled = bool(doc.get("enabled", True)) if admin_set else True
        return {
            "enabled": enabled,
            "daily_cap": int(doc.get("daily_cap") or DEFAULT_DAILY_CAP),
            "per_user_daily_cap": int(doc.get("per_user_daily_cap") or DEFAULT_PER_USER_DAILY_CAP),
            "marketing_cap_per_user": int(
                doc.get("marketing_cap_per_user") or DEFAULT_MARKETING_CAP_PER_USER
            ),
            "updated_at": doc.get("updated_at"),
            "updated_by": doc.get("updated_by"),
        }

    async def update_settings(self, updates: Dict[str, Any], admin: Dict[str, Any]) -> Dict[str, Any]:
        current = await self.get_settings()
        clean: Dict[str, Any] = {}
        if "enabled" in updates:
            clean["enabled"] = bool(updates["enabled"])
            clean["enabled_set_by_admin"] = True
        for key, maximum in (
            ("daily_cap", 100000),
            ("per_user_daily_cap", 20),
            ("marketing_cap_per_user", 10),
        ):
            if key in updates and updates[key] is not None:
                clean[key] = max(0, min(int(updates[key]), maximum))
        clean["updated_at"] = _now()
        clean["updated_by"] = admin.get("email") or admin.get("name") or admin.get("user_id")
        await self.db.whatsapp_settings.update_one(
            {"_id": SETTINGS_ID}, {"$set": clean}, upsert=True
        )
        return {**current, **clean}

    async def status(self) -> Dict[str, Any]:
        settings = await self.get_settings()
        config = self.config()
        today = _now().replace(hour=0, minute=0, second=0, microsecond=0)
        raw_deliveries = await self.db.whatsapp_deliveries.find({}, {"_id": 0}).to_list(200)
        raw_deliveries.sort(
            key=lambda item: _parse_dt(item.get("updated_at") or item.get("created_at"))
            or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        recent_deliveries = [
            {
                "delivery_id": item.get("delivery_id"),
                "scenario": item.get("scenario"),
                "milestone": item.get("milestone"),
                "template_name": item.get("template_name"),
                "language": item.get("language"),
                "phone": item.get("phone"),
                "status": item.get("status"),
                "meta_error_code": item.get("meta_error_code"),
                "meta_error_subcode": item.get("meta_error_subcode"),
                "error": item.get("error"),
                "created_at": item.get("created_at"),
                "updated_at": item.get("updated_at"),
                "sent_at": item.get("sent_at"),
            }
            for item in raw_deliveries[:20]
        ]
        return {
            **settings,
            "configured": self.is_configured(),
            "phone_number_id_configured": bool(config["phone_number_id"]),
            "access_token_configured": bool(config["access_token"]),
            "app_secret_configured": bool(config["app_secret"]),
            "verify_token_configured": bool(config["verify_token"]),
            "business_account_id_configured": bool(config["business_account_id"]),
            "display_number": config["display_number"] or None,
            "webhook_path": "/api/webhooks/whatsapp-stockman",
            "templates": template_catalog(),
            "consent_text": CONSENT_TEXT,
            "consent_text_version": CONSENT_TEXT_VERSION,
            "recent_deliveries": recent_deliveries,
            "counts": {
                "conversations": await self.db.whatsapp_conversations.count_documents({}),
                "unread": await self.db.whatsapp_conversations.count_documents(
                    {"unread_count": {"$gt": 0}}
                ),
                "sent_today": await self.db.whatsapp_deliveries.count_documents(
                    {"status": "sent", "sent_at": {"$gte": today}}
                ),
                "failed_today": await self.db.whatsapp_deliveries.count_documents(
                    {"status": "failed", "updated_at": {"$gte": today}}
                ),
                "consents": await self.db.users.count_documents(
                    {"whatsapp_consent.accepted": True, "whatsapp_consent.opted_out_at": None}
                ),
            },
        }

    # --- consentement --------------------------------------------------
    async def record_consent(
        self,
        user_doc: Dict[str, Any],
        *,
        accepted: bool,
        source: str,
        phone: Optional[str] = None,
    ) -> Dict[str, Any]:
        now = _now()
        digits = normalize_phone(phone or user_doc.get("phone"), user_doc.get("country_code"))
        consent = {
            "accepted": bool(accepted),
            "phone": f"+{digits}" if digits else None,
            "source": source,
            "text": CONSENT_TEXT,
            "text_version": CONSENT_TEXT_VERSION,
            "accepted_at": now if accepted else None,
            "opted_out_at": None if accepted else now,
            "updated_at": now,
        }
        await self.db.users.update_one(
            {"user_id": user_doc["user_id"]}, {"$set": {"whatsapp_consent": consent}}
        )
        await self.db.whatsapp_consent_events.insert_one(
            {
                "event_id": f"wac_{uuid.uuid4().hex[:12]}",
                "user_id": user_doc["user_id"],
                "phone": consent["phone"],
                "accepted": bool(accepted),
                "source": source,
                "text_version": CONSENT_TEXT_VERSION,
                "created_at": now,
            }
        )
        return consent

    async def opt_out_phone(self, digits: str, source: str = "whatsapp_stop") -> None:
        now = _now()
        # STOP vaut aussi pour le suivi client Denkma : aucun envoi automatique
        # ultérieur vers ce numéro, même avec un ancien consentement de commande.
        try:
            await self.db.whatsapp_customer_optouts.insert_one({
                "_id": digits, "phone": f"+{digits}", "source": source,
                "opted_out_at": now, "updated_at": now,
            })
        except Exception:
            await self.db.whatsapp_customer_optouts.update_one(
                {"_id": digits},
                {"$set": {"phone": f"+{digits}", "source": source,
                          "opted_out_at": now, "updated_at": now}},
            )
        users = await self.db.users.find(
            {"whatsapp_consent.phone": f"+{digits}"}, {"_id": 0, "user_id": 1}
        ).to_list(20)
        for user in users:
            await self.db.users.update_one(
                {"user_id": user["user_id"]},
                {
                    "$set": {
                        "whatsapp_consent.accepted": False,
                        "whatsapp_consent.opted_out_at": now,
                        "whatsapp_consent.updated_at": now,
                    }
                },
            )
            await self.db.whatsapp_consent_events.insert_one(
                {
                    "event_id": f"wac_{uuid.uuid4().hex[:12]}",
                    "user_id": user["user_id"],
                    "phone": f"+{digits}",
                    "accepted": False,
                    "source": source,
                    "text_version": CONSENT_TEXT_VERSION,
                    "created_at": now,
                }
            )

    def consent_allows(self, user_doc: Dict[str, Any]) -> Optional[str]:
        consent = user_doc.get("whatsapp_consent") or {}
        if not consent.get("accepted") or consent.get("opted_out_at"):
            return None
        return normalize_phone(
            consent.get("phone") or user_doc.get("phone"), user_doc.get("country_code")
        )

    # --- envoi ---------------------------------------------------------
    def _action_url(
        self,
        scenario: str,
        user_doc: Optional[Dict[str, Any]] = None,
        milestone: str = "",
    ) -> Optional[str]:
        spec = template_spec(scenario, user_doc)
        if not spec["button_label"] or not spec["deeplink_path"]:
            return None
        if self.deeplink_builder and self.signed_link_builder:
            deeplink = self.deeplink_builder(spec["deeplink_path"], spec["deeplink_params"])
            tracking = {
                "user_id": (user_doc or {}).get("user_id"),
                "channel": "whatsapp",
                "scenario": scenario,
                "milestone": milestone,
            }
            try:
                return self.signed_link_builder(
                    deeplink, purpose=f"whatsapp_{scenario}", tracking=tracking
                )
            except TypeError:
                return self.signed_link_builder(deeplink, purpose=f"whatsapp_{scenario}")
        return None

    @staticmethod
    def _button_suffix(action_url: Optional[str]) -> Optional[str]:
        if not action_url:
            return None
        parsed = urlparse(action_url)
        token = (parse_qs(parsed.query).get("t") or [None])[0]
        return quote(token, safe="-._~") if token else quote(action_url, safe="")

    def build_template_payload(
        self,
        digits: str,
        scenario: str,
        user_doc: Dict[str, Any],
        milestone: str = "",
    ) -> Dict[str, Any]:
        spec = template_spec(scenario, user_doc)
        components: List[Dict[str, Any]] = []
        params = []
        for key in spec["params"]:
            if key == "name":
                params.append({"type": "text", "text": re.sub(r"\s+", " ", str(user_doc.get("name") or "cher commerçant")).strip()[:60]})
        if params:
            components.append({"type": "body", "parameters": params})
        suffix = self._button_suffix(self._action_url(scenario, user_doc, milestone))
        if spec["button_label"] and suffix:
            components.append(
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "0",
                    "parameters": [{"type": "text", "text": suffix}],
                }
            )
        return {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": digits,
            "type": "template",
            "template": {
                "name": template_name(scenario),
                "language": {"code": spec["language"]},
                "components": components,
            },
        }

    async def meta_supervision(self) -> Dict[str, Any]:
        """Lit qualité, limite et statuts modèles chez Meta quand c'est configuré.

        Sans identifiant du compte WhatsApp Business, ces informations ne sont
        pas déductibles de la base Stockman : on le dit au lieu d'inventer.
        """
        config = self.config()
        local_templates = template_catalog()
        if not config["phone_number_id"] or not config["access_token"]:
            return {
                "available": False,
                "reason": "Numéro WhatsApp ou jeton Meta non configuré côté serveur.",
                "quality_rating": None,
                "messaging_limit_tier": None,
                "templates": [{**item, "meta_status": None} for item in local_templates],
            }
        if not config["business_account_id"]:
            return {
                "available": False,
                "reason": "Identifiant du compte WhatsApp Business non configuré : qualité, limite et statuts Meta indisponibles.",
                "quality_rating": None,
                "messaging_limit_tier": None,
                "templates": [{**item, "meta_status": None} for item in local_templates],
            }
        headers = {"Authorization": f"Bearer {config['access_token']}"}
        base = f"https://graph.facebook.com/{config['graph_version']}"
        try:
            async with self._http_client(timeout=12.0) as client:
                phone_response = await client.get(
                    f"{base}/{config['phone_number_id']}",
                    params={
                        "fields": "display_phone_number,verified_name,quality_rating,messaging_limit_tier,code_verification_status"
                    },
                    headers=headers,
                )
                phone_response.raise_for_status()
                phone = phone_response.json()
                templates_response = await client.get(
                    f"{base}/{config['business_account_id']}/message_templates",
                    params={"fields": "name,status,category,language,quality_score", "limit": 100},
                    headers=headers,
                )
                templates_response.raise_for_status()
                remote = templates_response.json().get("data") or []
        except Exception as exc:
            return {
                "available": False,
                "reason": f"Lecture Meta impossible pour le moment ({type(exc).__name__}).",
                "quality_rating": None,
                "messaging_limit_tier": None,
                "templates": [{**item, "meta_status": None} for item in local_templates],
            }
        # Un même nom existe en fr et en en : apparier par nom seul écrasait
        # une langue par l'autre et masquait un éventuel fr_FR chez Meta.
        by_name_language = {
            (str(item.get("name")), str(item.get("language"))): item
            for item in remote if isinstance(item, dict)
        }
        languages_by_name = {}
        for item in remote:
            if isinstance(item, dict):
                languages_by_name.setdefault(str(item.get("name")), []).append(str(item.get("language")))
        return {
            "available": True,
            "reason": None,
            "display_phone_number": phone.get("display_phone_number"),
            "verified_name": phone.get("verified_name"),
            "quality_rating": phone.get("quality_rating"),
            "messaging_limit_tier": phone.get("messaging_limit_tier"),
            "code_verification_status": phone.get("code_verification_status"),
            "templates": [
                {
                    **item,
                    "meta_status": (by_name_language.get((item["name"], item["language"])) or {}).get("status"),
                    "meta_category": (by_name_language.get((item["name"], item["language"])) or {}).get("category"),
                    "meta_quality_score": (by_name_language.get((item["name"], item["language"])) or {}).get("quality_score"),
                    "meta_language": item["language"] if (item["name"], item["language"]) in by_name_language else None,
                    "meta_languages": sorted(languages_by_name.get(item["name"]) or []),
                    "language_match": (item["name"], item["language"]) in by_name_language,
                }
                for item in local_templates
            ],
        }

    async def _caps_allow(
        self, settings: Dict[str, Any], user_id: str, scenario: str, now: datetime
    ) -> Optional[str]:
        today = now.replace(hour=0, minute=0, second=0, microsecond=0)
        sent_today = await self.db.whatsapp_deliveries.count_documents(
            {"status": "sent", "sent_at": {"$gte": today}}
        )
        if sent_today >= settings["daily_cap"]:
            return "daily_cap_reached"
        sent_user_today = await self.db.whatsapp_deliveries.count_documents(
            {"status": "sent", "user_id": user_id, "sent_at": {"$gte": today}}
        )
        if sent_user_today >= settings["per_user_daily_cap"]:
            return "per_user_daily_cap_reached"
        if scenario in MARKETING_SCENARIOS:
            marketing_sent = await self.db.whatsapp_deliveries.count_documents(
                {
                    "status": "sent",
                    "user_id": user_id,
                    "scenario": {"$in": sorted(MARKETING_SCENARIOS)},
                }
            )
            if marketing_sent >= settings["marketing_cap_per_user"]:
                return "marketing_cap_reached"
        return None

    def _http_client(self, timeout: float = 20.0):
        if self.http_client_factory:
            return self.http_client_factory(timeout=timeout)
        import httpx

        return httpx.AsyncClient(timeout=timeout)

    def _media_bucket(self):
        if self.media_bucket_factory:
            return self.media_bucket_factory()
        from motor.motor_asyncio import AsyncIOMotorGridFSBucket

        return AsyncIOMotorGridFSBucket(self.db, bucket_name="whatsapp_stockman_media")

    async def _store_media(
        self,
        content: bytes,
        *,
        filename: str,
        mime_type: str,
        direction: str,
        conversation_id: Optional[str] = None,
        message_id: Optional[str] = None,
        wa_media_id: Optional[str] = None,
        voice: bool = False,
        caption: str = "",
    ) -> Dict[str, Any]:
        if not content:
            raise ValueError("Fichier vide.")
        if len(content) > MAX_MEDIA_BYTES:
            raise ValueError("Fichier trop volumineux : 16 Mo maximum.")
        storage_id = f"wamedia_{uuid.uuid4().hex}"
        now = _now()
        safe_name = safe_media_filename(filename, mime_type)
        gridfs_id = await self._media_bucket().upload_from_stream(
            safe_name,
            content,
            metadata={
                "storage_id": storage_id,
                "mime_type": mime_type,
                "direction": direction,
                "conversation_id": conversation_id,
            },
        )
        media = {
            "storage_id": storage_id,
            "gridfs_id": str(gridfs_id),
            "filename": safe_name,
            "mime_type": mime_type,
            "size": len(content),
            "sha256": hashlib.sha256(content).hexdigest(),
            "direction": direction,
            "conversation_id": conversation_id,
            "message_id": message_id,
            "wa_media_id": wa_media_id,
            "voice": bool(voice),
            "caption": caption or "",
            "status": "stored",
            "download_path": f"/admin/whatsapp/media/{storage_id}",
            "created_at": now,
            "updated_at": now,
        }
        await self.db.whatsapp_media.insert_one(dict(media))
        return media

    async def get_stored_media(self, storage_id: str) -> Optional[Tuple[Dict[str, Any], bytes]]:
        if not re.fullmatch(r"wamedia_[0-9a-f]{32}", storage_id or ""):
            return None
        media = await self.db.whatsapp_media.find_one({"storage_id": storage_id}, {"_id": 0})
        if not media:
            return None
        try:
            from bson import ObjectId

            gridfs_id = ObjectId(media["gridfs_id"])
        except Exception:
            gridfs_id = media["gridfs_id"]
        stream = await self._media_bucket().open_download_stream(gridfs_id)
        content = await stream.read()
        if len(content) > MAX_MEDIA_BYTES:
            raise ValueError("Média stocké trop volumineux.")
        return media, content

    async def _download_meta_media(self, wa_media_id: str) -> Tuple[bytes, str, Optional[str]]:
        config = self.config()
        headers = {"Authorization": f"Bearer {config['access_token']}"}
        meta_url = f"https://graph.facebook.com/{config['graph_version']}/{wa_media_id}"
        async with self._http_client(timeout=30.0) as client:
            meta_response = await client.get(meta_url, headers=headers)
            try:
                meta = meta_response.json()
            except Exception:
                meta = {}
            if meta_response.status_code >= 400 or not meta.get("url"):
                error = (meta or {}).get("error") or {}
                raise RuntimeError(
                    f"Meta WhatsApp média {meta_response.status_code}: "
                    f"{error.get('message') or 'adresse de téléchargement absente'}"
                )
            declared_size = int(meta.get("file_size") or 0)
            if declared_size > MAX_MEDIA_BYTES:
                raise ValueError("Média reçu trop volumineux : 16 Mo maximum.")
            file_response = await client.get(meta["url"], headers=headers)
            if file_response.status_code >= 400:
                raise RuntimeError(f"Téléchargement média WhatsApp impossible : {file_response.status_code}")
            content = file_response.content
        if not content or len(content) > MAX_MEDIA_BYTES:
            raise ValueError("Média reçu vide ou trop volumineux : 16 Mo maximum.")
        mime_type = clean_mime_type(meta.get("mime_type") or file_response.headers.get("content-type"))
        return content, mime_type, meta.get("sha256")

    async def _upload_meta_media(self, content: bytes, filename: str, mime_type: str) -> str:
        config = self.config()
        url = (
            f"https://graph.facebook.com/{config['graph_version']}/"
            f"{config['phone_number_id']}/media"
        )
        headers = {"Authorization": f"Bearer {config['access_token']}"}
        async with self._http_client(timeout=60.0) as client:
            response = await client.post(
                url,
                headers=headers,
                data={"messaging_product": "whatsapp", "type": mime_type},
                files={"file": (filename, content, mime_type)},
            )
        try:
            data = response.json()
        except Exception:
            data = {"raw": getattr(response, "text", "")[:500]}
        if response.status_code >= 400 or not data.get("id"):
            error = (data or {}).get("error") or {}
            raise RuntimeError(
                f"Meta WhatsApp média {response.status_code}: "
                f"{error.get('message') or data}".strip()
            )
        return str(data["id"])

    async def _prepare_outbound_audio(
        self, content: bytes, filename: str, mime_type: str
    ) -> Tuple[bytes, str, str]:
        if mime_type not in TRANSCODABLE_AUDIO_MIME_TYPES:
            return content, filename, mime_type
        import tempfile
        from pathlib import Path

        ext = MEDIA_EXTENSIONS.get(mime_type) or (Path(filename).suffix if filename else "") or ".webm"
        with tempfile.TemporaryDirectory(prefix="wa_audio_") as tmpdir:
            src_path = str(Path(tmpdir) / f"input{ext}")
            dst_path = str(Path(tmpdir) / "note-vocale.ogg")
            Path(src_path).write_bytes(content)
            try:
                process = await asyncio.create_subprocess_exec(
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", src_path,
                    "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "32k",
                    "-f", "ogg", dst_path,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
            except FileNotFoundError:
                logger.error("WhatsApp outbound audio conversion failed: ffmpeg binary not found")
                raise ValueError(
                    "Conversion du vocal indisponible sur le serveur (ffmpeg absent)."
                )
            _, stderr = await process.communicate()
            converted = Path(dst_path).read_bytes() if Path(dst_path).exists() else b""
        if process.returncode != 0 or not converted or len(converted) > MAX_MEDIA_BYTES:
            err_text = (stderr or b"").decode("utf-8", errors="ignore").strip()[:300]
            logger.warning(
                "WhatsApp outbound audio ffmpeg failed rc=%s mime=%s size=%s stderr=%s",
                process.returncode, mime_type, len(content), err_text,
            )
            raise ValueError(
                "Conversion du vocal impossible. Envoyez un audio OGG, MP3, M4A, AAC ou AMR."
            )
        return converted, "note-vocale.ogg", "audio/ogg"

    async def _post_message(self, payload: Dict[str, Any], _language_retry: bool = False) -> Dict[str, Any]:
        config = self.config()
        url = (
            f"https://graph.facebook.com/{config['graph_version']}/"
            f"{config['phone_number_id']}/messages"
        )
        headers = {
            "Authorization": f"Bearer {config['access_token']}",
            "Content-Type": "application/json",
        }
        async with self._http_client(timeout=20.0) as client:
            response = await client.post(url, json=payload, headers=headers)
        try:
            data = response.json()
        except Exception:
            data = {"raw": getattr(response, "text", "")[:500]}
        if response.status_code >= 400:
            error = (data or {}).get("error") or {}
            exc = MetaWhatsAppError(response.status_code, error)
            template = payload.get("template") or {}
            logger.warning(
                "Meta WhatsApp error status=%s code=%s subcode=%s details=%s fbtrace_id=%s "
                "template=%s language=%s components=%s",
                exc.status_code, exc.code, exc.subcode, exc.details, exc.trace_id,
                template.get("name"), (template.get("language") or {}).get("code"),
                [c.get("type") for c in template.get("components") or []],
            )
            # Repli : si Meta rejette les paramètres (bouton dynamique absent
            # du modèle réellement approuvé, par exemple), renvoyer une fois
            # sans composant bouton plutôt que perdre la bienvenue.
            components = template.get("components") or []
            # 132001 : modèle absent sous ce code langue exact chez Meta
            # (fr approuvé en fr_FR, ou en approuvé en en_US). Réessayer une
            # fois avec le code régional plutôt que perdre le message.
            sent_language = (template.get("language") or {}).get("code")
            alternate_language = {"fr": "fr_FR", "en": "en_US"}.get(sent_language)
            if exc.code == 132001 and alternate_language and not _language_retry:
                retry = {**payload, "template": {**template, "language": {"code": alternate_language}}}
                logger.warning(
                    "Meta WhatsApp retry language %s -> %s template=%s",
                    sent_language, alternate_language, template.get("name"),
                )
                return await self._post_message(retry, _language_retry=True)
            if exc.code in (132000, 132012, 132018) and any(c.get("type") == "button" for c in components):
                retry = {**payload, "template": {**template, "components": [c for c in components if c.get("type") != "button"]}}
                logger.warning("Meta WhatsApp retry without button template=%s", template.get("name"))
                return await self._post_message(retry)
            raise exc
        return data or {}

    async def send_template(
        self, user_doc: Dict[str, Any], scenario: str, milestone: str
    ) -> Dict[str, Any]:
        """Envoie un modèle une seule fois par scénario et jalon pour ce compte."""
        def skipped(reason: str) -> Dict[str, Any]:
            # Aucun envoi ignoré ne doit rester invisible : sans ce journal,
            # un zéro message est impossible à diagnostiquer.
            logger.warning(
                "WhatsApp template skipped scenario=%s milestone=%s user_id=%s reason=%s",
                scenario, milestone, user_doc.get("user_id"), reason,
            )
            return {"status": "skipped", "reason": reason}

        if scenario not in TEMPLATES:
            return skipped("unknown_scenario")
        settings = await self.get_settings()
        if not settings["enabled"]:
            return skipped("whatsapp_disabled")
        if not self.is_configured():
            return skipped("whatsapp_not_configured")
        digits = self.consent_allows(user_doc)
        if not digits:
            return skipped("no_consent_or_phone")
        if await self.db.whatsapp_customer_optouts.find_one({"_id": digits}, {"_id": 1}):
            return skipped("opted_out")
        now = _now()
        cap_reason = await self._caps_allow(settings, user_doc["user_id"], scenario, now)
        if cap_reason:
            return skipped(cap_reason)

        if scenario.startswith("welcome"):
            existing_phone_welcome = await self.db.whatsapp_deliveries.find_one(
                {
                    "phone": f"+{digits}",
                    "scenario": {"$regex": "^welcome"},
                    "$or": [
                        {"status": "sent"},
                        {"status": "pending", "created_at": {"$gte": now - timedelta(hours=24)}},
                    ],
                },
                {"_id": 1},
            )
            if existing_phone_welcome:
                return skipped("already_sent_to_phone")

        delivery_id = hashlib.sha256(
            f"whatsapp:{scenario}:{milestone}:{user_doc['user_id']}".encode("utf-8")
        ).hexdigest()
        delivery = {
            "_id": delivery_id,
            "delivery_id": f"wa_{delivery_id[:12]}",
            "channel": "whatsapp",
            "scenario": scenario,
            "milestone": milestone,
            "category": template_spec(scenario, user_doc)["category"],
            "account_type": template_spec(scenario, user_doc).get("account_type"),
            "language": template_spec(scenario, user_doc)["language"],
            "template_name": template_name(scenario),
            "user_id": user_doc["user_id"],
            "phone": f"+{digits}",
            "status": "pending",
            "created_at": now,
            "updated_at": now,
        }
        try:
            await self.db.whatsapp_deliveries.insert_one(delivery)
        except Exception:
            existing = await self.db.whatsapp_deliveries.find_one({"_id": delivery_id}, {"_id": 0})
            if existing and existing.get("status") == "sent":
                return skipped("already_sent")
            if (
                existing
                and existing.get("status") == "pending"
                and (_parse_dt(existing.get("created_at")) or now) >= now - timedelta(hours=24)
            ):
                return skipped("already_attempted")
            # Un échec Meta (paiement absent, modèle, plafond) ne doit pas
            # bloquer 24 h : après correction, le prochain déclenchement
            # (vérification, opt-in) peut réessayer immédiatement.
            await self.db.whatsapp_deliveries.update_one(
                {"_id": delivery_id},
                {"$set": {**delivery, "created_at": now}},
            )

        payload = self.build_template_payload(digits, scenario, user_doc, milestone)
        try:
            result = await self._post_message(payload)
        except Exception as exc:
            await self.db.whatsapp_deliveries.update_one(
                {"_id": delivery_id},
                {"$set": {"status": "failed", "error": str(exc)[:500], "meta_error_code": getattr(exc, "code", None), "meta_error_subcode": getattr(exc, "subcode", None), "updated_at": _now()}},
            )
            if self.admin_alert:
                try:
                    await self.admin_alert(
                        "whatsapp_failed", "Échec d'envoi WhatsApp Stockman",
                        f"Modèle {scenario} pour {user_doc.get('name') or user_doc.get('email') or user_doc.get('user_id')} : {str(exc)[:300]}",
                        dedupe_key=f"whatsapp-failed:{delivery_id}",
                        coalesce_key=f"whatsapp-failed:{scenario}",
                        severity="warning",
                        metadata={"scenario": scenario, "user_id": user_doc.get("user_id")},
                    )
                except Exception:
                    pass
            return {"status": "failed", "reason": str(exc)[:500]}
        wa_message_id = ((result.get("messages") or [{}])[0] or {}).get("id")
        sent_at = _now()
        await self.db.whatsapp_deliveries.update_one(
            {"_id": delivery_id},
            {
                "$set": {
                    "status": "sent",
                    "wa_message_id": wa_message_id,
                    "sent_at": sent_at,
                    "updated_at": sent_at,
                }
            },
        )
        await self._record_outbound(
            digits,
            user_doc=user_doc,
            wa_message_id=wa_message_id,
            body=template_spec(scenario, user_doc)["body"],
            message_type="template",
            scenario=scenario,
            status="sent",
        )
        return {"status": "sent", "wa_message_id": wa_message_id}

    @staticmethod
    def customer_templates_approved() -> bool:
        """Vrai seulement après approbation Meta des modèles client Denkma.

        Posé à la main côté serveur (WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED=1)
        une fois les deux modèles utilitaires approuvés : avant cela, aucun
        envoi client n'est tenté et les demandes consenties restent en file."""
        return (os.environ.get("WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED") or "").strip().lower() in {
            "1", "true", "yes", "on"}

    async def send_customer_template(
        self, *, phone: Optional[str], consent: Optional[Dict[str, Any]],
        scenario: str, milestone: str, params: List[str], body_preview: str = "",
    ) -> Dict[str, Any]:
        """Modèle utilitaire au client final (suivi Denkma), une fois par jalon.

        Exige le consentement explicite recueilli à la commande pour ce numéro,
        l'absence de STOP, l'interrupteur admin ouvert, le numéro Meta configuré
        et les modèles client approuvés. Sinon, rien ne part et la raison est
        renvoyée pour mise en file côté commande."""
        if scenario not in ("denkma_order_received", "denkma_delivery_update"):
            return {"status": "skipped", "reason": "unknown_scenario"}
        def customer_digits(value):
            # Numéro sénégalais local (77…) et consentement international
            # (+221 77…) désignent le même client.
            found = normalize_phone(value, "SN")
            if found and len(found) == 9 and found[0] in "73":
                found = "221" + found
            return found

        digits = customer_digits(phone)
        consent = consent or {}
        if not digits or consent.get("accepted") is not True \
                or customer_digits(consent.get("phone")) != digits:
            return {"status": "skipped", "reason": "no_consent_or_phone"}
        if await self.db.whatsapp_customer_optouts.find_one({"_id": digits}, {"_id": 1}):
            return {"status": "skipped", "reason": "opted_out"}
        settings = await self.get_settings()
        if not settings["enabled"]:
            return {"status": "skipped", "reason": "whatsapp_disabled"}
        if not self.is_configured():
            return {"status": "skipped", "reason": "whatsapp_not_configured"}
        if not self.customer_templates_approved():
            return {"status": "skipped", "reason": "templates_not_approved"}
        now = _now()
        customer_id = f"customer:{digits}"
        # Plafond global seulement : le plafond par commerçant (3/jour) ne doit
        # pas avaler la dernière étape d'une livraison le même jour.
        today = now.replace(hour=0, minute=0, second=0, microsecond=0)
        sent_today = await self.db.whatsapp_deliveries.count_documents(
            {"status": "sent", "sent_at": {"$gte": today}})
        if sent_today >= settings["daily_cap"]:
            return {"status": "skipped", "reason": "daily_cap_reached"}
        delivery_id = hashlib.sha256(
            f"whatsapp:{scenario}:{milestone}:{customer_id}".encode("utf-8")
        ).hexdigest()
        delivery = {
            "_id": delivery_id,
            "delivery_id": f"wa_{delivery_id[:12]}",
            "channel": "whatsapp",
            "scenario": scenario,
            "milestone": milestone,
            "category": "utility",
            "account_type": "customer",
            "language": "fr",
            "template_name": template_name(scenario),
            "user_id": customer_id,
            "phone": f"+{digits}",
            "status": "pending",
            "created_at": now,
            "updated_at": now,
        }
        try:
            await self.db.whatsapp_deliveries.insert_one(delivery)
        except Exception:
            existing = await self.db.whatsapp_deliveries.find_one({"_id": delivery_id}, {"_id": 0})
            if existing and existing.get("status") == "sent":
                return {"status": "skipped", "reason": "already_sent"}
            if existing and (_parse_dt(existing.get("created_at")) or now) >= now - timedelta(hours=24):
                return {"status": "skipped", "reason": "already_attempted"}
            await self.db.whatsapp_deliveries.update_one(
                {"_id": delivery_id}, {"$set": {**delivery, "created_at": now}})
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": digits,
            "type": "template",
            "template": {
                "name": template_name(scenario),
                "language": {"code": "fr"},
                "components": [{
                    "type": "body",
                    "parameters": [
                        {"type": "text", "text": re.sub(r"\s+", " ", str(value or "")).strip()[:500] or "-"}
                        for value in params
                    ],
                }],
            },
        }
        try:
            result = await self._post_message(payload)
        except Exception as exc:
            await self.db.whatsapp_deliveries.update_one(
                {"_id": delivery_id},
                {"$set": {"status": "failed", "error": str(exc)[:500], "updated_at": _now()}},
            )
            return {"status": "failed", "reason": str(exc)[:500]}
        wa_message_id = ((result.get("messages") or [{}])[0] or {}).get("id")
        sent_at = _now()
        await self.db.whatsapp_deliveries.update_one(
            {"_id": delivery_id},
            {"$set": {"status": "sent", "wa_message_id": wa_message_id,
                      "sent_at": sent_at, "updated_at": sent_at}},
        )
        await self._record_outbound(
            digits, user_doc=None, wa_message_id=wa_message_id,
            body=body_preview or template_spec(scenario)["body"],
            message_type="template", scenario=scenario, status="sent",
        )
        return {"status": "sent", "wa_message_id": wa_message_id}

    async def _record_outbound(
        self,
        digits: str,
        *,
        user_doc: Optional[Dict[str, Any]],
        wa_message_id: Optional[str],
        body: str,
        message_type: str,
        scenario: Optional[str] = None,
        status: str = "sent",
        admin: Optional[Dict[str, Any]] = None,
        media: Optional[Dict[str, Any]] = None,
        error: Optional[str] = None,
    ) -> Dict[str, Any]:
        now = _now()
        conversation = await self._upsert_conversation(digits, user_doc=user_doc, now=now)
        message = {
            "message_id": f"wam_{uuid.uuid4().hex[:12]}",
            "conversation_id": conversation["conversation_id"],
            "wa_message_id": wa_message_id,
            "direction": "outbound",
            "type": message_type,
            "body": body,
            "scenario": scenario,
            "status": status,
            "admin_user_id": (admin or {}).get("user_id"),
            "admin_name": (admin or {}).get("name"),
            "media": media,
            "media_id": (media or {}).get("wa_media_id"),
            "error": error,
            "created_at": now,
            "updated_at": now,
        }
        await self.db.whatsapp_messages.insert_one(message)
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation["conversation_id"]},
            {
                "$set": {
                    "last_message_at": now,
                    "last_message_preview": (body or (media or {}).get("filename") or message_type)[:160],
                    "last_direction": "outbound",
                    "updated_at": now,
                }
            },
        )
        return message

    async def send_text(
        self, conversation_id: str, body: str, admin: Dict[str, Any]
    ) -> Dict[str, Any]:
        conversation = await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
        if not conversation:
            raise ValueError("Conversation introuvable")
        settings = await self.get_settings()
        if not settings["enabled"]:
            raise ValueError("WhatsApp Stockman est coupé dans l'admin.")
        if not self.is_configured():
            raise ValueError("Le numéro WhatsApp Stockman n'est pas encore configuré côté Meta.")
        window_expires_at = _parse_dt(conversation.get("window_expires_at"))
        if not window_expires_at or window_expires_at <= _now():
            raise WhatsAppWindowClosed(
                "La fenêtre de 24 heures est fermée : envoyez le modèle de reprise du support."
            )
        digits = normalize_phone(conversation.get("phone"))
        if not digits:
            raise ValueError("Numéro de conversation invalide")
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": digits,
            "type": "text",
            "text": {"preview_url": False, "body": body},
        }
        result = await self._post_message(payload)
        wa_message_id = ((result.get("messages") or [{}])[0] or {}).get("id")
        user_doc = None
        if conversation.get("user_id"):
            user_doc = await self.db.users.find_one(
                {"user_id": conversation["user_id"]}, {"_id": 0}
            )
        message = await self._record_outbound(
            digits,
            user_doc=user_doc,
            wa_message_id=wa_message_id,
            body=body,
            message_type="text",
            scenario="support_reply",
            admin=admin,
        )
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation_id},
            {"$set": {"unread_count": 0, "needs_help": False, "status": "pending"}},
        )
        return message

    async def send_media(
        self,
        conversation_id: str,
        content: bytes,
        *,
        filename: str,
        mime_type: Optional[str],
        caption: str = "",
        admin: Dict[str, Any],
    ) -> Dict[str, Any]:
        conversation = await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
        if not conversation:
            raise ValueError("Conversation introuvable")
        settings = await self.get_settings()
        if not settings["enabled"]:
            raise ValueError("WhatsApp Stockman est coupé dans l'admin.")
        if not self.is_configured():
            raise ValueError("Le numéro WhatsApp Stockman n'est pas encore configuré côté Meta.")
        window_expires_at = _parse_dt(conversation.get("window_expires_at"))
        if not window_expires_at or window_expires_at <= _now():
            raise WhatsAppWindowClosed(
                "La fenêtre de 24 heures est fermée : envoyez le modèle de reprise du support."
            )
        digits = normalize_phone(conversation.get("phone"))
        if not digits:
            raise ValueError("Numéro de conversation invalide")
        kind, clean_mime, maximum = classify_media(mime_type, filename)
        if not content:
            raise ValueError("Fichier vide.")
        if len(content) > maximum:
            raise ValueError(f"Fichier trop volumineux : {maximum // (1024 * 1024)} Mo maximum pour ce format.")
        caption = str(caption or "").strip()[:1024]
        if kind == "audio":
            content, filename, clean_mime = await self._prepare_outbound_audio(
                content, filename, clean_mime
            )
            caption = ""
        safe_name = safe_media_filename(filename, clean_mime)
        media = await self._store_media(
            content,
            filename=safe_name,
            mime_type=clean_mime,
            direction="outbound",
            conversation_id=conversation_id,
            voice=kind == "audio",
            caption=caption,
        )
        user_doc = None
        if conversation.get("user_id"):
            user_doc = await self.db.users.find_one(
                {"user_id": conversation["user_id"]}, {"_id": 0}
            )
        body = caption or {
            "audio": "[note vocale envoyée]",
            "image": "[photo envoyée]",
            "document": f"[document envoyé : {safe_name}]",
            "video": "[vidéo envoyée]",
        }[kind]
        try:
            wa_media_id = await self._upload_meta_media(content, safe_name, clean_mime)
            media["wa_media_id"] = wa_media_id
            await self.db.whatsapp_media.update_one(
                {"storage_id": media["storage_id"]},
                {"$set": {"wa_media_id": wa_media_id, "updated_at": _now()}},
            )
            media_payload: Dict[str, Any] = {"id": wa_media_id}
            if kind in {"image", "document", "video"} and caption:
                media_payload["caption"] = caption
            if kind == "document":
                media_payload["filename"] = safe_name
            result = await self._post_message({
                "messaging_product": "whatsapp",
                "recipient_type": "individual",
                "to": digits,
                "type": kind,
                kind: media_payload,
            })
        except Exception as exc:
            message = await self._record_outbound(
                digits,
                user_doc=user_doc,
                wa_message_id=None,
                body=body,
                message_type=kind,
                scenario="support_reply_media",
                status="failed",
                admin=admin,
                media=media,
                error=str(exc)[:500],
            )
            await self.db.whatsapp_media.update_one(
                {"storage_id": media["storage_id"]},
                {"$set": {"message_id": message["message_id"], "status": "failed", "updated_at": _now()}},
            )
            raise
        wa_message_id = ((result.get("messages") or [{}])[0] or {}).get("id")
        message = await self._record_outbound(
            digits,
            user_doc=user_doc,
            wa_message_id=wa_message_id,
            body=body,
            message_type=kind,
            scenario="support_reply_media",
            admin=admin,
            media=media,
        )
        await self.db.whatsapp_media.update_one(
            {"storage_id": media["storage_id"]},
            {"$set": {"message_id": message["message_id"], "status": "sent", "updated_at": _now()}},
        )
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation_id},
            {"$set": {"unread_count": 0, "needs_help": False, "status": "pending"}},
        )
        return message

    async def send_support_reopen(
        self, conversation_id: str, admin: Dict[str, Any], scenario: Optional[str] = None
    ) -> Dict[str, Any]:
        conversation = await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
        if not conversation:
            raise ValueError("Conversation introuvable")
        user_doc = None
        if conversation.get("user_id"):
            user_doc = await self.db.users.find_one(
                {"user_id": conversation["user_id"]}, {"_id": 0}
            )
        if not user_doc:
            # Sans compte lié, le modèle de support reste un message de service
            # demandé par la conversation entrante ; on construit un porteur minimal.
            user_doc = {
                "user_id": f"whatsapp:{normalize_phone(conversation.get('phone'))}",
                "name": conversation.get("profile_name") or "cher commerçant",
                "phone": conversation.get("phone"),
                "whatsapp_consent": {
                    "accepted": True,
                    "phone": conversation.get("phone"),
                    "source": "inbound_conversation",
                },
            }
        allowed = {item["scenario"] for item in reopen_templates(user_doc)}
        # L'endpoint historique ne transmet pas de corps : l'admin dépose le
        # choix validé dans assigned_to juste avant l'envoi.
        scenario = scenario or conversation.get("assigned_to") or "support_reopen"
        if scenario not in allowed:
            raise ValueError("Ce modèle ne correspond pas à la situation de ce compte.")
        milestone = f"admin_{scenario}_{int(_now().timestamp())}"
        return await self.send_template(user_doc, scenario, milestone)

    # --- conversations et webhook --------------------------------------
    async def _find_user_by_phone(self, digits: str) -> Optional[Dict[str, Any]]:
        user = await self.db.users.find_one(
            {"whatsapp_consent.phone": f"+{digits}"}, {"_id": 0}
        )
        if user:
            return user
        candidates = await self.db.users.find(
            {"phone": {"$exists": True, "$ne": ""}}, {"_id": 0}
        ).sort("created_at", -1).limit(500).to_list(500)
        for candidate in candidates:
            if normalize_phone(candidate.get("phone"), candidate.get("country_code")) == digits:
                return candidate
        return None

    async def _upsert_conversation(
        self,
        digits: str,
        *,
        user_doc: Optional[Dict[str, Any]] = None,
        profile_name: Optional[str] = None,
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = now or _now()
        conversation_id = f"wa_{digits}"
        existing = await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
        if existing:
            updates: Dict[str, Any] = {"updated_at": now}
            if user_doc and not existing.get("user_id"):
                updates["user_id"] = user_doc["user_id"]
                updates["user_name"] = user_doc.get("name")
                updates["user_email"] = user_doc.get("email")
            if profile_name:
                updates["profile_name"] = profile_name
            if updates:
                await self.db.whatsapp_conversations.update_one(
                    {"conversation_id": conversation_id}, {"$set": updates}
                )
                existing.update(updates)
            return existing
        conversation = {
            "conversation_id": conversation_id,
            "phone": f"+{digits}",
            "user_id": (user_doc or {}).get("user_id"),
            "user_name": (user_doc or {}).get("name"),
            "user_email": (user_doc or {}).get("email"),
            "profile_name": profile_name,
            "status": "open",
            "needs_help": False,
            "unread_count": 0,
            "window_expires_at": None,
            "last_inbound_at": None,
            "last_message_at": now,
            "last_message_preview": "",
            "last_direction": None,
            "assigned_to": None,
            "notes": "",
            "created_at": now,
            "updated_at": now,
        }
        await self.db.whatsapp_conversations.insert_one(conversation)
        return conversation

    async def process_webhook(self, payload: Dict[str, Any]) -> Dict[str, int]:
        counts = {"messages": 0, "statuses": 0, "duplicates": 0}
        for entry in payload.get("entry") or []:
            for change in entry.get("changes") or []:
                value = change.get("value") or {}
                contacts = {
                    str(contact.get("wa_id")): (contact.get("profile") or {}).get("name")
                    for contact in value.get("contacts") or []
                }
                for status in value.get("statuses") or []:
                    counts["statuses"] += 1
                    wa_id = status.get("id")
                    if not wa_id:
                        continue
                    errors = status.get("errors") or []
                    update = {
                        "status": status.get("status"),
                        "updated_at": _now(),
                    }
                    if errors:
                        update["error"] = str(errors[0])[:500]
                    await self.db.whatsapp_messages.update_one(
                        {"wa_message_id": wa_id}, {"$set": update}
                    )
                    delivery_update = {
                        "provider_status": status.get("status"),
                        "updated_at": _now(),
                    }
                    if errors:
                        delivery_update["error"] = str(errors[0])[:500]
                    await self.db.whatsapp_deliveries.update_one(
                        {"wa_message_id": wa_id},
                        {"$set": delivery_update},
                    )
                    if status.get("status") == "failed" and self.admin_alert:
                        try:
                            await self.admin_alert(
                                "whatsapp_failed", "Message WhatsApp Stockman non livré",
                                f"Meta signale un échec de livraison : {str(errors[0])[:300] if errors else 'sans détail'}",
                                dedupe_key=f"whatsapp-status-failed:{wa_id}",
                                coalesce_key="whatsapp-status-failed",
                                severity="warning",
                                metadata={"wa_message_id": wa_id},
                            )
                        except Exception:
                            pass
                for incoming in value.get("messages") or []:
                    wa_id = incoming.get("id")
                    if wa_id and await self.db.whatsapp_messages.find_one(
                        {"wa_message_id": wa_id}, {"_id": 1}
                    ):
                        counts["duplicates"] += 1
                        continue
                    digits = normalize_phone(incoming.get("from"))
                    if not digits:
                        continue
                    message_type = incoming.get("type") or "text"
                    body = ""
                    media_id = None
                    media_doc = None
                    media_error = None
                    incoming_media = {}
                    if message_type == "text":
                        body = (incoming.get("text") or {}).get("body") or ""
                    elif message_type == "button":
                        body = (incoming.get("button") or {}).get("text") or ""
                    elif message_type == "interactive":
                        interactive = incoming.get("interactive") or {}
                        reply = interactive.get("button_reply") or interactive.get("list_reply") or {}
                        body = reply.get("title") or reply.get("id") or ""
                    else:
                        incoming_media = incoming.get(message_type) or {}
                        media_id = incoming_media.get("id")
                        labels = {
                            "audio": "[note vocale]",
                            "image": "[photo]",
                            "document": "[document]",
                            "video": "[vidéo]",
                            "sticker": "[sticker]",
                        }
                        body = incoming_media.get("caption") or labels.get(message_type, f"[{message_type}]")
                    timestamp = incoming.get("timestamp")
                    try:
                        received_at = datetime.fromtimestamp(int(timestamp), timezone.utc)
                    except Exception:
                        received_at = _now()
                    user_doc = await self._find_user_by_phone(digits)
                    conversation = await self._upsert_conversation(
                        digits,
                        user_doc=user_doc,
                        profile_name=contacts.get(digits),
                        now=received_at,
                    )
                    message_id = f"wam_{uuid.uuid4().hex[:12]}"
                    if media_id and message_type in {"audio", "image", "document", "video", "sticker"}:
                        try:
                            content, downloaded_mime, _sha = await self._download_meta_media(str(media_id))
                            mime_type = clean_mime_type(incoming_media.get("mime_type")) or downloaded_mime
                            allowed = MEDIA_MIME_TYPES.get(message_type) or {}
                            if mime_type not in allowed:
                                raise ValueError(f"Format média reçu non pris en charge : {mime_type or 'inconnu'}")
                            if len(content) > allowed[mime_type]:
                                raise ValueError("Média reçu trop volumineux pour ce format.")
                            media_doc = await self._store_media(
                                content,
                                filename=incoming_media.get("filename") or f"{message_type}{MEDIA_EXTENSIONS.get(mime_type, '')}",
                                mime_type=mime_type,
                                direction="inbound",
                                conversation_id=conversation["conversation_id"],
                                message_id=message_id,
                                wa_media_id=str(media_id),
                                voice=bool(incoming_media.get("voice")),
                                caption=incoming_media.get("caption") or "",
                            )
                        except Exception as exc:
                            media_error = str(exc)[:500]
                            media_doc = {
                                "status": "pending",
                                "wa_media_id": str(media_id),
                                "filename": incoming_media.get("filename"),
                                "mime_type": clean_mime_type(incoming_media.get("mime_type")) or None,
                                "voice": bool(incoming_media.get("voice")),
                                "caption": incoming_media.get("caption") or "",
                                "download_error": media_error,
                            }
                    message = {
                        "message_id": message_id,
                        "conversation_id": conversation["conversation_id"],
                        "wa_message_id": wa_id,
                        "direction": "inbound",
                        "type": message_type,
                        "body": body,
                        "media": media_doc,
                        "media_id": media_id,
                        "error": media_error,
                        "status": "received",
                        "created_at": received_at,
                        "updated_at": received_at,
                    }
                    await self.db.whatsapp_messages.insert_one(message)
                    otp_requested = is_otp_code_request(body)
                    needs_help = is_help_message(body) or otp_requested
                    await self.db.whatsapp_conversations.update_one(
                        {"conversation_id": conversation["conversation_id"]},
                        {
                            "$set": {
                                "status": "open",
                                "needs_help": bool(conversation.get("needs_help") or needs_help),
                                "last_inbound_at": received_at,
                                "window_expires_at": received_at + timedelta(hours=24),
                                "last_message_at": received_at,
                                "last_message_preview": body[:160],
                                "last_direction": "inbound",
                                "updated_at": received_at,
                            },
                            "$inc": {"unread_count": 1},
                        },
                    )
                    if is_stop_message(body):
                        await self.opt_out_phone(digits)
                    elif otp_requested:
                        try:
                            await self._auto_reply_otp_request(conversation, user_doc, digits, received_at)
                        except Exception as exc:
                            logger.warning("WhatsApp OTP auto-reply failed for +%s: %s", digits, exc)
                    if self.admin_alert:
                        try:
                            sender = (user_doc or {}).get("name") or contacts.get(digits) or f"+{digits}"
                            await self.admin_alert(
                                "whatsapp_reply",
                                f"Réponse WhatsApp : {sender}",
                                body[:300] or f"[{message_type}]",
                                dedupe_key=f"whatsapp-inbound:{wa_id or message_id}",
                                coalesce_key=f"whatsapp-conversation:{conversation['conversation_id']}",
                                severity="warning" if needs_help else "info",
                                metadata={"conversation_id": conversation["conversation_id"],
                                          "user_id": (user_doc or {}).get("user_id"),
                                          "needs_help": bool(needs_help)},
                            )
                        except Exception:
                            pass
                    counts["messages"] += 1
        return counts

    async def _auto_reply_otp_request(
        self,
        conversation: Dict[str, Any],
        user_doc: Optional[Dict[str, Any]],
        digits: str,
        now: datetime,
    ) -> None:
        settings = await self.get_settings()
        if not settings.get("enabled") or not self.is_configured():
            return
        if await self.db.whatsapp_customer_optouts.find_one({"_id": digits}, {"_id": 1}):
            return
        recent_auto = await self.db.whatsapp_messages.find_one(
            {
                "conversation_id": conversation["conversation_id"],
                "direction": "outbound",
                "sender_id": "system_otp_helper",
                "created_at": {"$gte": now - timedelta(minutes=3)},
            },
            {"_id": 1},
        )
        if recent_auto:
            return

        lang = (
            ((user_doc or {}).get("language") or "fr").strip().lower()[:2]
            if user_doc
            else "fr"
        )
        is_en = lang == "en"
        name = ((user_doc or {}).get("name") or "").strip()
        greeting = (f"Hello {name}" if name else "Hello") if is_en else (f"Bonjour {name}" if name else "Bonjour")

        if not user_doc:
            reply_text = (
                f"{greeting}, we could not find a Stockman Pro account matching +{digits}. "
                "Please check the phone number entered at signup (without repeating the country code) "
                "or reply HELP with your email address so our team can assist you."
                if is_en
                else f"{greeting}, nous n'avons pas trouvé de compte Stockman Pro associé exactement au +{digits}. "
                "Vérifiez le numéro saisi lors de votre inscription (sans répéter l'indicatif pays) "
                "ou répondez AIDE avec votre adresse e-mail et notre équipe vous aidera rapidement."
            )
        else:
            req_channel = (user_doc.get("required_verification") or "email").strip().lower()
            email_verified = bool(user_doc.get("is_email_verified"))
            phone_verified = bool(user_doc.get("is_phone_verified"))
            already_verified = (
                (req_channel == "phone" and phone_verified)
                or (req_channel == "email" and email_verified)
                or (req_channel == "none")
                or (email_verified and phone_verified)
            )
            email = (user_doc.get("email") or "").strip()
            if already_verified:
                reply_text = (
                    f"{greeting}, your Stockman Pro account is already verified. "
                    f"You can sign in directly in the Stockman app or on https://app.stockman.pro with {email or 'your email'}."
                    if is_en
                    else f"{greeting}, votre compte Stockman Pro est déjà vérifié. "
                    f"Vous pouvez vous connecter directement dans l'application Stockman ou sur https://app.stockman.pro avec {email or 'votre e-mail'}."
                )
            elif req_channel == "phone":
                reply_text = (
                    f"{greeting}, your SMS verification code is sent directly from the Stockman app (not via WhatsApp). "
                    f"Open Stockman, check that your number is +{digits}, and tap Resend code. "
                    "If the SMS still does not arrive, reply HELP here and our team will assist you."
                    if is_en
                    else f"{greeting}, votre code de vérification par SMS est envoyé directement depuis l'application Stockman (et non par WhatsApp). "
                    f"Ouvrez l'application, vérifiez que votre numéro est bien +{digits}, puis touchez « Renvoyer le code ». "
                    "Si le SMS n'arrive toujours pas, répondez AIDE ici et notre équipe vous aidera rapidement."
                )
            else:
                issued_otp = None
                if self.otp_code_issuer:
                    try:
                        issued_otp = await self.otp_code_issuer(user_doc)
                    except Exception as exc:
                        logger.warning("OTP issuer failed for WhatsApp auto-reply %s: %s", user_doc.get("user_id"), exc)
                if issued_otp:
                    reply_text = (
                        f"{greeting}, here is your Stockman Pro verification code: {issued_otp} (valid for 10 minutes). "
                        "Enter it in the Stockman app or on https://app.stockman.pro to activate your account."
                        if is_en
                        else f"{greeting}, voici votre code de vérification Stockman Pro : {issued_otp} (valable 10 minutes). "
                        "Saisissez-le dans l'application Stockman ou sur https://app.stockman.pro pour activer votre compte."
                    )
                else:
                    reply_text = (
                        f"{greeting}, your verification code is sent by email to {email or 'your signup email'} (please also check Spam/Junk). "
                        "You can tap Resend code in the app or reply HELP here for assistance."
                        if is_en
                        else f"{greeting}, votre code de vérification est envoyé par e-mail à {email or 'votre adresse d inscription'} (pensez à vérifier vos spams). "
                        "Vous pouvez toucher « Renvoyer le code » dans l'application ou répondre AIDE ici."
                    )

        await self.send_text(
            conversation["conversation_id"],
            reply_text,
            {"user_id": "system_otp_helper", "name": "Stockman Pro"},
        )

    async def retry_inbound_media(self, message_id: str) -> Dict[str, Any]:
        message = await self.db.whatsapp_messages.find_one({"message_id": message_id}, {"_id": 0})
        if not message:
            raise ValueError("Message introuvable")
        media = message.get("media") or {}
        wa_media_id = media.get("wa_media_id") or message.get("media_id")
        if media.get("storage_id"):
            return message
        if not wa_media_id:
            raise ValueError("Aucun média Meta à récupérer pour ce message.")
        content, downloaded_mime, _sha = await self._download_meta_media(str(wa_media_id))
        mime_type = clean_mime_type(media.get("mime_type")) or downloaded_mime
        message_type = message.get("type") or "document"
        allowed = MEDIA_MIME_TYPES.get(message_type) or {}
        if mime_type not in allowed:
            raise ValueError(f"Format média reçu non pris en charge : {mime_type or 'inconnu'}")
        if len(content) > allowed[mime_type]:
            raise ValueError("Média reçu trop volumineux pour ce format.")
        stored = await self._store_media(
            content,
            filename=media.get("filename") or f"{message_type}{MEDIA_EXTENSIONS.get(mime_type, '')}",
            mime_type=mime_type,
            direction="inbound",
            conversation_id=message.get("conversation_id"),
            message_id=message_id,
            wa_media_id=str(wa_media_id),
            voice=bool(media.get("voice")),
            caption=media.get("caption") or "",
        )
        await self.db.whatsapp_messages.update_one(
            {"message_id": message_id},
            {"$set": {"media": stored, "error": None, "updated_at": _now()}},
        )
        return {**message, "media": stored, "error": None}

    async def list_conversations(
        self, *, status: Optional[str] = None, limit: int = 100
    ) -> List[Dict[str, Any]]:
        query: Dict[str, Any] = {}
        if status and status != "all":
            query["status"] = status
        return await self.db.whatsapp_conversations.find(query, {"_id": 0}).sort(
            "last_message_at", -1
        ).limit(max(1, min(limit, 200))).to_list(max(1, min(limit, 200)))

    async def conversation_detail(self, conversation_id: str) -> Optional[Dict[str, Any]]:
        conversation = await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
        if not conversation:
            return None
        messages = await self.db.whatsapp_messages.find(
            {"conversation_id": conversation_id}, {"_id": 0}
        ).sort("created_at", 1).limit(300).to_list(300)
        window_expires_at = _parse_dt(conversation.get("window_expires_at"))
        user_doc = None
        if conversation.get("user_id"):
            user_doc = await self.db.users.find_one(
                {"user_id": conversation["user_id"]}, {"_id": 0}
            )
        if not user_doc:
            user_doc = {"name": conversation.get("profile_name") or "cher commerçant"}
        return {
            "conversation": conversation,
            "messages": messages,
            "window_open": bool(window_expires_at and window_expires_at > _now()),
            "reopen_templates": reopen_templates(user_doc),
        }

    async def update_conversation(
        self, conversation_id: str, updates: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        clean: Dict[str, Any] = {"updated_at": _now()}
        if updates.get("status") in {"open", "pending", "closed"}:
            clean["status"] = updates["status"]
            if updates["status"] == "closed":
                clean["needs_help"] = False
                clean["unread_count"] = 0
        if "notes" in updates:
            clean["notes"] = str(updates["notes"] or "")[:4000]
        if "assigned_to" in updates:
            clean["assigned_to"] = updates["assigned_to"]
        if updates.get("mark_read"):
            clean["unread_count"] = 0
        result = await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation_id}, {"$set": clean}
        )
        if not getattr(result, "matched_count", 1):
            return None
        return await self.db.whatsapp_conversations.find_one(
            {"conversation_id": conversation_id}, {"_id": 0}
        )
