"""WhatsApp Stockman Pro, sur le modèle technique de Denkma.

Numéro Stockman dédié, API WhatsApp Cloud de Meta en direct, modèles approuvés
hors fenêtre de 24 heures et réponses libres dans la fenêtre ouverte par le
commerçant. Aucun envoi d'activation sans consentement explicite, sans numéro
configuré et sans activation par le superadmin dans l'admin.

Les secrets restent côté serveur, dans les variables d'environnement :
WHATSAPP_STOCKMAN_PHONE_NUMBER_ID, WHATSAPP_STOCKMAN_ACCESS_TOKEN,
WHATSAPP_STOCKMAN_APP_SECRET et WHATSAPP_STOCKMAN_VERIFY_TOKEN.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import re
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import parse_qs, quote, urlparse

CONSENT_TEXT_VERSION = "2026-12-18-v1"
CONSENT_TEXT = (
    "J'accepte de recevoir sur WhatsApp les messages de Stockman Pro liés à mon "
    "compte et à l'aide au démarrage. Je peux répondre STOP à tout moment."
)

WELCOME_BODY = (
    "Bienvenue chez Stockman Pro. Nous vous accompagnons pour créer vos produits "
    "et gérer votre commerce avec précision. Touchez Commencer pour ajouter vos "
    "produits, ou répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
)

# Catalogue des modèles à faire approuver chez Meta. Le nom peut être remplacé
# par variable d'environnement si Meta impose un autre nom lors de l'approbation.
TEMPLATES: Dict[str, Dict[str, Any]] = {
    "welcome": {
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_WELCOME",
        "default_name": "stockman_bienvenue_v1",
        "category": "marketing",
        "language": "fr",
        "body": WELCOME_BODY,
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_welcome", "action": "import_text"},
        "params": [],
    },
    "verification_reminder": {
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
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_PRODUCTS",
        "default_name": "stockman_produits_v1",
        "category": "marketing",
        "language": "fr",
        "body": (
            "Bonjour {{1}}, votre boutique Stockman Pro est encore sans produits. "
            "Nous vous accompagnons pour créer vos produits et gérer votre commerce "
            "avec précision. Touchez Commencer pour ajouter vos produits les plus "
            "vendus, ou répondez AIDE et on vous guide pas à pas. Répondez STOP pour arrêter."
        ),
        "button_label": "Commencer",
        "deeplink_path": "products",
        "deeplink_params": {"source": "whatsapp_products", "action": "import_text"},
        "params": ["name"],
    },
    "first_sale_reminder": {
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
        "env": "WHATSAPP_STOCKMAN_TEMPLATE_FIRST_SALE_DONE",
        "default_name": "stockman_premiere_vente_faite_v1",
        "category": "utility",
        "language": "fr",
        "body": (
            "Bravo {{1}}, votre première vente est enregistrée dans Stockman Pro. "
            "Touchez Voir mes chiffres pour suivre vos ventes, votre stock et vos "
            "dettes. Répondez AIDE si vous avez une question, STOP pour arrêter."
        ),
        "button_label": "Voir mes chiffres",
        "deeplink_path": "dashboard",
        "deeplink_params": {"source": "whatsapp_first_sale_done"},
        "params": ["name"],
    },
    "support_reopen": {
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
}

MARKETING_SCENARIOS = {"welcome", "add_first_products", "first_sale_reminder"}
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


def normalize_phone(value: Optional[str]) -> Optional[str]:
    """Numéro international en chiffres, format attendu par Meta, sans plus."""
    if not value:
        return None
    cleaned = re.sub(r"[^\d+]", "", str(value).strip())
    if cleaned.startswith("00"):
        cleaned = cleaned[2:]
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) < 8 or len(digits) > 15:
        return None
    return digits


def phone_e164(value: Optional[str]) -> Optional[str]:
    digits = normalize_phone(value)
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


def template_name(scenario: str) -> str:
    spec = TEMPLATES[scenario]
    return (os.environ.get(spec["env"]) or spec["default_name"]).strip()


def template_catalog() -> List[Dict[str, Any]]:
    return [
        {
            "scenario": scenario,
            "name": template_name(scenario),
            "category": spec["category"],
            "language": spec["language"],
            "body": spec["body"],
            "button_label": spec["button_label"],
            "button_url_base": (
                "https://app.stockman.pro/api/open-app?t={{1}}"
                if spec["button_label"]
                else None
            ),
            "env_var": spec["env"],
        }
        for scenario, spec in TEMPLATES.items()
    ]


def verify_webhook_signature(raw_body: bytes, signature_header: Optional[str], app_secret: Optional[str]) -> bool:
    if not app_secret or not signature_header:
        return False
    expected = "sha256=" + hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


class WhatsAppWindowClosed(Exception):
    """Réponse libre impossible hors fenêtre de 24 heures."""


class WhatsAppStockmanService:
    def __init__(
        self,
        db,
        *,
        deeplink_builder: Optional[Callable[..., str]] = None,
        signed_link_builder: Optional[Callable[..., str]] = None,
        http_client_factory: Optional[Callable[..., Any]] = None,
    ):
        self.db = db
        self.deeplink_builder = deeplink_builder
        self.signed_link_builder = signed_link_builder
        self.http_client_factory = http_client_factory

    # --- configuration -------------------------------------------------
    def config(self) -> Dict[str, Any]:
        return {
            "phone_number_id": (os.environ.get("WHATSAPP_STOCKMAN_PHONE_NUMBER_ID") or "").strip(),
            "access_token": (os.environ.get("WHATSAPP_STOCKMAN_ACCESS_TOKEN") or "").strip(),
            "app_secret": (os.environ.get("WHATSAPP_STOCKMAN_APP_SECRET") or "").strip(),
            "verify_token": (os.environ.get("WHATSAPP_STOCKMAN_VERIFY_TOKEN") or "").strip(),
            "graph_version": (os.environ.get("WHATSAPP_STOCKMAN_GRAPH_VERSION") or "v21.0").strip(),
            "display_number": (os.environ.get("WHATSAPP_STOCKMAN_DISPLAY_NUMBER") or "").strip(),
        }

    def is_configured(self) -> bool:
        config = self.config()
        return bool(config["phone_number_id"] and config["access_token"])

    async def get_settings(self) -> Dict[str, Any]:
        doc = await self.db.whatsapp_settings.find_one({"_id": SETTINGS_ID}, {"_id": 0}) or {}
        return {
            "enabled": bool(doc.get("enabled", False)),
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
        return {
            **settings,
            "configured": self.is_configured(),
            "phone_number_id_configured": bool(config["phone_number_id"]),
            "access_token_configured": bool(config["access_token"]),
            "app_secret_configured": bool(config["app_secret"]),
            "verify_token_configured": bool(config["verify_token"]),
            "display_number": config["display_number"] or None,
            "webhook_path": "/api/webhooks/whatsapp-stockman",
            "templates": template_catalog(),
            "consent_text": CONSENT_TEXT,
            "consent_text_version": CONSENT_TEXT_VERSION,
            "counts": {
                "conversations": await self.db.whatsapp_conversations.count_documents({}),
                "unread": await self.db.whatsapp_conversations.count_documents(
                    {"unread_count": {"$gt": 0}}
                ),
                "sent_today": await self.db.whatsapp_deliveries.count_documents(
                    {"status": "sent", "sent_at": {"$gte": today}}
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
        digits = normalize_phone(phone or user_doc.get("phone"))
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
        return normalize_phone(consent.get("phone") or user_doc.get("phone"))

    # --- envoi ---------------------------------------------------------
    def _action_url(self, scenario: str) -> Optional[str]:
        spec = TEMPLATES[scenario]
        if not spec["button_label"] or not spec["deeplink_path"]:
            return None
        if self.deeplink_builder and self.signed_link_builder:
            deeplink = self.deeplink_builder(spec["deeplink_path"], spec["deeplink_params"])
            return self.signed_link_builder(deeplink, purpose=f"whatsapp_{scenario}")
        return None

    @staticmethod
    def _button_suffix(action_url: Optional[str]) -> Optional[str]:
        if not action_url:
            return None
        parsed = urlparse(action_url)
        token = (parse_qs(parsed.query).get("t") or [None])[0]
        return token or quote(action_url, safe="")

    def build_template_payload(
        self, digits: str, scenario: str, user_doc: Dict[str, Any]
    ) -> Dict[str, Any]:
        spec = TEMPLATES[scenario]
        components: List[Dict[str, Any]] = []
        params = []
        for key in spec["params"]:
            if key == "name":
                params.append({"type": "text", "text": (user_doc.get("name") or "cher commerçant")[:60]})
        if params:
            components.append({"type": "body", "parameters": params})
        suffix = self._button_suffix(self._action_url(scenario))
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

    async def _post_message(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        config = self.config()
        url = (
            f"https://graph.facebook.com/{config['graph_version']}/"
            f"{config['phone_number_id']}/messages"
        )
        headers = {
            "Authorization": f"Bearer {config['access_token']}",
            "Content-Type": "application/json",
        }
        if self.http_client_factory:
            client = self.http_client_factory(timeout=20.0)
        else:
            import httpx

            client = httpx.AsyncClient(timeout=20.0)
        async with client:
            response = await client.post(url, json=payload, headers=headers)
        try:
            data = response.json()
        except Exception:
            data = {"raw": getattr(response, "text", "")[:500]}
        if response.status_code >= 400:
            error = (data or {}).get("error") or {}
            raise RuntimeError(
                f"Meta WhatsApp {response.status_code}: "
                f"{error.get('code') or ''} {error.get('message') or data}".strip()
            )
        return data or {}

    async def send_template(
        self, user_doc: Dict[str, Any], scenario: str, milestone: str
    ) -> Dict[str, Any]:
        """Envoie un modèle une seule fois par scénario et jalon pour ce compte."""
        if scenario not in TEMPLATES:
            return {"status": "skipped", "reason": "unknown_scenario"}
        settings = await self.get_settings()
        if not settings["enabled"]:
            return {"status": "skipped", "reason": "whatsapp_disabled"}
        if not self.is_configured():
            return {"status": "skipped", "reason": "whatsapp_not_configured"}
        digits = self.consent_allows(user_doc)
        if not digits:
            return {"status": "skipped", "reason": "no_consent_or_phone"}
        now = _now()
        cap_reason = await self._caps_allow(settings, user_doc["user_id"], scenario, now)
        if cap_reason:
            return {"status": "skipped", "reason": cap_reason}

        delivery_id = hashlib.sha256(
            f"whatsapp:{scenario}:{milestone}:{user_doc['user_id']}".encode("utf-8")
        ).hexdigest()
        delivery = {
            "_id": delivery_id,
            "delivery_id": f"wa_{delivery_id[:12]}",
            "channel": "whatsapp",
            "scenario": scenario,
            "milestone": milestone,
            "category": TEMPLATES[scenario]["category"],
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
                return {"status": "skipped", "reason": "already_sent"}
            if existing and (_parse_dt(existing.get("created_at")) or now) >= now - timedelta(hours=24):
                return {"status": "skipped", "reason": "already_attempted"}
            await self.db.whatsapp_deliveries.update_one(
                {"_id": delivery_id},
                {"$set": {**delivery, "created_at": now}},
            )

        payload = self.build_template_payload(digits, scenario, user_doc)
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
            body=TEMPLATES[scenario]["body"],
            message_type="template",
            scenario=scenario,
            status="sent",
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
            "created_at": now,
            "updated_at": now,
        }
        await self.db.whatsapp_messages.insert_one(message)
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation["conversation_id"]},
            {
                "$set": {
                    "last_message_at": now,
                    "last_message_preview": body[:160],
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

    async def send_support_reopen(
        self, conversation_id: str, admin: Dict[str, Any]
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
        milestone = f"support_{int(_now().timestamp() // 86400)}"
        return await self.send_template(user_doc, "support_reopen", milestone)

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
            if normalize_phone(candidate.get("phone")) == digits:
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
                    await self.db.whatsapp_deliveries.update_one(
                        {"wa_message_id": wa_id},
                        {"$set": {"provider_status": status.get("status"), "updated_at": _now()}},
                    )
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
                    if message_type == "text":
                        body = (incoming.get("text") or {}).get("body") or ""
                    elif message_type == "button":
                        body = (incoming.get("button") or {}).get("text") or ""
                    elif message_type == "interactive":
                        interactive = incoming.get("interactive") or {}
                        reply = interactive.get("button_reply") or interactive.get("list_reply") or {}
                        body = reply.get("title") or reply.get("id") or ""
                    else:
                        media = incoming.get(message_type) or {}
                        media_id = media.get("id")
                        body = media.get("caption") or f"[{message_type}]"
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
                    message = {
                        "message_id": f"wam_{uuid.uuid4().hex[:12]}",
                        "conversation_id": conversation["conversation_id"],
                        "wa_message_id": wa_id,
                        "direction": "inbound",
                        "type": message_type,
                        "body": body,
                        "media_id": media_id,
                        "status": "received",
                        "created_at": received_at,
                        "updated_at": received_at,
                    }
                    await self.db.whatsapp_messages.insert_one(message)
                    needs_help = is_help_message(body)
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
                    counts["messages"] += 1
        return counts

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
        return {
            "conversation": conversation,
            "messages": messages,
            "window_open": bool(window_expires_at and window_expires_at > _now()),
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
