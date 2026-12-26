"""Contenus et règles d'envoi des e-mails d'activation Stockman.

Ce module reste volontairement sans accès à la base de données : il contient
les textes, les expéditeurs et le calendrier e-mail/push afin que ces règles
soient testables sans démarrer tout le serveur.
"""

from __future__ import annotations

import html
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

CONTACT_EMAIL = "contact@stockman.pro"
BILLING_EMAIL = "billing@stockman.pro"


def contact_from_email() -> str:
    return (
        os.environ.get("RESEND_COMMUNICATION_FROM_EMAIL")
        or os.environ.get("RESEND_FROM_EMAIL")
        or f"Stockman <{CONTACT_EMAIL}>"
    )


def billing_from_email() -> str:
    return (
        os.environ.get("RESEND_BILLING_FROM_EMAIL")
        or os.environ.get("RESEND_FROM_EMAIL")
        or f"Stockman <{BILLING_EMAIL}>"
    )


PRODUCT_REMINDER_CONTENT: Dict[str, Dict[str, str]] = {
    "j1": {
        "email_subject": "Ajoutez vos premiers produits en quelques minutes",
        "push_title": "Vos produits vous attendent",
        "push_body": "Ajoutez vos produits en texte, par fichier CSV ou Excel, ou reprenez vos anciennes données. Nous vous accompagnons jusqu'à votre première vente.",
        "email_body": (
            "Votre compte est prêt, mais votre catalogue est encore vide. "
            "Ajoutez vos produits comme vous voulez : collez une liste en texte, "
            "importez un fichier CSV ou Excel, ou reprenez les données de votre ancien logiciel. "
            "Commencez par vos produits les plus vendus. Vous pourrez compléter "
            "les détails plus tard. Nous vous accompagnons pour créer vos produits et faire "
            "votre première vente : répondez simplement à cet e-mail avec le mot AIDE "
            "si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Importer mes produits",
    },
    "j3": {
        "email_subject": "Votre boutique Stockman est encore vide",
        "push_title": "Créez votre catalogue",
        "push_body": "Texte, fichier CSV ou Excel, ou reprise de vos anciennes données : ajoutez vos produits sans tout saisir un par un. Nous vous accompagnons si besoin.",
        "email_body": (
            "Sans produits, Stockman ne peut ni encaisser vos ventes ni suivre votre stock. "
            "Trois voies, au choix : collez une liste en texte, par exemple un message WhatsApp, "
            "importez un fichier CSV ou Excel, ou reprenez les données de votre ancien logiciel. "
            "Stockman prépare vos produits, vous vérifiez, puis vous enregistrez. "
            "Nous vous accompagnons pour créer vos produits et faire votre première vente : "
            "répondez simplement à cet e-mail avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Ajouter mes produits",
    },
    "j7": {
        "email_subject": "Dernier rappel : mettez vos produits dans Stockman",
        "push_title": "Prêt à encaisser ?",
        "push_body": "Ajoutez vos produits les plus vendus et faites votre première vente. Nous vous accompagnons : répondez AIDE à notre e-mail.",
        "email_body": (
            "C'est notre dernier rappel pour vos produits. Collez une liste en texte, importez "
            "un fichier CSV ou Excel, ou reprenez les données de votre ancien logiciel. "
            "Ajoutez seulement vos articles les plus vendus pour commencer à encaisser, voir vos ruptures et connaître "
            "votre résultat du jour. Nous vous accompagnons pour créer vos produits et faire "
            "votre première vente : répondez simplement à cet e-mail avec le mot AIDE "
            "et l'équipe Stockman vous aidera pas à pas."
        ),
        "action_label": "Ajouter mes produits",
    },
}


RESTAURANT_SECTORS = {"restaurant", "fast_food", "traiteur"}
RESTAURANT_ALIASES = {
    "resto", "fast food", "fast-food", "fastfood", "snack", "dibiterie",
    "sandwicherie", "pizzeria", "burger", "tacos", "food truck", "food-truck",
    "food_truck", "foodtruck", "maquis", "gargote", "cafe", "café", "bar",
    "brasserie", "cantine", "grillade", "rotisserie", "rôtisserie", "catering",
    "événementiel",
}
BAKERY_ALIASES = {"boulangerie", "boulanger", "patisserie", "pâtisserie", "confiserie"}


def business_profile(user_doc: Optional[Dict[str, Any]] = None, account_doc: Optional[Dict[str, Any]] = None) -> str:
    """Profil de vocabulaire et de déclenchement selon le type de commerce.

    Le compte fait foi, puis l'utilisateur. Un rôle fournisseur n'entre pas
    dans l'activation commerçant : ses messages métier sont séparés.
    """
    user_doc = user_doc or {}
    account_doc = account_doc or {}
    if str(user_doc.get("role") or "").strip().lower() == "supplier":
        return "supplier"
    raw = str(account_doc.get("business_type") or user_doc.get("business_type") or "").strip().lower()
    if raw in RESTAURANT_SECTORS or raw in RESTAURANT_ALIASES:
        return "restaurant"
    if raw in BAKERY_ALIASES:
        return "bakery"
    if raw in {"", "autre"}:
        return "generic"
    return "shop"


def profile_labels(profile: str) -> Dict[str, str]:
    if profile == "restaurant":
        return {
            "catalog": "carte",
            "items": "plats et boissons",
            "first_action": "première commande",
            "establishment": "restaurant",
            "access": "votre carte, vos commandes et vos chiffres",
        }
    if profile == "bakery":
        return {
            "catalog": "vitrine",
            "items": "pains, pâtisseries et articles de vitrine",
            "first_action": "première vente",
            "establishment": "boulangerie",
            "access": "votre vitrine, vos ventes et vos clients",
        }
    if profile == "generic":
        return {
            "catalog": "catalogue",
            "items": "articles",
            "first_action": "première vente",
            "establishment": "activité",
            "access": "votre catalogue, vos ventes et vos clients",
        }
    return {
        "catalog": "catalogue",
        "items": "produits",
        "first_action": "première vente",
        "establishment": "boutique",
        "access": "vos produits, vos ventes et vos clients",
    }


RESTAURANT_CATALOG_REMINDER_CONTENT: Dict[str, Dict[str, str]] = {
    "j1": {
        "email_subject": "Créez la carte de votre restaurant",
        "push_title": "Votre carte vous attend",
        "push_body": "Ajoutez vos plats et boissons pour prendre votre première commande. Nous vous accompagnons si besoin.",
        "email_body": (
            "Votre compte est prêt, mais la carte de votre restaurant est encore vide. "
            "Commencez par vos plats et boissons les plus demandés, avec leur prix. "
            "Vous pourrez ajouter les recettes, ingrédients et détails plus tard. "
            "Nous vous accompagnons pour créer votre carte et prendre votre première commande : "
            "répondez simplement à cet e-mail avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Créer ma carte",
    },
    "j3": {
        "email_subject": "Votre carte Stockman est encore vide",
        "push_title": "Créez votre carte",
        "push_body": "Ajoutez vos plats et boissons pour ouvrir le service dans Stockman. Nous vous accompagnons si besoin.",
        "email_body": (
            "Sans plats ni boissons à la carte, Stockman ne peut ni prendre vos commandes "
            "ni les envoyer en cuisine. Ajoutez d'abord les articles que vous servez le plus souvent. "
            "Nous vous accompagnons pour créer votre carte et prendre votre première commande : "
            "répondez simplement à cet e-mail avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Ajouter mes plats",
    },
    "j7": {
        "email_subject": "Dernier rappel : mettez votre carte dans Stockman",
        "push_title": "Prêt pour le service ?",
        "push_body": "Ajoutez vos plats et boissons, puis prenez votre première commande. Nous vous accompagnons si besoin.",
        "email_body": (
            "C'est notre dernier rappel pour votre carte. Ajoutez seulement vos plats et boissons "
            "les plus demandés pour prendre vos commandes, suivre le service et connaître votre résultat du jour. "
            "Nous vous accompagnons pour créer votre carte et prendre votre première commande : "
            "répondez simplement à cet e-mail avec le mot AIDE et l'équipe Stockman vous aidera pas à pas."
        ),
        "action_label": "Créer ma carte",
    },
}

BAKERY_CATALOG_REMINDER_CONTENT: Dict[str, Dict[str, str]] = {
    "j1": {
        "email_subject": "Créez la vitrine de votre boulangerie",
        "push_title": "Votre vitrine vous attend",
        "push_body": "Ajoutez vos pains et pâtisseries en texte, par fichier CSV ou Excel, ou reprenez vos anciennes données.",
        "email_body": (
            "Votre compte est prêt, mais votre vitrine est encore vide. Ajoutez vos articles comme "
            "vous voulez : collez une liste en texte, importez un fichier CSV ou Excel, ou reprenez "
            "les données de votre ancien logiciel. Commencez par vos pains, pâtisseries et articles "
            "les plus vendus, avec leur prix. Vous pourrez compléter les recettes "
            "et ingrédients plus tard. Nous vous accompagnons pour créer votre vitrine et faire votre "
            "première vente : répondez simplement à cet e-mail avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Importer ma vitrine",
    },
    "j3": {
        "email_subject": "Votre vitrine Stockman est encore vide",
        "push_title": "Créez votre vitrine",
        "push_body": "Texte, fichier CSV ou Excel, ou reprise de vos anciennes données : créez votre vitrine sans tout saisir un par un. Nous vous accompagnons si besoin.",
        "email_body": (
            "Sans articles en vitrine, Stockman ne peut ni encaisser vos ventes ni suivre vos fournées. "
            "Collez une liste en texte, importez un fichier CSV ou Excel, ou reprenez les données "
            "de votre ancien logiciel. Nous vous accompagnons "
            "pour créer votre vitrine et faire votre première vente : répondez simplement à cet e-mail "
            "avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Ajouter mes articles",
    },
    "j7": {
        "email_subject": "Dernier rappel : mettez votre vitrine dans Stockman",
        "push_title": "Prêt à encaisser ?",
        "push_body": "Ajoutez vos pains et pâtisseries les plus vendus et faites votre première vente. Nous vous accompagnons si besoin.",
        "email_body": (
            "C'est notre dernier rappel pour votre vitrine. Collez une liste en texte, importez un "
            "fichier CSV ou Excel, ou reprenez les données de votre ancien logiciel. Ajoutez seulement vos articles les plus vendus "
            "pour encaisser, suivre vos fournées et connaître votre résultat du jour. Nous vous accompagnons "
            "pour créer votre vitrine et faire votre première vente : répondez simplement à cet e-mail avec "
            "le mot AIDE et l'équipe Stockman vous aidera pas à pas."
        ),
        "action_label": "Ajouter mes articles",
    },
}


def catalog_reminder_content(profile: str, milestone: str) -> Dict[str, str]:
    if profile == "restaurant":
        return dict(RESTAURANT_CATALOG_REMINDER_CONTENT[milestone])
    if profile == "bakery":
        return dict(BAKERY_CATALOG_REMINDER_CONTENT[milestone])
    content = dict(PRODUCT_REMINDER_CONTENT[milestone])
    if profile == "generic":
        content = {
            key: value.replace("produits", "articles").replace("boutique", "activité")
            for key, value in content.items()
        }
    return content


def welcome_content(profile: str) -> Dict[str, str]:
    if profile == "restaurant":
        return {
            "email_subject": "Bienvenue sur Stockman : créez votre carte",
            "email_body": (
                "Votre compte Stockman est prêt. Commencez par une seule action : ajoutez les plats "
                "et boissons les plus demandés de votre carte, avec leur prix. Vous pourrez compléter "
                "les recettes et ingrédients plus tard, puis prendre votre première commande. "
                "Nous vous accompagnons pour créer votre carte et prendre votre première commande : "
                "répondez simplement à cet e-mail avec le mot AIDE et l'équipe Stockman vous aidera pas à pas."
            ),
            "action_label": "Créer ma carte",
        }
    if profile == "bakery":
        return {
            "email_subject": "Bienvenue sur Stockman : créez votre vitrine",
            "email_body": (
                "Votre compte Stockman est prêt. Pour commencer, ajoutez vos pains, pâtisseries et "
                "articles comme vous voulez : collez une liste en texte, importez un fichier CSV ou "
                "Excel, ou reprenez les données de votre ancien logiciel. Stockman prépare votre vitrine, vous vérifiez, "
                "puis vous pourrez enregistrer votre première vente. Nous vous accompagnons pour créer votre "
                "vitrine et faire votre première vente : répondez simplement à cet e-mail avec le mot AIDE "
                "et l'équipe Stockman vous aidera pas à pas."
            ),
            "action_label": "Importer ma vitrine",
        }
    labels = profile_labels(profile)
    return {
        "email_subject": f"Bienvenue sur Stockman : ajoutez vos {labels['items']}",
        "email_body": (
            f"Votre compte Stockman est prêt. Pour commencer, ajoutez vos {labels['items']} comme "
            "vous voulez : collez une liste en texte, importez un fichier CSV ou Excel, ou reprenez "
            f"les données de votre ancien logiciel. Stockman prépare votre {labels['catalog']}, vous vérifiez, "
            f"puis vous pourrez enregistrer votre {labels['first_action']}. Nous vous accompagnons pour créer "
            f"vos {labels['items']} et faire votre {labels['first_action']} : répondez simplement à cet e-mail "
            "avec le mot AIDE et l'équipe Stockman vous aidera pas à pas."
        ),
        "action_label": f"Importer mes {labels['items']}",
    }


def milestone_days(milestone: str) -> int:
    return {"h1": 0, "j1": 1, "j3": 3, "j7": 7, "j21": 21, "j35": 35}.get(milestone, 0)


def channel_due_times(anchor: datetime, milestone: str) -> Dict[str, datetime]:
    """E-mail au jalon, push 24 h plus tard : jamais les deux en même temps."""
    if anchor.tzinfo is None:
        anchor = anchor.replace(tzinfo=timezone.utc)
    if milestone == "h1":
        email_due = anchor + timedelta(hours=1)
    else:
        email_due = anchor + timedelta(days=milestone_days(milestone))
    return {"email_due_at": email_due, "push_due_at": email_due + timedelta(hours=24)}


def channel_is_due(target: Dict[str, Any], channel: str, now: datetime) -> bool:
    due = target.get(f"{channel}_due_at")
    if not isinstance(due, datetime):
        return True
    if due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now >= due


def format_french_date(value: Optional[datetime]) -> Optional[str]:
    if not isinstance(value, datetime):
        return None
    months = (
        "janvier", "février", "mars", "avril", "mai", "juin",
        "juillet", "août", "septembre", "octobre", "novembre", "décembre",
    )
    return f"{value.day} {months[value.month - 1]} {value.year}"


def build_activation_email_html(
    name: str,
    body: str,
    action_url: str,
    unsubscribe_url: str,
    reason: str,
    *,
    action_label: str = "Ouvrir dans Stockman",
    web_url: Optional[str] = None,
) -> str:
    safe_name = html.escape((name or "cher utilisateur").strip())
    safe_body = html.escape(body).replace("\n", "<br>")
    web_link = ""
    if web_url:
        web_link = (
            f'<br><br><a href="{html.escape(web_url, quote=True)}" '
            'style="color:#0f172a;font-weight:700;">Ouvrir Stockman sur le web</a>'
        )
    return f"""Bonjour {safe_name},<br><br>
{safe_body}<br><br>
<a href="{html.escape(action_url, quote=True)}" style="background:#0f172a;color:white;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block;">{html.escape(action_label)}</a>{web_link}<br><br>
Besoin d'accompagnement ? Répondez à cet e-mail avec le mot AIDE, l'équipe Stockman vous aidera pas à pas.<br><br>
À bientôt,<br>L'équipe Stockman.<br><br>
<span style="color:#64748b;font-size:12px;">{html.escape(reason)} <a href="{html.escape(unsubscribe_url, quote=True)}" style="color:#64748b;">Ne plus recevoir ces conseils par e-mail</a></span>"""


def build_activation_email_text(
    body: str,
    action_url: str,
    unsubscribe_url: str,
    reason: str,
    name: Optional[str] = None,
    *,
    action_label: str = "Ouvrir dans Stockman",
    web_url: Optional[str] = None,
) -> str:
    lines = []
    if name:
        lines.append(f"Bonjour {name},")
        lines.append("")
    lines.extend([body, "", f"{action_label} : {action_url}"])
    if web_url:
        lines.append(f"Ouvrir Stockman sur le web : {web_url}")
    lines.extend([
        "",
        "Besoin d'accompagnement ? Répondez à cet e-mail avec le mot AIDE, l'équipe Stockman vous aidera pas à pas.",
        "",
        "À bientôt,",
        "L'équipe Stockman.",
        "",
        f"{reason} Ne plus recevoir ces conseils par e-mail : {unsubscribe_url}",
    ])
    return "\n".join(lines)
