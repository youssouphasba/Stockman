import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import signup_guard


NOW = datetime(2026, 12, 21, 12, 0, tzinfo=timezone.utc)


def assess(**overrides):
    data = {
        "name": "Awa Ndiaye",
        "email": "awa.boutique@gmail.com",
        "phone": "+221 77 123 45 67",
        "country_code": "SN",
        "user_agent": "Stockman/1.0 Android",
        "form_started_at": (NOW.timestamp() - 30) * 1000,
        "now": NOW,
    }
    data.update(overrides)
    return signup_guard.assess_signup(**data)


class SignupGuardTests(unittest.TestCase):
    def test_real_senegalese_merchant_allowed(self):
        result = assess()
        self.assertEqual(result["decision"], "allow")
        self.assertEqual(result["score"], 0)

    def test_american_name_alone_is_not_a_signal(self):
        result = assess(name="John Smith")
        self.assertEqual(result["decision"], "allow")
        self.assertEqual(result["reasons"], [])

    def test_senegal_with_foreign_phone_requires_phone_verification(self):
        result = assess(phone="+1 202 555 0100")
        self.assertEqual(result["decision"], "verify_phone")
        self.assertIn("phone_country_mismatch", result["reasons"])

    def test_generated_gmail_pattern_alone_does_not_block_or_force(self):
        result = assess(name="John Smith", email="johnsmith.12345@gmail.com")
        self.assertEqual(result["decision"], "allow")
        self.assertIn("generated_gmail_pattern", result["reasons"])

    def test_generated_gmail_pattern_with_mismatch_requires_phone(self):
        result = assess(
            name="John Smith",
            email="johnsmith.12345@gmail.com",
            phone="+1 202 555 0100",
        )
        self.assertEqual(result["decision"], "verify_phone")

    def test_disposable_email_requires_phone_verification(self):
        result = assess(email="awa@mailinator.com")
        self.assertEqual(result["decision"], "verify_phone")

    def test_honeypot_blocks(self):
        self.assertEqual(assess(honeypot="https://spam.example")["decision"], "block")

    def test_extreme_burst_blocks_but_shared_source_only_flags(self):
        self.assertEqual(assess(same_source_last_hour=4)["decision"], "allow")
        self.assertEqual(assess(same_source_last_hour=8)["decision"], "verify_phone")
        self.assertEqual(assess(same_source_last_hour=20)["decision"], "block")

    def test_local_senegal_phone_is_normalized(self):
        self.assertEqual(signup_guard.normalize_phone_digits("77 123 45 67", "SN"), "221771234567")
        self.assertTrue(signup_guard.valid_phone("77 123 45 67", "SN"))
        self.assertEqual(signup_guard.normalize_phone_digits("+771234567", "SN"), "221771234567")
        self.assertEqual(
            signup_guard.normalize_phone_digits("06 12 34 56 78", "FR"),
            "33612345678",
        )

    def test_repeated_test_accounts_verify_but_are_not_blocked(self):
        # Comptes test répétés même source et même numéro : vérification
        # renforcée, pas blocage. Après vérification, server.py programme
        # la bienvenue (verify-phone / verify-email).
        result = assess(same_source_last_hour=8, same_phone_last_day=5)
        self.assertEqual(result["decision"], "verify_phone")
        self.assertIn("ip_burst", result["reasons"])
        self.assertIn("phone_reuse", result["reasons"])

    def test_summary_counts_without_personal_data(self):
        summary = signup_guard.summarize_risks([
            {"signup_risk": assess()},
            {"signup_risk": assess(email="x@yopmail.com")},
            {},
        ])
        self.assertEqual(summary["suspicious"], 1)
        self.assertEqual(summary["levels"]["unknown"], 1)


if __name__ == "__main__":
    unittest.main()
