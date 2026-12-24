import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import ecommerce_payment as payment  # noqa: E402
import mobile_money_platform as platform  # noqa: E402
import restaurant_payments  # noqa: E402
import supplier_debt  # noqa: E402

ACCOUNT = {
    "country_code": "SN",
    "currency": "XOF",
    "ecommerce_wave_phone": "+221770000003",
    "ecommerce_wave_name": "Boutique Test",
    "ecommerce_wave_link": "https://pay.wave.com/m/M_test",
    "ecommerce_orange_money_phone": "+221780000005",
    "ecommerce_orange_money_name": "Boutique Test",
    "ecommerce_orange_money_merchant_code": "123456",
    "ecommerce_pay_on_delivery": True,
}


class MobileMoneyPlatformTest(unittest.TestCase):
    def tearDown(self):
        platform.set_cached({"wave": True, "orange_money": True})

    def test_open_by_default(self):
        platform.set_cached({})
        self.assertTrue(platform.enabled("wave"))
        self.assertTrue(platform.enabled("orange_money"))
        self.assertEqual([w["id"] for w in payment.public_options(ACCOUNT)["wallets"]], ["wave", "orange_money"])

    def test_wave_cut_hides_only_wave_and_preserves_config(self):
        platform.set_cached({"wave": False, "orange_money": True})
        self.assertFalse(payment.mobile_money_offered(ACCOUNT, "wave"))
        self.assertTrue(payment.mobile_money_offered(ACCOUNT, "orange_money"))
        self.assertEqual([w["id"] for w in payment.public_options(ACCOUNT)["wallets"]], ["orange_money"])
        view = payment.settings_view(ACCOUNT)
        self.assertFalse(view["wave_platform_enabled"])
        self.assertIsNone(view["wave_phone"])
        self.assertIsNone(view["wave_link"])
        self.assertEqual(view["orange_money_phone"], "+221780000005")
        # Un enregistrement pendant la coupure ne détruit pas la configuration.
        updates = payment.settings_updates({"wave_phone": "", "orange_money_phone": "78 000 00 06"}, ACCOUNT)
        self.assertNotIn("ecommerce_wave_phone", updates)
        self.assertEqual(updates["ecommerce_orange_money_phone"], "+221780000006")

    def test_orange_cut_hides_only_orange(self):
        platform.set_cached({"wave": True, "orange_money": False})
        self.assertEqual([w["id"] for w in payment.public_options(ACCOUNT)["wallets"]], ["wave"])
        view = payment.settings_view(ACCOUNT)
        self.assertFalse(view["orange_money_platform_enabled"])
        self.assertIsNone(view["orange_money_phone"])
        self.assertIsNone(view["orange_money_merchant_code"])

    def test_both_cut_no_mobile_money(self):
        platform.set_cached({"wave": False, "orange_money": False})
        self.assertFalse(payment.mobile_money_offered(ACCOUNT))
        options = payment.public_options(ACCOUNT)
        self.assertEqual(options["wallets"], [])
        self.assertTrue(options["on_delivery"])

    def test_outside_senegal_never_offered(self):
        platform.set_cached({"wave": True, "orange_money": True})
        foreign = {**ACCOUNT, "country_code": "FR", "currency": "EUR"}
        self.assertFalse(payment.mobile_money_offered(foreign))
        self.assertEqual(payment.public_options(foreign)["wallets"], [])

    def test_restaurant_options_follow_switches(self):
        options = restaurant_payments.payment_options(
            ACCOUNT, mobile_money_offered=True,
            wave_platform_enabled=False, orange_money_platform_enabled=True,
        )
        self.assertFalse(options["wave"]["available"])
        self.assertIsNone(options["wave"]["phone"])
        self.assertTrue(options["orange_money"]["available"])

    def test_supplier_options_follow_switches(self):
        platform.set_cached({"wave": True, "orange_money": False})
        profile = {"wave_phone": "+221770000003", "orange_money_phone": "+221780000005"}
        user = {"country_code": "SN", "currency": "XOF"}
        ids = [option["method"] for option in supplier_debt.payment_options(profile, user)]
        self.assertIn("wave", ids)
        self.assertNotIn("orange_money", ids)


if __name__ == "__main__":
    unittest.main()
