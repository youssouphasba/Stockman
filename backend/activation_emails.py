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
        "push_body": "Collez votre liste de produits : Stockman prépare votre catalogue. Nous vous accompagnons jusqu'à votre première vente.",
        "email_body": (
            "Votre compte est prêt, mais votre catalogue est encore vide. "
            "Commencez simplement : collez la liste de vos produits les plus vendus "
            "(nom, prix de vente et quantité approximative). Vous pourrez compléter "
            "les détails plus tard. Nous vous accompagnons pour créer vos produits et faire "
            "votre première vente : répondez simplement à cet e-mail avec le mot AIDE "
            "si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Importer mes produits",
    },
    "j3": {
        "email_subject": "Votre boutique Stockman est encore vide",
        "push_title": "Créez votre catalogue",
        "push_body": "Importez vos produits depuis une liste, sans tout saisir un par un. Nous vous accompagnons si besoin.",
        "email_body": (
            "Sans produits, Stockman ne peut ni encaisser vos ventes ni suivre votre stock. "
            "L'import texte transforme une liste existante, par exemple un message WhatsApp "
            "ou un tableau, en produits prêts à vérifier puis à enregistrer. "
            "Nous vous accompagnons pour créer vos produits et faire votre première vente : "
            "répondez simplement à cet e-mail avec le mot AIDE si vous voulez de l'aide pas à pas."
        ),
        "action_label": "Importer ma liste de produits",
    },
    "j7": {
        "email_subject": "Dernier rappel : mettez vos produits dans Stockman",
        "push_title": "Prêt à encaisser ?",
        "push_body": "Ajoutez vos produits les plus vendus et faites votre première vente. Nous vous accompagnons : répondez AIDE à notre e-mail.",
        "email_body": (
            "C'est notre dernier rappel pour vos produits. Ajoutez seulement vos articles "
            "les plus vendus pour commencer à encaisser, voir vos ruptures et connaître "
            "votre résultat du jour. Nous vous accompagnons pour créer vos produits et faire "
            "votre première vente : répondez simplement à cet e-mail avec le mot AIDE "
            "et l'équipe Stockman vous aidera pas à pas."
        ),
        "action_label": "Ajouter mes produits",
    },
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
