import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.demo_service import _build_product_blueprints, demo_price, demo_tax_rate


class DemoDeviseTest(unittest.TestCase):
    def test_fcfa_inchange(self):
        self.assertEqual(demo_price(18500, "XOF"), 18500)
        self.assertEqual(demo_price(18500, "XAF"), 18500)

    def test_france_prix_euro_realiste(self):
        # Sac de riz 25 kg : 18 500 FCFA au Sénégal, environ 28 € en France,
        # jamais 18 500 €.
        self.assertEqual(demo_price(18500, "EUR"), 28.0)
        self.assertLess(demo_price(18500, "EUR"), 100)
        self.assertEqual(demo_price(5500, "EUR"), 8.4)
        self.assertEqual(demo_price(700, "EUR"), 1.1)

    def test_guinee_gnf(self):
        self.assertGreater(demo_price(18500, "GNF"), 18500)

    def test_catalogue_demo_toutes_devises(self):
        for demo_type in ("retail", "restaurant"):
            for blueprint in _build_product_blueprints(demo_type):
                eur = demo_price(blueprint["selling_price"], "EUR")
                self.assertLess(eur, blueprint["selling_price"])
                self.assertGreater(eur, 0)

    def test_tva_par_devise(self):
        self.assertEqual(demo_tax_rate("EUR"), 20.0)
        self.assertEqual(demo_tax_rate("XOF"), 18.0)


if __name__ == "__main__":
    unittest.main()
