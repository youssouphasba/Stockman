import asyncio
import copy
import hashlib
import hmac
import importlib.util
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "whatsapp_stockman", ROOT / "backend" / "whatsapp_stockman.py"
)
whatsapp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(whatsapp)


def _get(doc, path):
    current = doc
    for part in path.split("."):
        if not isinstance(current, dict) or part not in current:
            return None
        current = current[part]
    return current


def _matches(doc, query):
    for key, condition in query.items():
        value = _get(doc, key)
        if isinstance(condition, dict):
            for op, expected in condition.items():
                if op == "$gt" and not (value is not None and value > expected):
                    return False
                if op == "$gte" and not (value is not None and value >= expected):
                    return False
                if op == "$in" and value not in expected:
                    return False
                if op == "$ne" and value == expected:
                    return False
                if op == "$exists" and (value is not None) != bool(expected):
                    return False
        elif condition is None:
            if value is not None:
                return False
        elif value != condition:
            return False
    return True


def _set(doc, path, value):
    parts = path.split(".")
    for part in parts[:-1]:
        doc = doc.setdefault(part, {})
    doc[parts[-1]] = copy.deepcopy(value)


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction=1):
        self.docs.sort(key=lambda doc: doc.get(key) or datetime.min.replace(tzinfo=timezone.utc), reverse=direction < 0)
        return self

    def limit(self, count):
        self.docs = self.docs[:count]
        return self

    async def to_list(self, length=None):
        return self.docs[:length] if length else self.docs


class Collection:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        if "_id" in doc and any(item.get("_id") == doc["_id"] for item in self.docs):
            raise RuntimeError("duplicate")
        self.docs.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id=doc.get("_id"))

    async def find_one(self, query, projection=None):
        for doc in self.docs:
            if _matches(doc, query):
                result = copy.deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    result.pop("_id", None)
                return result
        return None

    def find(self, query, projection=None):
        docs = []
        for doc in self.docs:
            if _matches(doc, query):
                result = copy.deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    result.pop("_id", None)
                docs.append(result)
        return Cursor(docs)

    async def count_documents(self, query):
        return sum(1 for doc in self.docs if _matches(doc, query))

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                for key, value in (update.get("$set") or {}).items():
                    _set(doc, key, value)
                for key, value in (update.get("$inc") or {}).items():
                    _set(doc, key, (_get(doc, key) or 0) + value)
                return SimpleNamespace(matched_count=1, modified_count=1)
        if upsert:
            doc = {}
            for key, value in query.items():
                if not isinstance(value, dict):
                    _set(doc, key, value)
            for key, value in (update.get("$set") or {}).items():
                _set(doc, key, value)
            self.docs.append(doc)
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=doc.get("_id"))
        return SimpleNamespace(matched_count=0, modified_count=0)


class FakeDb:
    def __init__(self):
        self.users = Collection()
        self.whatsapp_settings = Collection()
        self.whatsapp_deliveries = Collection()
        self.whatsapp_conversations = Collection()
        self.whatsapp_messages = Collection()
        self.whatsapp_consent_events = Collection()


class FakeResponse:
    status_code = 200

    def json(self):
        return {"messages": [{"id": "wamid.test"}]}


class FakeClient:
    calls = []

    def __init__(self, timeout=None):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json, headers):
        self.calls.append((url, json, headers))
        return FakeResponse()


ENV = {
    "WHATSAPP_STOCKMAN_PHONE_NUMBER_ID": "123456",
    "WHATSAPP_STOCKMAN_ACCESS_TOKEN": "token-test",
    "WHATSAPP_STOCKMAN_APP_SECRET": "secret-test",
    "WHATSAPP_STOCKMAN_VERIFY_TOKEN": "verify-test",
}


class WhatsAppStockmanTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = mock.patch.dict(os.environ, ENV)
        self.env.start()
        FakeClient.calls = []
        self.db = FakeDb()
        self.user = {
            "user_id": "user_1",
            "name": "Awa",
            "email": "awa@example.com",
            "phone": "+221771234567",
            "created_at": datetime.now(timezone.utc),
        }
        await self.db.users.insert_one(self.user)
        self.service = whatsapp.WhatsAppStockmanService(
            self.db,
            deeplink_builder=lambda path, params: f"stockman:///{path}?action={params.get('action', '')}",
            signed_link_builder=lambda deeplink, purpose: "https://app.stockman.pro/api/open-app?t=signed-token",
            http_client_factory=FakeClient,
        )

    async def asyncTearDown(self):
        self.env.stop()

    async def enable_and_consent(self):
        await self.service.update_settings({"enabled": True}, {"email": "admin@stockman.pro"})
        consent = await self.service.record_consent(
            self.user, accepted=True, source="mobile_register"
        )
        self.user["whatsapp_consent"] = consent

    async def test_no_send_without_admin_switch_or_consent(self):
        result = await self.service.send_template(self.user, "welcome", "account_verified")
        self.assertEqual(result["reason"], "whatsapp_disabled")
        await self.service.update_settings({"enabled": True}, {"email": "admin@stockman.pro"})
        result = await self.service.send_template(self.user, "welcome", "account_verified")
        self.assertEqual(result["reason"], "no_consent_or_phone")
        self.assertEqual(FakeClient.calls, [])

    async def test_welcome_exact_wording_deeplink_and_no_duplicate(self):
        await self.enable_and_consent()
        result = await self.service.send_template(self.user, "welcome", "account_verified")
        self.assertEqual(result["status"], "sent")
        payload = FakeClient.calls[0][1]
        self.assertEqual(payload["to"], "221771234567")
        self.assertEqual(payload["template"]["name"], "stockman_bienvenue_v1")
        button = payload["template"]["components"][0]
        self.assertEqual(button["parameters"][0]["text"], "signed-token")
        self.assertIn(
            "Nous vous accompagnons pour créer vos produits et gérer votre commerce avec précision",
            whatsapp.WELCOME_BODY,
        )
        again = await self.service.send_template(self.user, "welcome", "account_verified")
        self.assertEqual(again["reason"], "already_sent")
        self.assertEqual(len(FakeClient.calls), 1)

    async def test_marketing_cap_is_three(self):
        await self.enable_and_consent()
        await self.service.update_settings(
            {"per_user_daily_cap": 10, "marketing_cap_per_user": 3},
            {"email": "admin@stockman.pro"},
        )
        for scenario, milestone in (
            ("welcome", "account_verified"),
            ("add_first_products", "j1"),
            ("add_first_products", "j3"),
        ):
            self.assertEqual(
                (await self.service.send_template(self.user, scenario, milestone))["status"],
                "sent",
            )
        blocked = await self.service.send_template(
            self.user, "first_sale_reminder", "j1"
        )
        self.assertEqual(blocked["reason"], "marketing_cap_reached")

    async def test_webhook_help_stop_status_and_window_reply(self):
        await self.enable_and_consent()
        await self.service.send_template(self.user, "welcome", "account_verified")
        now = int(datetime.now(timezone.utc).timestamp())
        payload = {
            "entry": [{
                "changes": [{
                    "value": {
                        "contacts": [{"wa_id": "221771234567", "profile": {"name": "Awa"}}],
                        "messages": [{
                            "id": "wamid.in1",
                            "from": "221771234567",
                            "timestamp": str(now),
                            "type": "text",
                            "text": {"body": "AIDE"},
                        }],
                        "statuses": [{"id": "wamid.test", "status": "read"}],
                    }
                }]
            }]
        }
        counts = await self.service.process_webhook(payload)
        self.assertEqual(counts["messages"], 1)
        detail = await self.service.conversation_detail("wa_221771234567")
        self.assertTrue(detail["window_open"])
        self.assertTrue(detail["conversation"]["needs_help"])
        self.assertEqual(detail["conversation"]["unread_count"], 1)
        outbound = [m for m in detail["messages"] if m["direction"] == "outbound"][0]
        self.assertEqual(outbound["status"], "read")

        message = await self.service.send_text(
            "wa_221771234567", "Bonjour, on vous guide pas à pas.", {"user_id": "admin_1", "name": "Admin"}
        )
        self.assertEqual(message["status"], "sent")

        stop_payload = copy.deepcopy(payload)
        stop_payload["entry"][0]["changes"][0]["value"]["messages"] = [{
            "id": "wamid.in2",
            "from": "221771234567",
            "timestamp": str(now),
            "type": "text",
            "text": {"body": "STOP"},
        }]
        stop_payload["entry"][0]["changes"][0]["value"]["statuses"] = []
        await self.service.process_webhook(stop_payload)
        stored = await self.db.users.find_one({"user_id": "user_1"})
        self.assertFalse(stored["whatsapp_consent"]["accepted"])
        self.assertIsNotNone(stored["whatsapp_consent"]["opted_out_at"])

    async def test_free_reply_refused_after_24h(self):
        await self.enable_and_consent()
        conversation = await self.service._upsert_conversation("221771234567", user_doc=self.user)
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation["conversation_id"]},
            {"$set": {"window_expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}},
        )
        with self.assertRaises(whatsapp.WhatsAppWindowClosed):
            await self.service.send_text(
                conversation["conversation_id"], "Bonjour", {"user_id": "admin_1"}
            )

    def test_signature_and_templates_catalog(self):
        body = b'{"entry":[]}'
        signature = "sha256=" + hmac.new(b"secret-test", body, hashlib.sha256).hexdigest()
        self.assertTrue(whatsapp.verify_webhook_signature(body, signature, "secret-test"))
        self.assertFalse(whatsapp.verify_webhook_signature(body, "sha256=faux", "secret-test"))
        catalog = {item["scenario"]: item for item in whatsapp.template_catalog()}
        self.assertEqual(
            set(catalog),
            {"welcome", "verification_reminder", "add_first_products", "first_sale_reminder", "first_sale_done", "support_reopen"},
        )
        self.assertEqual(catalog["welcome"]["category"], "marketing")
        self.assertIn("api/open-app?t={{1}}", catalog["welcome"]["button_url_base"])


if __name__ == "__main__":
    unittest.main()


class WhatsAppWiringTests(unittest.TestCase):
    def setUp(self):
        self.server = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig")
        self.admin_access = (ROOT / "backend" / "admin_access.py").read_text(encoding="utf-8-sig")

    def test_routes_and_hooks_are_wired(self):
        for fragment in (
            '@api_router.get("/whatsapp/consent")',
            '@api_router.put("/whatsapp/consent")',
            '@api_router.get("/webhooks/whatsapp-stockman")',
            '@api_router.post("/webhooks/whatsapp-stockman")',
            '@admin_router.get("/whatsapp/status")',
            '@admin_router.put("/whatsapp/settings")',
            '@admin_router.get("/whatsapp/conversations")',
            'whatsapp_consent: bool = False',
            'send_welcome_whatsapp_once(dict(user_doc))',
            'send_activation_whatsapp(user_doc, target)',
            'schedule_first_sale_whatsapp(owner_id)',
        ):
            self.assertIn(fragment, self.server)

    def test_support_scope_conversations_superadmin_settings(self):
        self.assertIn('r"^/admin/whatsapp/settings$"', self.admin_access)
        self.assertIn('r"^/admin/whatsapp(/|$)"', self.admin_access)

    def test_consent_checkbox_is_unchecked_on_mobile_and_web(self):
        register = (ROOT / "frontend" / "app" / "(auth)" / "register.tsx").read_text(encoding="utf-8-sig")
        signup = (ROOT / "web-app" / "src" / "components" / "EnterpriseSignupModal.tsx").read_text(encoding="utf-8")
        self.assertIn("useState(false)", register)
        self.assertIn("whatsappConsent", register)
        self.assertIn("whatsapp_consent: whatsappConsent", signup)
        self.assertIn("STOP à tout moment", register)
        self.assertIn("STOP à tout moment", signup)
