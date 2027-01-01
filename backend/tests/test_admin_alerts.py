import asyncio, sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import admin_alerts


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *a):
        return self

    def limit(self, *a):
        return self

    async def to_list(self, *a):
        return self.rows


class Coll:
    def __init__(self, rows=None):
        self.rows = rows or []
        self.inserted = []

    async def find_one(self, *a, **k):
        return None

    def find(self, *a, **k):
        return Cursor(self.rows)

    async def count_documents(self, *a, **k):
        return 0

    async def insert_one(self, doc):
        self.inserted.append(doc)

    async def update_one(self, *a, **k):
        pass


class DB:
    def __init__(self, users=None, push_installations=None):
        self.app_settings = Coll()
        self.users = Coll(users)
        self.admin_alert_deliveries = Coll()
        if push_installations is not None:
            self.push_installations = Coll(push_installations)


class Notif:
    def __init__(self, alerts_email_from=None):
        self.alerts_email_from = alerts_email_from
        self.email_calls = 0
        self.recipients = None
        self.last_from_email = None
        self.push_tokens_sent = None

    async def send_email_notification(self, recipients, *a, **k):
        self.email_calls += 1
        self.recipients = recipients
        self.last_from_email = k.get("from_email")
        return self.email_calls >= 3

    async def send_push_notification(self, tokens, *a, **k):
        self.push_tokens_sent = list(tokens)
        return {"ok": True, "reason": None}


class PushFailNotif(Notif):
    async def send_push_notification(self, *a, **k):
        return {"ok": False, "reason": "no_token"}


class AdminAlertsTests(unittest.TestCase):
    def test_signup_fallback_and_retry(self):
        db = DB()
        notif = PushFailNotif()
        svc = admin_alerts.AdminAlertService(db, notif)

        async def run():
            orig = admin_alerts.asyncio.sleep
            admin_alerts.asyncio.sleep = lambda *_: orig(0)
            try:
                return await svc.notify("signup", "Nouvelle inscription", "Corps", dedupe_key="signup:test")
            finally:
                admin_alerts.asyncio.sleep = orig

        result = asyncio.run(run())
        self.assertEqual(result["status"], "sent")
        self.assertEqual(notif.recipients, ["contact@stockman.pro"])
        self.assertEqual(notif.email_calls, 3)
        doc = db.admin_alert_deliveries.inserted[0]
        self.assertTrue(doc["fallback_email_used"])
        self.assertEqual(doc["channels"]["email"]["attempts"], 3)

    def test_alerts_email_uses_dedicated_from_sender(self):
        db = DB(users=[{
            "user_id": "sa_1",
            "name": "Fondateur",
            "email": "founder@gmail.com",
            "role": "superadmin",
            "push_tokens": [],
        }])
        notif = PushFailNotif(alerts_email_from="Stockman Alertes <alertes@stockman.pro>")
        svc = admin_alerts.AdminAlertService(db, notif)

        async def run():
            orig = admin_alerts.asyncio.sleep
            admin_alerts.asyncio.sleep = lambda *_: orig(0)
            try:
                return await svc.notify("signup", "Nouvelle inscription", "Corps", dedupe_key="signup:from-test")
            finally:
                admin_alerts.asyncio.sleep = orig

        result = asyncio.run(run())
        self.assertEqual(result["status"], "sent")
        self.assertEqual(notif.last_from_email, "Stockman Alertes <alertes@stockman.pro>")
        self.assertEqual(result["channels"]["email"]["from_email"], "Stockman Alertes <alertes@stockman.pro>")

    def test_superadmin_receives_push_via_persistent_push_installations(self):
        db = DB(
            users=[{
                "user_id": "sa_1",
                "name": "Fondateur",
                "email": "founder@gmail.com",
                "role": "superadmin",
                "push_tokens": ["ExponentPushToken[old_token]"],
            }],
            push_installations=[
                {"expo_push_token": "ExponentPushToken[active_device_1]", "is_active": True, "ever_user_ids": ["sa_1"]},
                {"expo_push_token": "ExponentPushToken[old_token]", "is_active": True, "ever_user_ids": ["sa_1"]},
            ],
        )
        notif = Notif(alerts_email_from="Stockman Alertes <alertes@stockman.pro>")
        svc = admin_alerts.AdminAlertService(db, notif)

        async def run():
            orig = admin_alerts.asyncio.sleep
            admin_alerts.asyncio.sleep = lambda *_: orig(0)
            try:
                return await svc.notify("whatsapp_reply", "Réponse WhatsApp", "Bonjour", dedupe_key="wa:test")
            finally:
                admin_alerts.asyncio.sleep = orig

        result = asyncio.run(run())
        self.assertEqual(result["status"], "sent")
        self.assertEqual(notif.push_tokens_sent, [
            "ExponentPushToken[active_device_1]",
            "ExponentPushToken[old_token]",
        ])
        self.assertTrue(result["channels"]["push"]["ok"])
        self.assertEqual(result["channels"]["push"]["tokens"], 2)


if __name__ == "__main__":
    unittest.main()
