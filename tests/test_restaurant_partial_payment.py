import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import restaurant_payments as rp  # noqa: E402

# Comptes techniques de test : valeurs neutres, jamais affichées par l'application.
CONFIGURED = {
    "country_code": "SN",
    "currency": "XOF",
    "ecommerce_wave_phone": "+221770000003",
    "ecommerce_wave_link": "https://pay.wave.com/m/M_test",
    "ecommerce_orange_money_phone": "+221780000003",
    "ecommerce_orange_money_merchant_code": "123456",
}


def options(account, offered=True):
    return rp.payment_options(account, mobile_money_offered=offered)


class MobileMoneyVisibilityTest(unittest.TestCase):
    def test_senegal_configured_shows_wave_and_orange_money(self):
        opts = options(CONFIGURED)
        self.assertTrue(opts["mobile_money_available"])
        self.assertTrue(opts["wave"]["available"])
        self.assertEqual(opts["wave"]["phone"], "+221770000003")
        self.assertTrue(opts["orange_money"]["available"])
        self.assertTrue(opts["orange_money"]["qr_available"])

    def test_outside_senegal_shows_nothing_even_if_configured(self):
        # mobile_money_offered=False couvre hors Sénégal / devise non XOF.
        opts = options(CONFIGURED, offered=False)
        self.assertFalse(opts["mobile_money_available"])
        self.assertFalse(opts["wave"]["available"])
        self.assertFalse(opts["orange_money"]["available"])
        self.assertIsNone(opts["wave"]["phone"])
        self.assertIsNone(opts["wave"]["link"])
        self.assertIsNone(opts["orange_money"]["merchant_code"])

    def test_senegal_unconfigured_shows_nothing(self):
        opts = options({"country_code": "SN", "currency": "XOF"})
        self.assertFalse(opts["mobile_money_available"])
        self.assertFalse(opts["wave"]["available"])
        self.assertFalse(opts["orange_money"]["available"])

    def test_wave_only_and_orange_money_only(self):
        wave_only = options({"ecommerce_wave_link": "https://pay.wave.com/m/M_test"})
        self.assertTrue(wave_only["wave"]["available"])
        self.assertFalse(wave_only["orange_money"]["available"])
        om_phone_only = options({"ecommerce_orange_money_phone": "+221780000003"})
        self.assertTrue(om_phone_only["orange_money"]["available"])
        self.assertFalse(om_phone_only["orange_money"]["qr_available"])
        om_code_only = options({"ecommerce_orange_money_merchant_code": "123456"})
        self.assertTrue(om_code_only["orange_money"]["available"])
        self.assertTrue(om_code_only["orange_money"]["qr_available"])

    def test_unconfigured_or_foreign_mobile_money_is_refused_by_server(self):
        for opts in (options({}, offered=True), options(CONFIGURED, offered=False)):
            for method in ("wave", "orange_money", "mobile_money"):
                with self.assertRaises(rp.RestaurantPaymentError, msg=method):
                    rp.normalize_method(method, opts)

    def test_generic_mobile_money_maps_to_configured_operator(self):
        self.assertEqual(rp.normalize_method("mobile_money", options(CONFIGURED)), "orange_money")
        wave_only = options({"ecommerce_wave_phone": "+221770000003"})
        self.assertEqual(rp.normalize_method("mobile_money", wave_only), "wave")


class PartialPaymentTest(unittest.TestCase):
    def setUp(self):
        self.opts = options(CONFIGURED)

    def test_one_guest_pays_wave_table_stays_open_with_remaining(self):
        merged, added, remaining = rp.merge_partial_payments(
            [],
            [{"method": "wave", "amount": 2500, "client_payment_id": "p1", "reference": "W123"}],
            total_amount=10000,
            options=self.opts,
        )
        self.assertEqual(len(added), 1)
        self.assertEqual(merged[0]["method"], "wave")
        self.assertEqual(remaining, 7500)
        self.assertEqual(rp.remaining_due(10000, merged), 7500)

    def test_replay_same_client_payment_id_is_idempotent(self):
        first, _, _ = rp.merge_partial_payments(
            [], [{"method": "cash", "amount": 2500, "client_payment_id": "p1"}],
            total_amount=10000, options=self.opts,
        )
        merged, added, remaining = rp.merge_partial_payments(
            first, [{"method": "cash", "amount": 2500, "client_payment_id": "p1"}],
            total_amount=10000, options=self.opts,
        )
        self.assertEqual(added, [])
        self.assertEqual(len(merged), 1)
        self.assertEqual(remaining, 7500)

    def test_same_client_payment_id_with_other_amount_conflicts(self):
        first, _, _ = rp.merge_partial_payments(
            [], [{"method": "cash", "amount": 2500, "client_payment_id": "p1"}],
            total_amount=10000, options=self.opts,
        )
        with self.assertRaises(rp.RestaurantPaymentError):
            rp.merge_partial_payments(
                first, [{"method": "cash", "amount": 3000, "client_payment_id": "p1"}],
                total_amount=10000, options=self.opts,
            )

    def test_overpayment_is_refused_and_settled_remaining_is_zero(self):
        with self.assertRaises(rp.RestaurantPaymentError):
            rp.merge_partial_payments(
                [{"method": "cash", "amount": 9000, "client_payment_id": "p1"}],
                [{"method": "cash", "amount": 2000, "client_payment_id": "p2"}],
                total_amount=10000, options=self.opts,
            )
        _, _, remaining = rp.merge_partial_payments(
            [{"method": "cash", "amount": 7500, "client_payment_id": "p1"}],
            [{"method": "orange_money", "amount": 2500, "client_payment_id": "p2"}],
            total_amount=10000, options=self.opts,
        )
        self.assertEqual(remaining, 0)

    def test_invalid_amounts_and_methods_are_refused(self):
        for entry in (
            {"method": "cash", "amount": 0},
            {"method": "cash", "amount": -500},
            {"method": "bitcoin", "amount": 500},
        ):
            with self.assertRaises(rp.RestaurantPaymentError, msg=str(entry)):
                rp.merge_partial_payments([], [entry], total_amount=10000, options=self.opts)


class WhatsappDigitsTest(unittest.TestCase):
    def test_no_plus_in_whatsapp_link_number(self):
        self.assertEqual(rp.whatsapp_digits("+221 77 000 00 03"), "221770000003")
        self.assertEqual(rp.whatsapp_digits("00221770000003"), "221770000003")
        self.assertEqual(rp.whatsapp_digits(""), "")


if __name__ == "__main__":
    unittest.main()
