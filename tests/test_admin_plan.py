import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import admin_access as aa  # noqa: E402
import admin_ops  # noqa: E402
from enterprise_access import build_effective_access_context, compute_subscription_access_policy  # noqa: E402

SERVER = Path(__file__).resolve().parents[1] / "backend" / "server.py"


class AdminPlanAccessTests(unittest.TestCase):
    def test_plan_change_is_superadmin_only(self):
        self.assertTrue(aa.can_access("superadmin", [], "/api/admin/users/u1/plan"))
        self.assertFalse(aa.can_access("admin", list(aa.SCOPES), "/api/admin/users/u1/plan"))
        self.assertFalse(aa.can_access("shopkeeper", [], "/api/admin/users/u1/plan"))

    def test_endpoint_and_journal_label_exist(self):
        source = SERVER.read_text(encoding="utf-8-sig")
        self.assertIn('@admin_router.put("/users/{user_id}/plan")', source)
        self.assertIn('"plan_source": "admin_manual"', source)
        self.assertEqual(
            admin_ops.ACTION_LABELS["PUT /admin/users/{user_id}/plan"],
            "Forfait du compte modifié",
        )


class AdminManualPlanPolicyTests(unittest.TestCase):
    def test_manual_plan_survives_expired_trial(self):
        past = datetime.now(timezone.utc) - timedelta(days=90)
        account = {
            "plan": "enterprise",
            "plan_source": "admin_manual",
            "subscription_status": "active",
            "subscription_provider": "none",
            "trial_ends_at": past,
        }
        policy = compute_subscription_access_policy(account)
        self.assertEqual(policy["subscription_access_phase"], "active")
        self.assertTrue(policy["can_write_data"])
        self.assertTrue(policy["can_use_advanced_features"])
        self.assertFalse(policy["requires_payment_attention"])

        context = build_effective_access_context({"user_id": "u1", "role": "shopkeeper"}, account)
        self.assertEqual(context["effective_plan"], "enterprise")

    def test_manual_plan_survives_old_paid_subscription_end(self):
        past = datetime.now(timezone.utc) - timedelta(days=90)
        account = {
            "plan": "pro",
            "plan_source": "admin_manual",
            "subscription_status": "active",
            "subscription_provider": "stripe",
            "subscription_end": past,
        }
        context = build_effective_access_context({"user_id": "u1", "role": "shopkeeper"}, account)
        self.assertEqual(context["effective_plan"], "pro")

    def test_without_manual_source_expired_trial_still_restricts(self):
        past = datetime.now(timezone.utc) - timedelta(days=90)
        account = {
            "plan": "enterprise",
            "subscription_status": "active",
            "subscription_provider": "none",
            "trial_ends_at": past,
        }
        context = build_effective_access_context({"user_id": "u1", "role": "shopkeeper"}, account)
        self.assertEqual(context["effective_plan"], "starter")


if __name__ == "__main__":
    unittest.main()
