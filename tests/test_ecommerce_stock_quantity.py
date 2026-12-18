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
        return {"name": "Commerçant"}, {"name": "Boutique", "currency": "EUR"}, "store"

    catalog = {"products": [], "total": 0, "truncated": False}
    with patch.object(server, "resolve_public_storefront", side_effect=resolve), \
            patch.object(server.ecommerce_public_catalog, "list_products", new=AsyncMock(return_value=catalog)), \
            patch.object(server.ecommerce_boxtal_service, "platform_offers_policy", new=AsyncMock(return_value={})), \
            patch.object(server.ecommerce_boxtal_service, "offered", return_value=False), \
            patch.object(server.ecommerce_denkma_service, "offered", return_value=False):
        return asyncio.run(server.build_public_ecommerce_payload(account_doc, theme={}))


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


if __name__ == "__main__":
    unittest.main()
