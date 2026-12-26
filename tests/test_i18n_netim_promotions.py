import unittest
from datetime import datetime, timezone
import sys, os
sys.path.insert(0, os.path.join(os.getcwd(), "backend"))
import ecommerce_netim
import ecommerce_promotions


class IntlRegressionTests(unittest.TestCase):
    def test_netim_exact_country_never_fr_or_intl(self):
        settings = ecommerce_netim.normalize_settings({
            "enabled": True,
            "opened": {"com": {"FR": True, "SN": False, "INTL": True}},
            "service_fees": {"com": {"FR": 5.0, "SN": 3.0, "INTL": 7.0}},
        })
        self.assertEqual(ecommerce_netim.resolve_pricing_country("CI"), "CI")
        self.assertEqual(ecommerce_netim.resolve_pricing_country("US"), "US")
        self.assertEqual(ecommerce_netim.resolve_pricing_country("XX"), "")
        # CI must NOT silently inherit FR=True, and legacy INTL opening is not widened
        with self.assertRaises(ecommerce_netim.NetimError):
            ecommerce_netim.guard_open(settings, "maboutique.com", "CI")
        # Quote preserves real merchant country, legacy INTL fee is only a default fee (CI -> XOF)
        q = ecommerce_netim.quote("maboutique.com", "CI", 10.0, settings)
        self.assertEqual(q["country"], "CI")
        self.assertEqual(q["pricing_country"], "CI")
        self.assertEqual(q["currency"], "XOF")
        self.assertEqual(q["eur_service_fee"], 7.0)
        self.assertEqual(q["total"], round(17.0 * 655.957))
        # SN -> XOF, FR -> EUR, US -> USD
        self.assertEqual(ecommerce_netim.quote("maboutique.com", "SN", 10.0, settings)["currency"], "XOF")
        self.assertEqual(ecommerce_netim.quote("maboutique.com", "FR", 10.0, settings)["currency"], "EUR")
        self.assertEqual(ecommerce_netim.quote("maboutique.com", "US", 10.0, settings)["currency"], "USD")

    def test_promotions_currency_mismatch_rejected(self):
        promos = ecommerce_promotions.normalize_promotions([
            {"title": "5000 FCFA", "kind": "fixed", "value": 5000, "code": "DAKAR", "currency": "XOF"},
        ])
        lines = [{"product_id": "p1", "quantity": 1, "total_cents": 1000000}]
        with self.assertRaises(ecommerce_promotions.PromoError):
            ecommerce_promotions.evaluate(promos, lines, delivery_fee_cents=0, code="DAKAR", currency="EUR")
        ok = ecommerce_promotions.evaluate(promos, lines, delivery_fee_cents=0, code="DAKAR", currency="XOF")
        self.assertEqual(ok["discount_cents"], 500000)

    def test_promotions_timezone_interpreted_in_merchant_tz(self):
        # 2026-12-24 00:00 Europe/Paris == 2026-12-23 23:00 UTC
        promos = ecommerce_promotions.normalize_promotions([
            {"title": "Noel", "kind": "percent", "value": 10, "automatic": True, "starts_at": "2026-12-24T00:00:00", "timezone": "Europe/Paris"},
        ])
        lines = [{"product_id": "p1", "quantity": 1, "total_cents": 10000}]
        before = ecommerce_promotions.evaluate(promos, lines, delivery_fee_cents=0, now=datetime(2026, 12, 23, 22, 59, tzinfo=timezone.utc))
        after = ecommerce_promotions.evaluate(promos, lines, delivery_fee_cents=0, now=datetime(2026, 12, 23, 23, 1, tzinfo=timezone.utc))
        self.assertEqual(before["discount_cents"], 0)
        self.assertEqual(after["discount_cents"], 1000)


if __name__ == "__main__":
    unittest.main()
