import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import admin_activation_stats as stats


NOW = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)


def user(user_id, days_ago, *, verified=True, country="SN", plan="starter", surface="mobile"):
    created = NOW - timedelta(days=days_ago)
    return {
        "user_id": user_id,
        "role": "shopkeeper",
        "name": user_id,
        "email": f"{user_id}@example.com",
        "created_at": created,
        "verification_completed_at": created + timedelta(hours=2) if verified else None,
        "is_email_verified": verified,
        "country_code": country,
        "plan": plan,
        "signup_surface": surface,
    }


class ActivationReportTests(unittest.TestCase):
    def report(self):
        users = [
            user("u1", 20),
            user("u2", 18),
            user("u3", 16, verified=False),
            user("u4", 3),
            {**user("demo", 10), "is_demo": True},
        ]
        accounts = [
            {"account_id": "a1", "owner_user_id": "u1", "country_code": "SN", "plan": "starter"},
            {"account_id": "a2", "owner_user_id": "u2", "country_code": "SN", "plan": "pro"},
        ]
        products = []
        for index in range(10):
            products.append({"user_id": "u1", "created_at": NOW - timedelta(days=19) + timedelta(hours=index)})
        for index in range(3):
            products.append({"user_id": "u2", "created_at": NOW - timedelta(days=17) + timedelta(hours=index)})
        products.append({"user_id": "u1", "created_at": NOW, "onboarding_demo": True})
        sales = [{"user_id": "u1", "status": "completed", "created_at": NOW - timedelta(days=15)}]
        sent = NOW - timedelta(days=19, hours=1)
        system = [{
            "channel": "email", "scenario": "activation_products", "milestone": "day_1",
            "target_user_id": "u1", "status": "sent", "created_at": sent,
        }]
        whatsapp = [{
            "channel": "whatsapp", "scenario": "no_product", "milestone": "day_2",
            "category": "marketing", "user_id": "u2", "status": "sent",
            "provider_status": "read", "sent_at": NOW - timedelta(days=16),
        }]
        messages = [{
            "user_id": "u2", "direction": "inbound", "created_at": NOW - timedelta(days=15),
        }]
        clicks = [{
            "user_id": "u1", "channel": "email", "scenario": "activation_products",
            "milestone": "day_1", "created_at": sent + timedelta(hours=1),
        }]
        return stats.build_activation_report(
            users=users, accounts=accounts, products=products, sales=sales,
            system_deliveries=system, whatsapp_deliveries=whatsapp,
            whatsapp_messages=messages, consent_events=[], link_clicks=clicks,
            followups=[{"user_id": "u2", "created_at": NOW - timedelta(days=1), "admin_name": "Admin"}],
            now=NOW, days=90,
        )

    def test_funnel_north_star_and_blockages(self):
        report = self.report()
        self.assertEqual(report["funnel"]["signups"]["count"], 4)
        self.assertEqual(report["funnel"]["verified"]["count"], 3)
        self.assertEqual(report["funnel"]["five_products"]["count"], 1)
        self.assertEqual(report["funnel"]["ten_products"]["count"], 1)
        self.assertEqual(report["funnel"]["first_sale"]["count"], 1)
        self.assertEqual(report["north_star"]["verified_mature"], 2)
        self.assertEqual(report["north_star"]["first_sale_7d"], 1)
        self.assertEqual(report["north_star"]["rate"], 50.0)
        self.assertEqual(
            report["north_star"]["label"],
            "Pourcentage des comptes vérifiés depuis au moins 7 jours ayant fait leur première vente sous 7 jours.",
        )
        self.assertEqual(report["blockages"]["unverified"]["total"], 1)
        self.assertEqual(report["blockages"]["products_no_sale"]["total"], 1)
        self.assertEqual(report["blockages"]["verified_no_product"]["total"], 1)
        self.assertEqual(report["blockages"]["products_no_sale"]["items"][0]["last_contact_by"], "Admin")
        self.assertIsNotNone(report["median_delays_hours"]["signup_to_first_sale"])

    def test_relance_effectiveness_keeps_unknown_reads_unknown(self):
        rows = {(row["channel"], row["scenario"]): row for row in self.report()["relances"]["rows"]}
        email = rows[("email", "activation_products")]
        self.assertEqual(email["sent"], 1)
        self.assertIsNone(email["delivered"])
        self.assertIsNone(email["read"])
        self.assertEqual(email["clicked_users"], 1)
        self.assertEqual(email["five_product_users_7d"], 1)
        self.assertEqual(email["first_sale_users_7d"], 1)
        whatsapp = rows[("whatsapp", "no_product")]
        self.assertEqual(whatsapp["delivered"], 1)
        self.assertEqual(whatsapp["read"], 1)
        self.assertEqual(whatsapp["replied_users"], 1)
        self.assertEqual(whatsapp["estimated_costs"], {"USD": 0.0225})

    def test_filters(self):
        report = stats.build_activation_report(
            users=[user("sn", 10), user("fr", 10, country="FR", plan="enterprise", surface="web")],
            accounts=[], products=[], sales=[], system_deliveries=[], whatsapp_deliveries=[],
            whatsapp_messages=[], consent_events=[], link_clicks=[], followups=[],
            now=NOW, days=90, country="FR", plan="enterprise", surface="web",
        )
        self.assertEqual(report["funnel"]["signups"]["count"], 1)


class SupervisionTests(unittest.TestCase):
    def test_incidents_without_exposing_boxtal_keys(self):
        report = stats.build_supervision_report(
            accounts=[{
                "account_id": "a1", "owner_user_id": "u1", "store_name": "Boutique",
                "ecommerce_boxtal": {
                    "enabled": True, "environment": "sandbox", "key_hint": "IV7V",
                    "connected_at": NOW, "webhook_registered": True, "offers": ["MONR"],
                    "access_key": "secret-access", "secret_key": "secret-secret",
                },
            }],
            users=[{"user_id": "u1", "name": "Y", "email": "y@example.com"}],
            stripe_accounts=[{
                "account_id": "a1", "owner_user_id": "u1", "stripe_account_id": "acct_1",
                "livemode": False, "enabled": True, "charges_enabled": False,
                "requirements_action_required": True, "card_payments_status": "restricted",
                "updated_at": NOW,
            }],
            stripe_payments=[], stripe_refunds=[],
            stripe_webhooks=[{"event_id": "evt_1", "type": "x", "status": "failed", "received_at": NOW}],
            ecommerce_orders=[{
                "order_id": "o1", "order_number": "WEB-1", "account_id": "a1",
                "delivery": {"provider": "boxtal", "status": "label_uncertain", "label_uncertain_at": NOW},
            }],
            whatsapp_deliveries=[{"user_id": "u1", "status": "failed", "created_at": NOW, "scenario": "welcome"}],
            whatsapp_conversations=[],
            whatsapp_status={"enabled": False, "configured": False, "templates": []},
            whatsapp_meta=None,
            now=NOW,
        )
        kinds = {item["kind"] for item in report["incidents"]["items"]}
        self.assertTrue({"stripe_account", "stripe_webhook", "boxtal_label", "whatsapp_delivery"}.issubset(kinds))
        self.assertNotIn("secret-access", str(report))
        self.assertNotIn("secret-secret", str(report))
        self.assertFalse(report["platform"]["whatsapp"]["meta"]["available"])


if __name__ == "__main__":
    unittest.main()
