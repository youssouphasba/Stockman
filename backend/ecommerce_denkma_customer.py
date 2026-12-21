"""Suivi client des commandes livrées par Denkma (Sénégal).

Le client n'a pas besoin de compte ni de l'application Denkma pour suivre sa
commande : confirmation immédiate par e-mail si l'adresse est renseignée, lien
de suivi invité Stockman, lien et code de suivi Denkma dès qu'ils sont connus,
puis un message aux étapes utiles seulement (en route, disponible au relais,
livré, échec, annulé), sans doublon par étape et code de suivi.

WhatsApp n'est jamais promis à tort : l'envoi automatique exige le
consentement explicite du client au moment de la commande, l'interrupteur
WhatsApp Stockman ouvert, le numéro Meta configuré et les modèles utilitaires
approuvés par Meta. Sinon, la demande consentie est mise en file (repris quand
les modèles sont approuvés, abandonnée si elle est périmée) et le commerçant
garde un lien wa.me prêt à envoyer depuis son propre WhatsApp.
"""

import hashlib
import html
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Mapping, Optional
from urllib.parse import quote, urlsplit

logger = logging.getLogger(__name__)

DENKMA_ANDROID_URL = "https://play.google.com/store/apps/details?id=com.denkma.app"
DENKMA_IOS_URL = "https://apps.apple.com/fr/app/denkma/id6760837156"

WHATSAPP_CONSENT_TEXT_VERSION = "2026-12-21-v1"
WHATSAPP_CONSENT_TEXT = (
    "J'accepte de recevoir sur WhatsApp la confirmation et le suivi de livraison "
    "Denkma de cette commande. Je peux répondre STOP à tout moment."
)

# Étapes annoncées au client. « received » est la confirmation immédiate ;
# « preparing » n'est annoncé que lorsque le code ou le lien de suivi devient
# connu (sinon le client recevrait un message sans rien de nouveau).
STAGE_LABELS: Dict[str, Dict[str, str]] = {
    "received": {
        "label": "Commande reçue",
        "subject": "Votre commande est reçue",
        "intro": "Votre commande a bien été reçue par la boutique. La livraison sera assurée par Denkma.",
    },
    "preparing": {
        "label": "En préparation chez Denkma",
        "subject": "Votre colis Denkma est en préparation",
        "intro": "Votre colis est en préparation pour la livraison Denkma. Voici son suivi.",
    },
    "en_route": {
        "label": "En route",
        "subject": "Votre colis Denkma est en route",
        "intro": "Votre colis est en route avec Denkma.",
    },
    "available_relay": {
        "label": "Disponible au point relais",
        "subject": "Votre colis Denkma est disponible au point relais",
        "intro": "Votre colis est arrivé au point relais. Présentez-vous avec une pièce d'identité pour le retirer.",
    },
    "delivered": {
        "label": "Livré",
        "subject": "Votre commande a été livrée",
        "intro": "Votre colis a été livré par Denkma. Merci pour votre commande.",
    },
    "failed": {
        "label": "Livraison à reprendre",
        "subject": "La livraison de votre colis Denkma a rencontré un problème",
        "intro": "La livraison de votre colis n'a pas abouti pour le moment. La boutique et Denkma reprennent le suivi ; contactez la boutique si besoin.",
    },
    "cancelled": {
        "label": "Livraison annulée",
        "subject": "La livraison Denkma de votre commande est annulée",
        "intro": "La livraison Denkma de votre commande a été annulée. Contactez la boutique si vous attendez toujours votre colis ou si vous avez déjà payé.",
    },
}

_PARCEL_STAGES = {
    "delivered": "delivered",
    "available_at_relay": "available_relay",
    "at_destination_relay": "available_relay",
    "delivery_failed": "failed",
    "returned": "failed",
    "incident_reported": "failed",
    "disputed": "failed",
    "suspended": "failed",
    "expired": "failed",
    "cancelled": "cancelled",
    "in_transit": "en_route",
    "out_for_delivery": "en_route",
    "redirected_to_relay": "en_route",
    "dropped_at_origin_relay": "en_route",
    "created": "preparing",
}
_ORDER_STAGES = {
    "cancelled": "cancelled",
    "dispatching": "preparing",
    "dispatched": "preparing",
    "prepared": "preparing",
    "funded": "preparing",
    "ready_for_quote": "received",
    "awaiting_destination": "received",
    "draft": "received",
    "awaiting_funding": "received",
}

