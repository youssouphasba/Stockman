"""Relation commerçant ↔ fournisseur (bloc 2 Fournisseurs, Sénégal).

Fonctions pures : rattachement d'une fiche manuelle à un compte fournisseur
seulement après vérification de l'identifiant (email ou téléphone) et avec
le consentement du fournisseur, état d'invitation unique et textes de
notification des deux côtés. Aucun rattachement automatique sur un simple
email/téléphone saisi par un tiers : c'est la porte d'usurpation fermée ici.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

INVITATION_TTL_DAYS = 7

# États visibles de l'invitation, des deux côtés (mobile et web).
INVITATION_NONE = "none"
INVITATION_SENT = "sent"                      # envoyée, en attente
INVITATION_PENDING_VERIFICATION = "pending_verification"  # acceptée, compte à vérifier
INVITATION_ACCEPTED = "accepted"              # acceptée, fiche rattachée
INVITATION_EXPIRED = "expired"                # expirée, à renvoyer


def normalize_email(value: Any) -> str:
    return str(value or "").strip().lower()


def normalize_phone(value: Any) -> str:
    """Numéro comparable : chiffres seuls, indicatif Sénégal retiré.

    « +221 77 123 45 67 », « 00221771234567 » et « 771234567 » désignent le
    même abonné ; un numéro d'un autre pays garde son indicatif complet pour
    ne jamais confondre deux abonnés de pays différents.
    """
    digits = re.sub(r"\D", "", str(value or ""))
    if digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith("221") and len(digits) == 12:
        return digits[3:]
    return digits


def _as_aware(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def verified_identity_matches(fiche: Dict[str, Any], user_doc: Dict[str, Any]) -> bool:
    """La fiche désigne-t-elle ce compte fournisseur, identifiant vérifié ?

    L'email de la fiche ne compte que si le compte a vérifié cet email,
    le téléphone que si le compte a vérifié ce téléphone. Un compte créé
    avec l'email d'un autre fournisseur, sans vérification, ne correspond
    à rien : aucune fiche ne lui est proposée ni rattachée.
    """
    if not fiche or not user_doc or user_doc.get("role") != "supplier":
        return False
    fiche_email = normalize_email(fiche.get("email"))
    if fiche_email and user_doc.get("is_email_verified") \
            and fiche_email == normalize_email(user_doc.get("email")):
        return True
    fiche_phone = normalize_phone(fiche.get("phone"))
    if fiche_phone and user_doc.get("is_phone_verified") \
            and fiche_phone == normalize_phone(user_doc.get("phone")):
        return True
    return False


def account_is_verified(user_doc: Dict[str, Any]) -> bool:
    return bool(user_doc.get("is_email_verified") or user_doc.get("is_phone_verified"))


def invitation_state(fiche: Optional[Dict[str, Any]], now: Optional[datetime] = None) -> str:
    """État unique de l'invitation d'une fiche, dérivé de la fiche elle-même.

    Une fiche rattachée est « acceptée » quoi qu'il arrive ; une invitation
    envoyée dont la date limite est passée est « expirée » même si personne
    n'a rouvert l'écran entre-temps.
    """
    if not fiche:
        return INVITATION_NONE
    if fiche.get("linked_user_id"):
        return INVITATION_ACCEPTED
    status = str(fiche.get("invitation_status") or "")
    if status == INVITATION_PENDING_VERIFICATION:
        return INVITATION_PENDING_VERIFICATION
    if status == INVITATION_ACCEPTED:
        return INVITATION_ACCEPTED
    expires_at = _as_aware(fiche.get("invitation_expires_at"))
    has_invitation = bool(fiche.get("invitation_token")) or status == INVITATION_SENT \
        or bool(fiche.get("invitation_sent"))
    if not has_invitation:
        return INVITATION_NONE
    if status == INVITATION_EXPIRED:
        return INVITATION_EXPIRED
    if expires_at is not None and (now or datetime.now(timezone.utc)) > expires_at:
        return INVITATION_EXPIRED
    return INVITATION_SENT


def invitation_is_usable(fiche: Optional[Dict[str, Any]], now: Optional[datetime] = None) -> bool:
    return invitation_state(fiche, now) == INVITATION_SENT


# Notifications des deux côtés : commande, acceptation, expédition,
# livraison, message, facture (et rattachement). Textes en français clair,
# jamais le statut technique brut (« confirmed ») dans la notification.
def notification_copy(event: str, *, order_id: str = "", actor_name: str = "",
                      invoice_number: str = "") -> Tuple[str, str]:
    actor = (actor_name or "").strip()
    ref = f" {order_id}" if order_id else ""
    copies = {
        "order_created": (
            "Nouvelle commande fournisseur",
            f"{actor or 'Un commerçant'} vous a passé la commande{ref}. "
            "Ouvrez-la pour l'accepter ou la refuser."),
        "order_confirmed": (
            "Commande acceptée",
            f"{actor or 'Votre fournisseur'} a accepté votre commande{ref}."),
        "order_shipped": (
            "Commande expédiée",
            f"{actor or 'Votre fournisseur'} a expédié votre commande{ref}. "
            "Validez la réception à l'arrivée."),
        "order_delivered": (
            "Livraison confirmée",
            f"{actor or 'Le commerçant'} a confirmé la réception de la commande{ref}."),
        "order_cancelled_by_supplier": (
            "Commande refusée",
            f"{actor or 'Votre fournisseur'} a annulé votre commande{ref}."),
        "order_cancelled_by_merchant": (
            "Commande annulée",
            f"{actor or 'Le commerçant'} a annulé la commande{ref}."),
        "message_received": (
            "Nouveau message",
            f"{actor or 'Votre correspondant'} vous a envoyé un message."),
        "invoice_created": (
            "Nouvelle facture fournisseur",
            f"{actor or 'Votre fournisseur'} vous a envoyé la facture "
            f"{invoice_number or ref.strip()}.".strip()),
        "invoice_status": (
            "Facture mise à jour",
            f"La facture {invoice_number or ref.strip()} a changé de statut.".strip()),
        "supplier_linked": (
            "Fournisseur connecté",
            f"{actor or 'Votre fournisseur'} a accepté le rattachement : "
            "ses commandes arrivent maintenant dans son compte Stockman."),
        "payment_recorded": (
            "Paiement enregistré",
            f"{actor or 'Votre correspondant'} a enregistré un paiement sur la commande{ref}. "
            "Le reste dû est le même des deux côtés."),
        "credit_note_applied": (
            "Avoir utilisé",
            f"{actor or 'Le commerçant'} a utilisé un avoir sur la commande{ref}. "
            "Le reste dû est le même des deux côtés."),
        "price_change_proposed": (
            "Prix à renégocier",
            f"{actor or 'Votre correspondant'} propose un nouveau prix unitaire sur la commande{ref}. "
            "Acceptez ou refusez pour tracer l'accord."),
        "price_change_accepted": (
            "Nouveau prix accepté",
            f"{actor or 'Votre correspondant'} a accepté le nouveau prix unitaire de la commande{ref}."),
        "price_change_rejected": (
            "Nouveau prix refusé",
            f"{actor or 'Votre correspondant'} a refusé le nouveau prix unitaire de la commande{ref}."),
        "link_request": (
            "Demande de rattachement",
            f"{actor or 'Un commerçant'} vous a ajouté comme fournisseur. "
            "Acceptez le rattachement pour recevoir ses commandes."),
    }
    return copies.get(event, ("Stockman", "Vous avez une nouvelle notification."))
