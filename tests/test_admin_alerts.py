import asyncio
import copy
import importlib.util
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("admin_alerts", ROOT / "backend" / "admin_alerts.py")
admin_alerts = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(admin_alerts)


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
                if op == "$nin" and value in expected:
                    return False
                if op == "$ne" and value == expected:
                    return False
        elif value != condition:
            return False
    return True


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction=1):
        self.docs.sort(key=lambda d: d.get(key) or datetime.min.replace(tzinfo=timezone.utc),
                       reverse=direction < 0)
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
        if "_id" in doc and any(d.get("_id") == doc["_id"] for d in self.docs):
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
        return sum(1 for d in self.docs if _matches(d, query))

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(copy.deepcopy(update.get("$set") or {}))
                return SimpleNamespace(matched_count=1, modified_count=1)
        if upsert:
            doc = {}
            doc.update(copy.deepcopy(update.get("$set") or {}))
            self.docs.append(doc)
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    async def create_index(self, *args, **kwargs):
        return "idx"


class FakeDb:
    def __init__(self):
        self.users = Collection()
        self.app_settings = Collection()
        self.admin_alert_deliveries = Collection()


class FakeNotifications:
    def __init__(self):
        self.pushes = []
        self.emails = []

    async def send_push_notification(self, tokens, title, body, data=None):
        self.pushes.append((list(tokens), title, body))
        return {"ok": True, "reason": None}

    async def send_email_notification(self, emails, subject, html_body, text_body=None):
        self.emails.append((list(emails), subject, text_body))
        return {"id": "email_1"}


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


class AdminAlertsTest(unittest.TestCase):
    def setUp(self):
        self.db = FakeDb()
        self.notifications = FakeNotifications()
        self.now = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
        self.service = admin_alerts.AdminAlertService(
            self.db, self.notifications, clock=lambda: self.now)
        run(self.db.users.insert_one({
            "user_id": "boss", "name": "Boss", "email": "boss@stockman.pro",
            "role": "superadmin", "admin_scopes": [], "push_tokens": ["ExponentPushToken[boss]"],
        }))
        run(self.db.users.insert_one({
            "user_id": "support1", "name": "Support", "email": "support@stockman.pro",
            "role": "admin", "admin_scopes": ["support"], "push_tokens": ["ExponentPushToken[support]"],
        }))
        run(self.db.users.insert_one({
            "user_id": "finance1", "name": "Finance", "email": "finance@stockman.pro",
            "role": "admin", "admin_scopes": ["finance"], "push_tokens": [],
        }))

    def test_default_recipients_by_scope_email_and_push(self):
        result = run(self.service.notify(
            "whatsapp_reply", "Réponse WhatsApp", "Bonjour",
            dedupe_key="wa:1", coalesce_key="conv:1"))
        self.assertEqual(result["status"], "sent")
        self.assertEqual(sorted(result["recipients"]),
                         ["boss@stockman.pro", "support@stockman.pro"])
        self.assertEqual(len(self.notifications.emails), 1)
        self.assertEqual(len(self.notifications.pushes), 1)
        self.assertEqual(sorted(self.notifications.pushes[0][0]),
                         ["ExponentPushToken[boss]", "ExponentPushToken[support]"])

    def test_duplicate_and_coalesce_and_event_disabled(self):
        run(self.service.notify("whatsapp_reply", "R", "a", dedupe_key="wa:1", coalesce_key="conv:1"))
        dup = run(self.service.notify("whatsapp_reply", "R", "a", dedupe_key="wa:1", coalesce_key="conv:1"))
        self.assertEqual(dup, {"status": "skipped", "reason": "duplicate"})
        grouped = run(self.service.notify("whatsapp_reply", "R", "b", dedupe_key="wa:2", coalesce_key="conv:1"))
        self.assertEqual(grouped["reason"], "coalesced")
        run(self.service.update_settings({"events": {"signup": False}}, {"user_id": "boss"}))
        off = run(self.service.notify("signup", "Inscription", "x", dedupe_key="signup:1"))
        self.assertEqual(off["reason"], "event_disabled")
        statuses = [d["status"] for d in self.db.admin_alert_deliveries.docs]
        self.assertEqual(statuses.count("sent"), 1)
        self.assertEqual(statuses.count("skipped"), 2)

    def test_recipient_routing_per_event_and_channel(self):
        run(self.service.update_settings({
            "recipients": [
                {"email": "boss@stockman.pro", "user_id": "boss", "name": "Boss",
                 "email_enabled": True, "push_enabled": False,
                 "events": {"signup": True, "whatsapp_reply": False}},
                {"email": "support@stockman.pro", "user_id": "support1", "name": "Support",
                 "email_enabled": False, "push_enabled": True,
                 "events": {"signup": False, "whatsapp_reply": True}},
                {"email": "externe@example.com", "email_enabled": True, "push_enabled": True,
                 "events": {"signup": True, "whatsapp_reply": True}},
            ],
        }, {"user_id": "boss"}))
        signup = run(self.service.notify("signup", "Inscription", "x", dedupe_key="signup:9"))
        self.assertEqual(sorted(signup["recipients"]), ["boss@stockman.pro", "externe@example.com"])
        self.assertEqual(self.notifications.pushes, [])
        reply = run(self.service.notify(
            "whatsapp_reply", "Réponse", "y", dedupe_key="wa:9", coalesce_key="conv:9"))
        self.assertEqual(reply["recipients"], ["externe@example.com"])
        self.assertEqual(self.notifications.pushes[0][0], ["ExponentPushToken[support]"])

    def test_no_recipient_journalised_failed(self):
        run(self.db.users.update_one({"user_id": "boss"}, {"$set": {"email": "", "push_tokens": []}}))
        self.db.users.docs = [d for d in self.db.users.docs if d["user_id"] == "boss"]
        result = run(self.service.notify("signup", "Inscription", "x", dedupe_key="signup:2"))
        self.assertEqual(result["status"], "failed")
        self.assertEqual(self.db.admin_alert_deliveries.docs[-1]["reason"], "all_channels_failed")

    def test_daily_digest_once(self):
        run(self.service.update_settings(
            {"daily_digest_enabled": True, "daily_digest_hour": 8}, {"user_id": "boss"}))
        run(self.service.notify("signup", "Inscription", "x", dedupe_key="signup:3"))
        first = run(self.service.maybe_send_daily_digest(self.now))
        self.assertEqual(first["status"], "sent")
        second = run(self.service.maybe_send_daily_digest(self.now + timedelta(hours=1)))
        self.assertEqual(second["reason"], "already_sent_today")
        self.assertTrue(any("Résumé quotidien" in subject for _, subject, _ in self.notifications.emails))

    def test_clean_settings_rejects_bad_emails(self):
        settings = admin_alerts.clean_settings({
            "recipients": [{"email": "pas-un-email"}, {"email": "OK@Example.com"}],
            "extra_recipient_emails": ["bad", "a@b.co"],
        })
        self.assertEqual([r["email"] for r in settings["recipients"]], ["ok@example.com"])
        self.assertEqual(settings["extra_recipient_emails"], ["a@b.co"])


if __name__ == "__main__":
    unittest.main()
