import asyncio
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import ecommerce_netim as netim  # noqa: E402


def run(coro):
    return asyncio.run(coro)


class CatalogueTests(unittest.TestCase):
    def test_234_countries_none_open_by_default(self):
        payload = netim.catalogue_payload()
        self.assertEqual(len(payload["countries"]), 234)
        settings = netim.normalize_settings(None)
        self.assertFalse(settings["enabled"])
        self.assertEqual(settings["opened"], {})
        for country in payload["countries"]:
            self.assertEqual(netim.opened_extensions(settings, country["code"]), [])
            for entry in country["extensions"]:
                self.assertIsNone(entry["registrar_price"])
                self.assertFalse(entry["price_known"])

    def test_cctld_per_country_and_generics(self):
        self.assertEqual(netim.extensions_for_country("CI")[0], "ci")
        self.assertEqual(netim.extensions_for_country("GB")[0], "uk")
        self.assertEqual(netim.extensions_for_country("SN")[:2], ["sn", "com.sn"])
        self.assertIn("com", netim.extensions_for_country("JP"))
        self.assertEqual(netim.extension_of("maboutique.co.jp".replace("co.jp", "jp")), "jp")
        self.assertEqual(netim.clean_domain("MaBoutique.CI"), "maboutique.ci")
        with self.assertRaises(netim.NetimError):
            netim.clean_domain("maboutique.zzz")

    def test_fees_per_country_and_extension_sparse(self):
        settings = netim.normalize_settings({
            "enabled": True,
            "opened": {"ci": {"CI": True}, "com": {"CI": True, "FR": True}},
            "service_fees": {"ci": {"CI": 2.5}, "com": {"CI": 0, "FR": 5}},
            "default_service_fees": {"com": 7},
        })
        self.assertEqual(netim.opened_extensions(settings, "CI"), ["ci", "com"])
        self.assertEqual(netim.service_fee_for(settings, "ci", "CI"), 2.5)
        # Frais explicite 0 pour CI : il écrase le défaut d'extension.
        self.assertEqual(netim.service_fee_for(settings, "com", "CI"), 0.0)
        self.assertEqual(netim.service_fee_for(settings, "com", "FR"), 5.0)
        self.assertEqual(netim.service_fee_for(settings, "com", "US"), 7.0)
        # Pays inconnu : rien d'ouvert.
        self.assertEqual(netim.opened_extensions(settings, "XX"), [])


class PriceUnknownTests(unittest.TestCase):
    def test_quote_refuses_unknown_registrar_price(self):
        settings = netim.normalize_settings({"enabled": True, "opened": {"com": {"FR": True}}})
        for cost in (None, 0, -1):
            with self.assertRaises(netim.NetimError) as ctx:
                netim.quote("maboutique.com", "FR", cost, settings)
            self.assertEqual(ctx.exception.code, "registrar_price_unknown")

    def test_search_price_unknown_no_quote_not_purchasable(self):
        class Fake:
            async def check(self, domain):
                return True

            async def price(self, domain):
                return {"registration": None, "renewal": None}

        settings = netim.normalize_settings({
            "enabled": True, "opened": {"ci": {"CI": True}},
            "service_fees": {"ci": {"CI": 3}},
        })
        results = run(netim.search(Fake(), settings, "maboutique", "CI"))
        self.assertEqual(len(results), 1)
        self.assertIsNone(results[0]["quote"])
        self.assertTrue(results[0]["price_unknown"])
        self.assertFalse(results[0]["purchasable"])

    def test_currency_country_or_explicit_eur(self):
        settings = netim.normalize_settings({"enabled": True, "opened": {"com": {"CI": True, "JP": True, "AF": True}}})
        self.assertEqual(netim.quote("maboutique.com", "CI", 10, settings)["currency"], "XOF")
        self.assertEqual(netim.quote("maboutique.com", "JP", 10, settings)["currency"], "JPY")
        af = netim.quote("maboutique.com", "AF", 10, settings)
        # Pas de taux AFN connu : EUR explicite, devise du pays conservée, rien d'inventé.
        self.assertEqual(af["currency"], "EUR")
        self.assertEqual(af["merchant_currency"], "AFN")
        self.assertFalse(af["currency_converted"])


