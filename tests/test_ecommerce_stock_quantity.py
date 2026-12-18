"""Interrupteur « Afficher le nombre de pièces en stock » de la boutique en ligne.

Activé par défaut, y compris pour les comptes créés avant le réglage : le nombre
reste affiché comme avant tant que le commerçant ne le masque pas lui-même.
"""
import asyncio
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402


def public_payload(account_doc):
    async def resolve(_account):
        owner = {"name": "Commerçant", "phone": "0600000000", "email": "perso@example.test"}
        store = {"name": "Boutique", "currency": "EUR", "address": "1 rue personnelle"}
        return owner, store, "store"

    catalog = {"products": [], "total": 0, "truncated": False}
    list_products = AsyncMock(return_value=catalog)
    with patch.object(server, "resolve_public_storefront", side_effect=resolve), \
            patch.object(server.ecommerce_public_catalog, "list_products", new=list_products), \
            patch.object(server.ecommerce_boxtal_service, "platform_offers_policy", new=AsyncMock(return_value={})), \
            patch.object(server.ecommerce_boxtal_service, "offered", return_value=False), \
            patch.object(server.ecommerce_denkma_service, "offered", return_value=False):
        payload = asyncio.run(server.build_public_ecommerce_payload(account_doc, theme={}))
        payload["_list_products_kwargs"] = list_products.call_args.kwargs
        return payload


class StockQuantitySettingTest(unittest.TestCase):
    def test_enabled_by_default_in_models(self):
        self.assertTrue(server.EcommerceSiteInfo(slug="boutique", site_url="https://example.test/shop/boutique").show_stock_quantity)
        self.assertIsNone(server.EcommerceSiteUpdate().show_stock_quantity)
        self.assertFalse(server.EcommerceSiteUpdate(show_stock_quantity=False).show_stock_quantity)

    def test_public_payload_defaults_to_shown_for_existing_accounts(self):
        payload = public_payload({"owner_user_id": "owner", "ecommerce_slug": "boutique"})
        self.assertTrue(payload["site"]["show_stock_quantity"])

    def test_public_payload_hides_quantity_when_merchant_turned_it_off(self):
        payload = public_payload({
            "owner_user_id": "owner",
            "ecommerce_slug": "boutique",
            "ecommerce_show_stock_quantity": False,
        })
        self.assertFalse(payload["site"]["show_stock_quantity"])
        self.assertFalse(payload["_list_products_kwargs"]["show_stock_quantity"])

    def test_public_payload_never_falls_back_to_owner_contacts_or_store_id(self):
        payload = public_payload({"owner_user_id": "owner", "ecommerce_slug": "boutique"})
        self.assertNotIn("store_id", payload["site"])
        self.assertIsNone(payload["site"]["phone"])
        self.assertIsNone(payload["site"]["email"])
        self.assertIsNone(payload["site"]["address"])

    def test_public_payload_shows_explicit_ecommerce_contacts(self):
        payload = public_payload({
            "owner_user_id": "owner",
            "ecommerce_slug": "boutique",
            "ecommerce_contact_phone": "0700000000",
            "ecommerce_contact_email": "boutique@example.test",
            "ecommerce_contact_address": "2 rue de la boutique",
        })
        self.assertEqual(payload["site"]["phone"], "0700000000")
        self.assertEqual(payload["site"]["email"], "boutique@example.test")
        self.assertEqual(payload["site"]["address"], "2 rue de la boutique")

    def test_public_write_endpoints_are_rate_limited(self):
        limits = server.limiter._route_limits
        for name in ("record_public_ecommerce_event", "create_public_ecommerce_order", "create_public_ecommerce_contact_request"):
            self.assertIn(f"server.{name}", limits)


if __name__ == "__main__":
    unittest.main()