QUEUE_COLLECTION = "denkma_customer_notification_queue"
QUEUE_MAX_AGE = timedelta(hours=72)
NOTIFIED_FIELD = "denkma_customer_notified_keys"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _text(value: Any) -> str:
    return str(value or "").strip()


def delivery_of(order: Mapping[str, Any]) -> Dict[str, Any]:
    delivery = order.get("delivery")
    return dict(delivery) if isinstance(delivery, Mapping) else {}


def is_denkma(order: Mapping[str, Any]) -> bool:
    return delivery_of(order).get("provider") == "denkma"


def stage_of(order: Mapping[str, Any]) -> str:
    """Étape client déduite du statut réel Denkma, jamais devinée au-delà."""
    delivery = delivery_of(order)
    parcel = _text(delivery.get("parcel_status"))
    if parcel in _PARCEL_STAGES:
        # Un colis déjà parti ne devient pas « annulé » parce que la boutique
        # a annulé la commande dans Stockman : le statut du colis fait foi.
        return _PARCEL_STAGES[parcel]
    denkma_status = _text(delivery.get("denkma_status"))
    if denkma_status in _ORDER_STAGES:
        return _ORDER_STAGES[denkma_status]
    if _text(order.get("status")) in ("cancelled", "rejected"):
        return "cancelled"
    if _text(order.get("status")) == "delivered":
        return "delivered"
    return "received"


def safe_tracking_url(value: Any) -> Optional[str]:
    """Lien de suivi Denkma : https sur un domaine Denkma seulement.

    Le lien vient de l'API ou du webhook signé Denkma ; la restriction évite
    d'afficher ou d'envoyer un lien tiers si la réponse change de forme."""
    raw = _text(value)
    if not raw or len(raw) > 500:
        return None
    parts = urlsplit(raw)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password:
        return None
    if host != "denkma.com" and not host.endswith(".denkma.com"):
        return None
    return raw


def tracking_code_of(delivery: Mapping[str, Any]) -> Optional[str]:
    code = _text(delivery.get("tracking_code"))
    return code[:80] or None


def relay_of(delivery: Mapping[str, Any]) -> Optional[Dict[str, str]]:
    """Nom et adresse du relais, quelle que soit la forme renvoyée par Denkma."""
    relay: Dict[str, Any] = {}
    for key in ("relay", "relay_point", "destination_relay", "pickup_point"):
        if isinstance(delivery.get(key), Mapping):
            relay = dict(delivery[key])
            break
    name = _text(delivery.get("relay_name") or relay.get("name") or relay.get("relay_name"))
    address = _text(
        delivery.get("relay_address") or relay.get("address") or relay.get("relay_address")
        or " ".join(_text(relay.get(key)) for key in ("street", "postal_code", "city", "district")).strip()
    )
    if not name and not address:
        return None
    return {key: value for key, value in (("name", name), ("address", address)) if value}


def merchant_whatsapp_url(order: Mapping[str, Any]) -> Optional[str]:
    """Lien wa.me vers la boutique, si elle a publié son numéro WhatsApp."""
    delivery = delivery_of(order)
    digits = re.sub(r"\D", "", _text(delivery.get("merchant_whatsapp_phone")))
    if digits.startswith("00"):
        digits = digits[2:]
    if len(digits) == 9 and digits.startswith("7"):
        digits = "221" + digits
    if not 10 <= len(digits) <= 15:
        return None
    reference = _text(order.get("order_number") or order.get("order_id"))
    text = f"Bonjour, je vous écris au sujet de ma commande {reference} livrée par Denkma."
    return f"https://wa.me/{digits}?text={quote(text)}"