class PaymentMethodsTests(unittest.TestCase):
    def test_wave_orange_only_senegal_and_configured(self):
        self.assertEqual([m["id"] for m in netim.payment_methods_for_country("SN", {})], ["card"])
        env = {"STOCKMAN_WAVE_MERCHANT_NUMBER": "770000000"}
        self.assertEqual([m["id"] for m in netim.payment_methods_for_country("SN", env)],
                         ["card", "wave"])
        self.assertEqual([m["id"] for m in netim.payment_methods_for_country("CI", env)], ["card"])
        env["STOCKMAN_ORANGE_MONEY_MERCHANT_NUMBER"] = "780000000"
        methods = netim.payment_methods_for_country("SN", env)
        self.assertEqual([m["id"] for m in methods], ["card", "wave", "orange_money"])
        # Configurés mais encaissement non branché : jamais présentés comme prêts,
        # et aucun numéro ne sort dans le payload.
        self.assertFalse(any(m["checkout_ready"] for m in methods[1:]))
        self.assertNotIn("770000000", json.dumps(methods))


class ContactInternationalTests(unittest.TestCase):
    def test_phone_dial_code_from_country(self):
        cases = [
            ("CI", "07 08 09 10 11", "+225 0708091011"),
            ("MA", "0612345678", "+212 612345678"),
            ("GB", "07123456789", "+44 7123456789"),
            ("IT", "0612345678", "+39 0612345678"),
            ("US", "2025550123", "+1 2025550123"),
            ("SN", "771234567", "+221 771234567"),
            ("FR", "+33759214193", "+33 759214193"),
            ("CI", "00225 0708091011", "+225 0708091011"),
        ]
        for country, phone, expected in cases:
            self.assertEqual(netim.normalize_phone(phone, country), expected, (country, phone))

    def test_contact_country_no_fr_fallback(self):
        body = netim.normalize_contact({"firstName": "A", "lastName": "B", "country": "CI",
                                        "phone": "0708091011", "language": "en"})
        self.assertEqual(body["country"], "CI")
        self.assertEqual(body["phone"], "+225 0708091011")
        self.assertEqual(body["language"], "EN")
        with self.assertRaises(netim.NetimError) as ctx:
            netim.validate_owner_contact(
                {"firstName": "A", "lastName": "B", "email": "a@example.com",
                 "phone": "0708091011", "address1": "Rue 1", "zipCode": "01", "city": "Abidjan"},
                country="")
        self.assertIn("pays", ctx.exception.message)


class LocaleKeysTests(unittest.TestCase):
    KEYS = [
        "purchase_title", "purchase_help", "purchase_search", "purchase_buy",
        "purchase_taken", "purchase_price", "purchase_contact_title",
        "purchase_contact_complete", "purchase_pay_register",
        "purchase_orders_title", "purchase_price_unknown",
        "purchase_payment_methods",
    ]

    def test_domain_keys_in_15_languages_mobile_and_web(self):
        langs = ["ar", "de", "en", "es", "ff", "fr", "hi", "it", "pl", "pt",
                 "ro", "ru", "tr", "wo", "zh"]
        for base in ("frontend/locales", "web-app/src/locales", "web-app/public/locales"):
            for lang in langs:
                data = json.loads((ROOT / base / f"{lang}.json").read_text(encoding="utf-8"))
                section = data.get("ecommerce_domain") or {}
                for key in self.KEYS:
                    self.assertTrue(str(section.get(key) or "").strip(),
                                    f"{base}/{lang}.json ecommerce_domain.{key}")


if __name__ == "__main__":
    unittest.main()
