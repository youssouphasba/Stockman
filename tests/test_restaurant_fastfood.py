import asyncio
import json
import os
import sys
import unittest
from pathlib import Path

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from constants.sectors import (  # noqa: E402
    BUSINESS_SECTORS,
    PRODUCTION_SECTORS,
    RESTAURANT_SECTORS,
    normalize_sector,
)
import server  # noqa: E402


class RestaurantAndFastFoodUnitTest(unittest.TestCase):
    def test_fast_food_sector_aliases_and_membership(self):
        self.assertIn("fast_food", BUSINESS_SECTORS)
        self.assertIn("fast_food", RESTAURANT_SECTORS)
        self.assertIn("fast_food", PRODUCTION_SECTORS)
        for alias in ("fast-food", "Fast Food", "snack", "dibiterie", "pizzeria", "burger", "tacos"):
            self.assertEqual(normalize_sector(alias), "fast_food")
        self.assertEqual(normalize_sector("resto"), "restaurant")
        self.assertEqual(server._default_restaurant_service_mode("fast_food"), "counter")
        self.assertEqual(server._default_restaurant_service_mode("restaurant"), "table")

    def test_voided_items_are_excluded_from_sale_totals(self):
        items = [
            {
                "product_id": "p1",
                "product_name": "Burger Classic",
                "quantity": 2,
                "selling_price": 2500,
                "total": 5000,
                "tax_rate": 0,
                "voided": False,
            },
            {
                "product_id": "p2",
                "product_name": "Frites",
                "quantity": 1,
                "selling_price": 1000,
                "total": 1000,
                "tax_rate": 0,
                "voided": True,
                "void_reason": "Erreur de saisie",
            },
        ]
        totals = server._compute_sale_totals(items, tax_mode="ttc")
        self.assertEqual(totals["total_amount"], 5000.0)
        self.assertEqual(totals["items"][1]["total"], 0.0)
        self.assertEqual(totals["items"][1]["tax_amount"], 0.0)

    def test_daily_order_number_increments_atomically_per_day_and_store(self):
        async def _run():
            n1 = await server._next_daily_order_number("owner_test", "store_a")
            n2 = await server._next_daily_order_number("owner_test", "store_a")
            n_other = await server._next_daily_order_number("owner_test", "store_b")
            self.assertEqual(n2, n1 + 1)
            self.assertEqual(n_other, 1)

        asyncio.run(_run())

    def test_locale_json_is_valid_utf8(self):
        data = json.loads(Path(os.path.join(os.path.dirname(__file__), "..", "frontend", "locales", "fr.json")).read_text(encoding="utf-8"))
        self.assertIn("restaurantPos", data["guide_content"])
        self.assertIn("restaurantKitchen", data["help"]["modules"])


if __name__ == "__main__":
    unittest.main()
