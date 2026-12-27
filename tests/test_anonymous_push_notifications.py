"""Tests garantissant que les rappels push d'inscription ne visent que les appareils sans aucun compte."""

from __future__ import annotations

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")

import server  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402


class AnonymousPushNotificationTests(unittest.IsolatedAsyncioTestCase):
    async def test_truly_anonymous_installation_receives_welcome_push_once_per_day(self):
        fake_db = FakeDatabase()
        now = datetime.now(timezone.utc)
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_new",
            "expo_push_token": "ExponentPushToken[new_device_1]",
            "platform": "android",
            "language": "fr",
            "country_code": "SN",
            "is_active": True,
            "created_at": now - timedelta(days=2),
            "updated_at": now - timedelta(hours=1),
        })

        sent = []

        async def fake_send_push(tokens, title, body, data):
            sent.append((list(tokens), title, body, dict(data)))
            return {"ok": True}

        with mock.patch.object(server, "db", fake_db), \
                mock.patch.object(server.notification_service, "send_push_notification", side_effect=fake_send_push):
            await server.send_anonymous_installation_system_notifications(now)
            await server.send_anonymous_installation_system_notifications(now)

        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][0], ["ExponentPushToken[new_device_1]"])
        self.assertIn("Bienvenue", sent[0][1])

    async def test_logout_preserves_ever_had_account_and_blocks_future_anonymous_pushes(self):
        fake_db = FakeDatabase()
        now = datetime.now(timezone.utc)
        tok = "ExponentPushToken[user_device_1]"
        user = server.User(
            user_id="u_existing",
            email="u@example.com",
            name="Moussa",
            role="shopkeeper",
            created_at=now - timedelta(days=30),
        )
        await fake_db.users.insert_one({"user_id": "u_existing", "push_tokens": [tok]})
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_user",
            "expo_push_token": tok,
            "platform": "android",
            "language": "fr",
            "is_active": True,
            "last_user_id": "u_existing",
            "user_ids": ["u_existing"],
            "created_at": now - timedelta(days=10),
            "updated_at": now,
        })

        sent = []

        async def fake_send_push(tokens, title, body, data):
            sent.append((list(tokens), title))
            return {"ok": True}

        with mock.patch.object(server, "db", fake_db), \
                mock.patch.object(server.notification_service, "send_push_notification", side_effect=fake_send_push):
            await server.unregister_push_device(server.PushDeviceToken(token=tok), user=user)
            inst = await fake_db.push_installations.find_one({"installation_id": "inst_user"}, {"_id": 0})
            self.assertTrue(inst["ever_had_account"])
            self.assertIn("u_existing", inst["ever_user_ids"])
            self.assertNotIn("last_user_id", inst)

            await server.send_anonymous_installation_system_notifications(now)
            admin_targets = await server._resolve_admin_push_installations("anonymous_installations")

        self.assertEqual(sent, [])
        self.assertEqual(admin_targets, [])

    async def test_stale_sibling_installation_is_excluded_and_self_healed(self):
        fake_db = FakeDatabase()
        now = datetime.now(timezone.utc)
        tok_user = "ExponentPushToken[shared_user_tok]"
        tok_sibling = "ExponentPushToken[shared_sibling_tok]"

        # Cas 1 : jeton présent sur db.users.push_tokens
        await fake_db.users.insert_one({"user_id": "u_tok", "push_tokens": [tok_user]})
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_stale_1",
            "expo_push_token": tok_user,
            "is_active": True,
            "created_at": now - timedelta(days=5),
            "updated_at": now - timedelta(hours=2),
        })

        # Cas 2 : ancienne installation anonyme partageant le jeton d'une installation liée à un compte
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_auth_sibling",
            "expo_push_token": tok_sibling,
            "is_active": True,
            "ever_had_account": True,
            "created_at": now - timedelta(days=3),
            "updated_at": now - timedelta(hours=3),
        })
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_stale_2",
            "expo_push_token": tok_sibling,
            "is_active": True,
            "created_at": now - timedelta(days=10),
            "updated_at": now - timedelta(hours=1),
        })

        with mock.patch.object(server, "db", fake_db):
            results = await server._find_anonymous_push_installations(limit=100)
            self.assertEqual(results, [])
            s1 = await fake_db.push_installations.find_one({"installation_id": "inst_stale_1"}, {"_id": 0})
            s2 = await fake_db.push_installations.find_one({"installation_id": "inst_stale_2"}, {"_id": 0})
            self.assertTrue(s1["ever_had_account"])
            self.assertTrue(s2["ever_had_account"])

    async def test_upsert_with_has_account_history_marks_all_sibling_docs(self):
        fake_db = FakeDatabase()
        now = datetime.now(timezone.utc)
        tok = "ExponentPushToken[history_tok]"
        await fake_db.push_installations.insert_one({
            "installation_id": "inst_old",
            "expo_push_token": tok,
            "is_active": True,
            "created_at": now - timedelta(days=7),
            "updated_at": now - timedelta(days=7),
        })
        reg = server.PushInstallationRegistration(
            installation_id="inst_reinstall",
            token=tok,
            platform="android",
            has_account_history=True,
        )
        with mock.patch.object(server, "db", fake_db):
            await server.upsert_push_installation(reg, user_id=None)
            old_doc = await fake_db.push_installations.find_one({"installation_id": "inst_old"}, {"_id": 0})
            new_doc = await fake_db.push_installations.find_one({"installation_id": "inst_reinstall"}, {"_id": 0})
            self.assertTrue(old_doc["ever_had_account"])
            self.assertTrue(new_doc["ever_had_account"])

    async def test_duplicate_anonymous_docs_for_same_token_only_send_once(self):
        fake_db = FakeDatabase()
        now = datetime.now(timezone.utc)
        tok = "ExponentPushToken[dup_anon_tok]"
        await fake_db.push_installations.insert_many([
            {
                "installation_id": "inst_a",
                "expo_push_token": tok,
                "language": "fr",
                "is_active": True,
                "created_at": now - timedelta(days=3),
                "updated_at": now - timedelta(hours=1),
            },
            {
                "installation_id": "inst_b",
                "expo_push_token": tok,
                "language": "fr",
                "is_active": True,
                "created_at": now - timedelta(days=2),
                "updated_at": now - timedelta(minutes=10),
            },
        ])
        sent = []

        async def fake_send_push(tokens, title, body, data):
            sent.append(list(tokens))
            return {"ok": True}

        with mock.patch.object(server, "db", fake_db), \
                mock.patch.object(server.notification_service, "send_push_notification", side_effect=fake_send_push):
            await server.send_anonymous_installation_system_notifications(now)

        self.assertEqual(sent, [[tok]])


if __name__ == "__main__":
    unittest.main()