def public_tracking(order: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
    """Suivi assaini pour le client, sans compte ou dans « Mes commandes ».

    Ni code de collecte, ni session de destination, ni prix transporteur, ni
    coordonnées internes : seulement l'étape, le code et le lien de suivi, le
    relais et l'invitation à télécharger Denkma (facultative)."""
    delivery = delivery_of(order)
    if delivery.get("provider") != "denkma":
        return None
    stage = stage_of(order)
    updated = delivery.get("updated_at")
    return {
        "provider": "denkma",
        "stage": stage,
        "status_label": STAGE_LABELS[stage]["label"],
        "mode": delivery.get("mode"),
        "tracking_code": tracking_code_of(delivery),
        "tracking_url": safe_tracking_url(delivery.get("tracking_url")),
        "relay": relay_of(delivery),
        "merchant_whatsapp_url": merchant_whatsapp_url(order),
        "denkma_android_url": DENKMA_ANDROID_URL,
        "denkma_ios_url": DENKMA_IOS_URL,
        "updated_at": updated.isoformat() if isinstance(updated, datetime) else updated,
    }


def whatsapp_consent_snapshot(accepted: Any, phone: Any, *, now: Optional[datetime] = None) -> Optional[Dict[str, Any]]:
    """Preuve du consentement WhatsApp du client, ou None sans accord explicite."""
    if accepted is not True:
        return None
    digits = re.sub(r"\D", "", _text(phone))
    if digits.startswith("00"):
        digits = digits[2:]
    if len(digits) == 9 and digits[0] in "73":
        digits = "221" + digits
    if not ((len(digits) == 12 and digits.startswith("221")) or (len(digits) == 11 and digits.startswith("33"))):
        return None
    return {
        "accepted": True,
        "phone": f"+{digits}",
        "text": WHATSAPP_CONSENT_TEXT,
        "text_version": WHATSAPP_CONSENT_TEXT_VERSION,
        "accepted_at": now or _now(),
        "source": "storefront_checkout",
    }


def customer_whatsapp_link(order: Mapping[str, Any], *, guest_url: Optional[str] = None) -> Optional[str]:
    """Lien wa.me prêt pour le commerçant : il envoie depuis son propre
    WhatsApp, sans modèle Meta ni envoi automatique de Stockman."""
    digits = re.sub(r"\D", "", _text(order.get("customer_phone")))
    if digits.startswith("00"):
        digits = digits[2:]
    if len(digits) == 9 and digits[0] in "73":
        digits = "221" + digits
    if not 10 <= len(digits) <= 15:
        return None
    return f"https://wa.me/{digits}?text={quote(whatsapp_text(order, guest_url=guest_url))}"


def _tracking_lines(order: Mapping[str, Any], guest_url: Optional[str]) -> Dict[str, Optional[str]]:
    delivery = delivery_of(order)
    relay = relay_of(delivery) or {}
    relay_label = " — ".join(part for part in (relay.get("name"), relay.get("address")) if part) or None
    return {
        "code": tracking_code_of(delivery),
        "url": safe_tracking_url(delivery.get("tracking_url")),
        "guest_url": guest_url,
        "relay": relay_label,
    }


def whatsapp_text(order: Mapping[str, Any], *, store_name: Optional[str] = None,
                  guest_url: Optional[str] = None, stage: Optional[str] = None) -> str:
    stage = stage or stage_of(order)
    reference = _text(order.get("order_number") or order.get("order_id"))
    shop = _text(store_name) or "la boutique"
    lines = [f"Bonjour {_text(order.get('customer_name'))},".replace(" ,", ","),
             f"{STAGE_LABELS[stage]['intro']} Commande {reference} chez {shop}."]
    tracking = _tracking_lines(order, guest_url)
    if tracking["code"]:
        lines.append(f"Code de suivi Denkma : {tracking['code']}")
    if tracking["url"]:
        lines.append(f"Suivre mon colis sans application : {tracking['url']}")
    elif tracking["guest_url"]:
        lines.append(f"Suivre ma commande sans compte : {tracking['guest_url']}")
    if tracking["relay"] and delivery_of(order).get("mode") == "home_to_relay":
        lines.append(f"Point relais : {tracking['relay']}")
    lines.append(f"Vous pouvez aussi télécharger Denkma pour suivre vos colis : {DENKMA_ANDROID_URL} ou {DENKMA_IOS_URL}")
    return "\n".join(lines)


def email_content(order: Mapping[str, Any], *, store_name: Optional[str] = None,
                  guest_url: Optional[str] = None, stage: Optional[str] = None,
                  extra_html: str = "", extra_text: str = "") -> Dict[str, str]:
    stage = stage or stage_of(order)
    reference = _text(order.get("order_number") or order.get("order_id"))
    shop = _text(store_name) or "la boutique"
    tracking = _tracking_lines(order, guest_url)
    subject = f"{STAGE_LABELS[stage]['subject']} {reference}".strip()
    relay_html = relay_text = ""
    if tracking["relay"] and delivery_of(order).get("mode") == "home_to_relay":
        relay_html = f"<p>Point relais : <strong>{html.escape(tracking['relay'])}</strong></p>"
        relay_text = f"Point relais : {tracking['relay']}\n"
    code_html = f"<p>Code de suivi Denkma : <strong>{html.escape(tracking['code'])}</strong></p>" if tracking["code"] else ""
    code_text = f"Code de suivi Denkma : {tracking['code']}\n" if tracking["code"] else ""
    links_html = links_text = ""
    if tracking["url"]:
        links_html += f'<p><a href="{html.escape(tracking["url"], quote=True)}">Suivre mon colis Denkma</a> (sans application, sans compte).</p>'
        links_text += f"Suivre mon colis Denkma sans application : {tracking['url']}\n"
    if tracking["guest_url"]:
        links_html += f'<p><a href="{html.escape(tracking["guest_url"], quote=True)}">Suivre ma commande</a> (sans compte, gardez cet e-mail).</p>'
        links_text += f"Suivre ma commande sans compte : {tracking['guest_url']}\n"
    if not tracking["url"] and not tracking["guest_url"] and stage not in ("delivered", "cancelled"):
        links_html += "<p>Le lien de suivi Denkma vous sera envoyé dès qu'il sera connu.</p>"
        links_text += "Le lien de suivi Denkma vous sera envoyé dès qu'il sera connu.\n"
    merchant_url = merchant_whatsapp_url(order)
    merchant_html = merchant_text = ""
    if merchant_url:
        merchant_html = f'<p><a href="{html.escape(merchant_url, quote=True)}">Écrire à la boutique sur WhatsApp</a></p>'
        merchant_text = f"Écrire à la boutique sur WhatsApp : {merchant_url}\n"
    app_html = (
        "<p>Vous pouvez aussi télécharger l'application Denkma pour suivre vos colis : "
        f'<a href="{DENKMA_ANDROID_URL}">Google Play</a> · <a href="{DENKMA_IOS_URL}">App Store</a>. '
        "Elle n'est pas nécessaire pour suivre cette commande.</p>"
    )
    app_text = (
        "Vous pouvez aussi télécharger l'application Denkma pour suivre vos colis : "
        f"{DENKMA_ANDROID_URL} ou {DENKMA_IOS_URL}. Elle n'est pas nécessaire pour suivre cette commande.\n"
    )
    name = _text(order.get("customer_name"))
    html_body = (
        f"<p>Bonjour {html.escape(name)},</p>"
        f"<p>{html.escape(STAGE_LABELS[stage]['intro'])}</p>"
        f"<p>Commande <strong>{html.escape(reference)}</strong> chez {html.escape(shop)}.</p>"
        + extra_html + code_html + links_html + relay_html + merchant_html + app_html
    )
    text_body = (
        f"Bonjour {name},\n{STAGE_LABELS[stage]['intro']}\n"
        f"Commande {reference} chez {shop}.\n"
        + (extra_text + "\n" if extra_text else "")
        + code_text + links_text + relay_text + merchant_text + app_text
    )
    return {"subject": subject, "html": html_body, "text": text_body}


def _param(value: Any, fallback: str) -> str:
    """Paramètre de modèle Meta : une ligne, jamais vide."""
    cleaned = re.sub(r"\s+", " ", _text(value)).strip()
    return (cleaned or fallback)[:500]


def whatsapp_template_params(order: Mapping[str, Any], *, store_name: Optional[str] = None,
                             guest_url: Optional[str] = None, stage: Optional[str] = None) -> Dict[str, Any]:
    stage = stage or stage_of(order)
    tracking = _tracking_lines(order, guest_url)
    link = tracking["url"] or tracking["guest_url"] or "le lien de suivi arrivera dès que Denkma le fournira"
    scenario = "denkma_order_received" if stage == "received" else "denkma_delivery_update"
    return {
        "scenario": scenario,
        "params": [
            _param(order.get("customer_name"), "cher client"),
            _param(order.get("order_number") or order.get("order_id"), "votre commande"),
            _param(store_name, "la boutique"),
            _param(STAGE_LABELS[stage]["label"], "Suivi Denkma"),
            _param(tracking["code"], "à venir"),
            _param(link, "à venir"),
        ],
    }


class DenkmaCustomerNotifier:
    """Envoie confirmation et étapes au client, une fois par étape et code.

    Les clés d'anti-doublon vivent sur la commande (hors livraison, pour ne pas
    être écrasées par une sauvegarde de livraison) et sont réservées avant
    l'envoi : création, actualisation et webhook ne peuvent pas doubler un
    message. Un échec d'envoi libère la clé pour réessayer au prochain événement.
    """

    def __init__(self, db: Any, *, email_sender: Callable[..., Any],
                 whatsapp_sender: Optional[Callable[..., Any]] = None,
                 store_name_resolver: Optional[Callable[..., Any]] = None,
                 clock: Optional[Callable[[], datetime]] = None):
        self.db = db
        self.orders = db.ecommerce_orders
        self.queue = getattr(db, QUEUE_COLLECTION)
        self.email_sender = email_sender
        self.whatsapp_sender = whatsapp_sender
        self.store_name_resolver = store_name_resolver
        self.clock = clock or _now

    async def _store_name(self, order: Mapping[str, Any]) -> Optional[str]:
        if not self.store_name_resolver:
            return None
        try:
            value = self.store_name_resolver(order)
            if hasattr(value, "__await__"):
                value = await value
            return _text(value) or None
        except Exception:
            logger.warning("Denkma customer store name lookup failed for %s", order.get("order_id"))
            return None

    async def _claim(self, order_id: str, key: str) -> bool:
        result = await self.orders.update_one(
            {"order_id": order_id, NOTIFIED_FIELD: {"$nin": [key]}},
            {"$addToSet": {NOTIFIED_FIELD: key}},
        )
        return bool(getattr(result, "matched_count", 0))

    async def _release(self, order_id: str, key: str) -> None:
        await self.orders.update_one({"order_id": order_id}, {"$pull": {NOTIFIED_FIELD: key}})

    def _should_notify(self, order: Mapping[str, Any], stage: str) -> bool:
        if not is_denkma(order):
            return False
        if stage == "preparing":
            delivery = delivery_of(order)
            return bool(tracking_code_of(delivery) or safe_tracking_url(delivery.get("tracking_url")))
        return stage in STAGE_LABELS

    async def notify(self, order: Mapping[str, Any], *, stage: Optional[str] = None,
                     guest_url: Optional[str] = None, extra_html: str = "",
                     extra_text: str = "") -> Dict[str, Any]:
        stage = stage or stage_of(order)
        result: Dict[str, Any] = {"stage": stage, "email": "skipped", "whatsapp": "skipped"}
        if not self._should_notify(order, stage):
            result["reason"] = "stage_not_notified"
            return result
        order_id = _text(order.get("order_id"))
        code = tracking_code_of(delivery_of(order)) or ""
        store_name = await self._store_name(order)
        result["email"] = await self._notify_email(
            order, stage=stage, code=code, store_name=store_name,
            guest_url=guest_url, extra_html=extra_html, extra_text=extra_text)
        result["whatsapp"] = await self._notify_whatsapp(
            order, stage=stage, code=code, store_name=store_name, guest_url=guest_url)
        return result

    async def _notify_email(self, order: Mapping[str, Any], *, stage: str, code: str,
                            store_name: Optional[str], guest_url: Optional[str],
                            extra_html: str, extra_text: str) -> str:
        email = _text(order.get("customer_email")).lower()
        if not email or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            return "skipped_no_email"
        key = f"email:{stage}:{code}"
        if not await self._claim(_text(order.get("order_id")), key):
            return "skipped_duplicate"
        content = email_content(order, store_name=store_name, guest_url=guest_url,
                                stage=stage, extra_html=extra_html, extra_text=extra_text)
        try:
            sent = self.email_sender([email], content["subject"], content["html"],
                                     text_body=content["text"])
            if hasattr(sent, "__await__"):
                sent = await sent
            if not sent:
                raise RuntimeError("email_not_sent")
        except Exception as exc:
            logger.warning("Denkma customer email failed for %s: %s", order.get("order_id"), type(exc).__name__)
            await self._release(_text(order.get("order_id")), key)
            return "failed"
        return "sent"

    async def _notify_whatsapp(self, order: Mapping[str, Any], *, stage: str, code: str,
                               store_name: Optional[str], guest_url: Optional[str]) -> str:
        consent = order.get("whatsapp_tracking_consent")
        if not isinstance(consent, Mapping) or consent.get("accepted") is not True:
            return "skipped_no_consent"
        key = f"whatsapp:{stage}:{code}"
        if not await self._claim(_text(order.get("order_id")), key):
            return "skipped_duplicate"
        outcome = await self._send_whatsapp(order, stage=stage, code=code,
                                            store_name=store_name, guest_url=guest_url)
        status = _text(outcome.get("status"))
        if status == "sent":
            return "sent"
        if status == "queued":
            # La clé reste réservée : la file porte l'envoi, sans doublon.
            return "queued"
        # Refus définitif (STOP, numéro invalide) ou échec : libérer la clé,
        # sauf STOP qui ne doit jamais être retenté pour cette étape.
        if outcome.get("reason") not in ("opted_out", "no_consent_or_phone"):
            await self._release(_text(order.get("order_id")), key)
        return status or "failed"

    async def _send_whatsapp(self, order: Mapping[str, Any], *, stage: str, code: str,
                             store_name: Optional[str], guest_url: Optional[str],
                             queue_if_needed: bool = True) -> Dict[str, Any]:
        consent = order.get("whatsapp_tracking_consent") or {}
        template = whatsapp_template_params(order, store_name=store_name,
                                            guest_url=guest_url, stage=stage)
        payload = {
            "phone": consent.get("phone") or order.get("customer_phone"),
            "consent": dict(consent) if isinstance(consent, Mapping) else {},
            "scenario": template["scenario"],
            "milestone": f"{order.get('order_id')}:{stage}:{code}",
            "params": template["params"],
            "body_preview": whatsapp_text(order, store_name=store_name,
                                          guest_url=guest_url, stage=stage),
        }
        if self.whatsapp_sender is not None:
            try:
                outcome = self.whatsapp_sender(**payload)
                if hasattr(outcome, "__await__"):
                    outcome = await outcome
            except Exception as exc:
                logger.warning("Denkma customer WhatsApp failed for %s: %s",
                               order.get("order_id"), type(exc).__name__)
                outcome = {"status": "failed", "reason": "send_error"}
            outcome = dict(outcome) if isinstance(outcome, Mapping) else {"status": "failed"}
            if outcome.get("status") == "sent" or not queue_if_needed:
                return outcome
            if outcome.get("reason") in ("opted_out", "no_consent_or_phone", "unknown_scenario"):
                return outcome
            reason = _text(outcome.get("reason")) or "whatsapp_unavailable"
        else:
            reason = "whatsapp_unavailable"
        await self._enqueue(order, stage=stage, code=code, payload=payload, reason=reason)
        return {"status": "queued", "reason": reason}

    async def _enqueue(self, order: Mapping[str, Any], *, stage: str, code: str,
                       payload: Mapping[str, Any], reason: str) -> None:
        queue_id = hashlib.sha256(
            f"denkma-customer:{order.get('order_id')}:{stage}:{code}".encode("utf-8")).hexdigest()
        now = self.clock()
        doc = {
            "_id": queue_id,
            "order_id": order.get("order_id"),
            "account_id": order.get("account_id"),
            "stage": stage,
            "tracking_code": code or None,
            "phone": payload.get("phone"),
            "consent": payload.get("consent"),
            "scenario": payload.get("scenario"),
            "params": payload.get("params"),
            "body_preview": payload.get("body_preview"),
            "status": "queued",
            "reason": reason,
            "attempts": 0,
            "created_at": now,
            "updated_at": now,
            "expires_at": now + QUEUE_MAX_AGE,
        }
        try:
            await self.queue.insert_one(doc)
        except Exception:
            # Même étape et même code déjà en file : anti-doublon.
            await self.queue.update_one(
                {"_id": queue_id, "status": "queued"},
                {"$set": {"reason": reason, "updated_at": now}},
            )

    async def flush_queue(self, *, limit: int = 50) -> Dict[str, int]:
        """Reprend la file quand WhatsApp et les modèles sont disponibles.

        Une demande périmée ou dépassée par une étape plus récente est
        abandonnée plutôt qu'envoyée en retard au client."""
        counts = {"sent": 0, "queued": 0, "expired": 0, "superseded": 0, "failed": 0}
        rows = await self.queue.find({"status": "queued"}).limit(limit).to_list(limit)
        now = self.clock()
        for row in rows:
            queue_id = row.get("_id")
            created = row.get("created_at")
            expires = row.get("expires_at")
            if isinstance(expires, datetime) and expires.tzinfo is None:
                expires = expires.replace(tzinfo=timezone.utc)
            if (isinstance(expires, datetime) and expires <= now) or (
                    isinstance(created, datetime) and created.replace(tzinfo=created.tzinfo or timezone.utc) + QUEUE_MAX_AGE <= now):
                await self.queue.update_one({"_id": queue_id},
                                            {"$set": {"status": "expired", "updated_at": now},
                                             "$unset": {"params": "", "body_preview": "", "phone": ""}})
                counts["expired"] += 1
                continue
            order = await self.orders.find_one({"order_id": row.get("order_id")}, {"_id": 0})
            if not order or not is_denkma(order):
                await self.queue.update_one({"_id": queue_id},
                                            {"$set": {"status": "superseded", "updated_at": now},
                                             "$unset": {"params": "", "body_preview": "", "phone": ""}})
                counts["superseded"] += 1
                continue
            current_stage = stage_of(order)
            if current_stage != row.get("stage"):
                await self.queue.update_one({"_id": queue_id},
                                            {"$set": {"status": "superseded", "updated_at": now},
                                             "$unset": {"params": "", "body_preview": "", "phone": ""}})
                counts["superseded"] += 1
                continue
            store_name = await self._store_name(order)
            outcome = await self._send_whatsapp(
                order, stage=row.get("stage"), code=_text(row.get("tracking_code")),
                store_name=store_name, guest_url=None, queue_if_needed=False)
            status = _text(outcome.get("status"))
            if status == "sent":
                await self.queue.update_one({"_id": queue_id}, {"$set": {
                    "status": "sent", "sent_at": now, "updated_at": now,
                    "wa_message_id": outcome.get("wa_message_id")},
                    "$unset": {"params": "", "body_preview": "", "phone": ""}})
                counts["sent"] += 1
            elif status == "skipped" and outcome.get("reason") in (
                    "whatsapp_disabled", "whatsapp_not_configured", "templates_not_approved",
                    "daily_cap_reached", "per_user_daily_cap_reached"):
                await self.queue.update_one({"_id": queue_id}, {"$set": {
                    "reason": outcome.get("reason"), "updated_at": now},
                    "$inc": {"attempts": 1}})
                counts["queued"] += 1
            else:
                await self.queue.update_one({"_id": queue_id}, {"$set": {
                    "status": "failed", "reason": outcome.get("reason"), "updated_at": now},
                    "$inc": {"attempts": 1},
                    "$unset": {"params": "", "body_preview": "", "phone": ""}})
                # L'échec libère la clé : un prochain événement pourra réessayer.
                await self._release(_text(order.get("order_id")),
                                    f"whatsapp:{row.get('stage')}:{_text(row.get('tracking_code'))}")
                counts["failed"] += 1
        return counts
