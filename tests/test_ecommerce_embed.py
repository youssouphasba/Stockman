import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import ecommerce_addresses


def normalize_embed_domain(raw):
    target = ecommerce_addresses.parse_domain_input(raw)
    return target.apex if target.redirect_from else target.host


class TestEcommerceEmbedDomains(unittest.TestCase):
    def test_apex_and_www_normalize_to_apex(self):
        self.assertEqual(normalize_embed_domain("monsite.com"), "monsite.com")
        self.assertEqual(normalize_embed_domain("www.monsite.com"), "monsite.com")
        self.assertEqual(normalize_embed_domain("https://www.monsite.com/boutique"), "monsite.com")

    def test_subdomain_preserved(self):
        self.assertEqual(normalize_embed_domain("shop.monsite.com"), "shop.monsite.com")
        self.assertEqual(normalize_embed_domain("https://boutique.monsite.sn/"), "boutique.monsite.sn")

    def test_invalid_or_reserved_domain_rejected(self):
        with self.assertRaises(ecommerce_addresses.DomainInputError):
            normalize_embed_domain("")
        with self.assertRaises(ecommerce_addresses.DomainInputError):
            normalize_embed_domain("ma-boutique.stockman.pro")
        with self.assertRaises(ecommerce_addresses.DomainInputError):
            normalize_embed_domain("pas un domaine")


if __name__ == "__main__":
    unittest.main()
