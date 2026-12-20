"""Bloc 4 audit : boutique prête à vendre.

Checklist de mise en ligne, produit en ligne distinct de la caisse,
politique « à compléter » non publiable, poids réel Boxtal/Denkma sans
1 kg inventé, frais Stripe chiffrés seulement si vérifiés, paiement à la
livraison seulement si activé.
"""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import ecommerce_boxtal  # noqa: E402
import ecommerce_catalog  # noqa: E402
import ecommerce_collections  # noqa: E402
import ecommerce_denkma  # noqa: E402
import ecommerce_payment  # noqa: E402
import ecommerce_readiness  # noqa: E402


def ready_account():
    return {
        "country_code": "SN", "currency": "XOF",
        "ecommerce_wave_phone": "+221771234567",
        "ecommerce_delivery_info": "Livraison à Dakar, retrait en boutique.",
        "ecommerce_contact_phone": "+221771234567",
        "ecommerce_policies": {
            "terms": {"title": "Conditions générales de vente",
                      "body": "Commande confirmée par la boutique. Retours sous 7 jours.",
                      "enabled": True},
        },
    }


class ReadinessTests(unittest.TestCase):
    def test_complete_shop_is_ready(self):
        state = ecommerce_readiness.readiness(ready_account(), online_products=3)
        self.assertTrue(state["ready"])
        self.assertEqual(state["missing"], [])

    def test_empty_shop_lists_every_missing_point(self):
        state = ecommerce_readiness.readiness(
            {"country_code": "FR", "currency": "EUR"}, online_products=0)
        self.assertFalse(state["ready"])
        self.assertEqual(state["missing"],
                         ["products", "payment", "delivery", "policies", "contact"])

    def test_placeholder_terms_do_not_count_as_ready(self):
        account = ready_account()
        account["ecommerce_policies"]["terms"]["body"] = "[À compléter]"
        state = ecommerce_readiness.readiness(account, online_products=1)
        self.assertIn("policies", state["missing"])


class PolicyPlaceholderTests(unittest.TestCase):
    def test_placeholder_cannot_be_published(self):
        with self.assertRaises(ecommerce_collections.CollectionError):
            ecommerce_collections.normalize_policies(
                {"terms": {"body": "Retours : [À compléter]", "enabled": True}})

    def test_placeholder_draft_can_be_saved_hidden(self):
        policies = ecommerce_collections.normalize_policies(
            {"terms": {"body": "[À compléter]", "enabled": False}})
        self.assertFalse(policies["terms"]["enabled"])

    def test_stored_placeholder_is_hidden_not_published(self):
        account = {"ecommerce_policies": {
            "terms": {"body": "TODO écrire les conditions", "enabled": True},
            "returns": {"body": "Retours sous 7 jours, article non porté.", "enabled": True},
        }}
        policies = ecommerce_collections.policies_of(account)
        self.assertFalse(policies["terms"]["enabled"])
        public = ecommerce_collections.public_policies_view(policies)
        self.assertNotIn("terms", public)
        self.assertIn("returns", public)


class OnlineStatusTests(unittest.TestCase):
    def test_draft_excluded_from_public_catalog(self):
        query = ecommerce_catalog.public_products_query("owner", "store", False)
        self.assertEqual(query["online_status"], {"$ne": "draft"})
        self.assertEqual(query["is_active"], {"$ne": False})

    def test_legacy_product_without_status_stays_online(self):
        self.assertEqual(ecommerce_catalog.online_status_of({}), "online")
        self.assertEqual(ecommerce_catalog.online_status_of({"online_status": "draft"}), "draft")


class BoxtalWeightTests(unittest.TestCase):
    def test_no_invented_parcel(self):
        parcel = ecommerce_boxtal.clean_parcel({})
        self.assertEqual(parcel, {"weight_kg": None, "length_cm": None,
                                  "width_cm": None, "height_cm": None,
                                  "content_category": None})
        self.assertFalse(ecommerce_boxtal.parcel_complete(parcel))

    def test_cart_weight_wins_over_usual_parcel(self):
        weight, source = ecommerce_boxtal.effective_weight({"weight_kg": 1.0}, 4.2)
        self.assertEqual((weight, source), (4.2, "panier"))

    def test_usual_parcel_is_explicit_fallback_only(self):
        self.assertEqual(ecommerce_boxtal.effective_weight({"weight_kg": 2.0}, None),
                         (2.0, "colis_habituel"))
        self.assertEqual(ecommerce_boxtal.effective_weight({}, None), (None, None))

    def test_beyond_last_grid_row_no_guessed_price(self):
        grid = [{"max_weight_kg": 1.0, "price": 4.9}, {"max_weight_kg": 5.0, "price": 8.9}]
        self.assertEqual(ecommerce_boxtal.grid_fee(grid, 3.0), 8.9)
        self.assertIsNone(ecommerce_boxtal.grid_fee(grid, 9.0))


class DenkmaWeightTests(unittest.TestCase):
    def test_no_invented_weight(self):
        weight, source = ecommerce_denkma.EcommerceDenkmaService.effective_weight({}, None)
        self.assertEqual((weight, source), (None, None))

    def test_cart_weight_then_usual_parcel(self):
        account = {"ecommerce_denkma": {"api_key": "x", "weight_kg": 2.5}}
        service = ecommerce_denkma.EcommerceDenkmaService
        self.assertEqual(service.effective_weight(account, 0.8), (0.8, "panier"))
        self.assertEqual(service.effective_weight(account, None), (2.5, "colis_habituel"))


class PaymentTests(unittest.TestCase):
    def test_cash_on_delivery_only_when_activated(self):
        france = {"country_code": "FR", "currency": "EUR"}
        self.assertIsNone(ecommerce_payment.public_options(france))
        self.assertFalse(ecommerce_payment.settings_view(france)["pay_on_delivery"])
        activated = {**france, "ecommerce_pay_on_delivery": True}
        self.assertTrue(ecommerce_payment.public_options(activated)["on_delivery"])
        # Jamais en point relais ni avec Denkma : personne n'encaisse pour la boutique.
        self.assertFalse(ecommerce_payment.public_options(activated, relay_delivery=True)["on_delivery"]
                         if ecommerce_payment.public_options(activated, relay_delivery=True) else False)

    def test_stripe_fees_only_where_verified(self):
        france = ecommerce_payment.settings_view({"country_code": "FR", "currency": "EUR"})
        self.assertEqual(france["stripe_fees"]["country"], "FR")
        self.assertIn("1,5 % + 0,25 €", france["stripe_fees"]["lines"][0]["fee"])
        belgium = ecommerce_payment.settings_view({"country_code": "BE", "currency": "EUR"})
        self.assertIsNone(belgium["stripe_fees"])
        senegal = ecommerce_payment.settings_view({"country_code": "SN", "currency": "XOF"})
        self.assertIsNone(senegal["stripe_fees"])
        self.assertFalse(senegal["stripe_connect_eligible"])


if __name__ == "__main__":
    unittest.main()
