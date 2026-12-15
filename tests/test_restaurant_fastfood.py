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

    def test_addons_server_validation_cogs_deduction_and_cancel_restock(self):
        from datetime import datetime, timezone
        from fastapi import HTTPException

        async def _run():
            owner_id = "owner_addon_test"
            store_id = "store_addon_test"
            user = server.User(
                user_id=owner_id,
                email="chef@stockman.test",
                name="Chef Test",
                created_at=datetime.now(timezone.utc),
                role="shopkeeper",
                active_store_id=store_id,
                store_ids=[store_id],
                business_type="fast_food",
                effective_plan="pro",
                subscription_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
            )

            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Snack Dakar",
                "tax_enabled": False,
                "tax_rate": 0.0,
                "tax_mode": "ttc",
            })
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": "chef@stockman.test",
                "name": "Chef Test",
                "business_type": "fast_food",
                "restaurant_service_mode": "counter",
                "active_store_id": store_id,
            })

            for prod in [
                {
                    "product_id": "prod_bissap",
                    "user_id": owner_id,
                    "store_id": store_id,
                    "name": "Bissap 33cl",
                    "quantity": 20.0,
                    "purchase_price": 200.0,
                    "selling_price": 500.0,
                    "production_mode": "prepped",
                    "is_active": True,
                },
                {
                    "product_id": "prod_fromage",
                    "user_id": owner_id,
                    "store_id": store_id,
                    "name": "Tranche Cheddar",
                    "quantity": 30.0,
                    "purchase_price": 150.0,
                    "selling_price": 400.0,
                    "production_mode": "prepped",
                    "is_active": True,
                },
                {
                    "product_id": "prod_burger",
                    "user_id": owner_id,
                    "store_id": store_id,
                    "name": "Menu Burger",
                    "quantity": 10.0,
                    "purchase_price": 1200.0,
                    "selling_price": 3000.0,
                    "production_mode": "prepped",
                    "is_active": True,
                    "modifier_groups": [
                        {
                            "id": "grp_cuisson",
                            "name": "Cuisson",
                            "required": True,
                            "multi_select": False,
                            "options": [
                                {"id": "opt_bien_cuit", "name": "Bien cuit", "price_delta": 0.0},
                                {"id": "opt_saignant", "name": "Saignant", "price_delta": 0.0},
                            ],
                        },
                        {
                            "id": "grp_supp",
                            "name": "Suppléments",
                            "required": False,
                            "multi_select": True,
                            "options": [
                                {
                                    "id": "opt_double_cheese",
                                    "name": "Double Cheddar",
                                    "price_delta": 500.0,
                                    "linked_product_id": "prod_fromage",
                                    "linked_quantity": 2.0,
                                }
                            ],
                        },
                    ],
                    "combo_components": [
                        {
                            "id": "cmp_boisson",
                            "label": "Boisson au choix",
                            "required": True,
                            "product_ids": ["prod_bissap"],
                        }
                    ],
                },
            ]:
                await server.db.products.insert_one(prod)

            burger_doc = await server.db.products.find_one({"product_id": "prod_burger", "user_id": owner_id})

            # 1. Missing required cooking group must fail
            with self.assertRaises(HTTPException):
                await server._resolve_and_validate_item_addons(
                    burger_doc,
                    [],
                    [{"component_id": "cmp_boisson", "product_id": "prod_bissap"}],
                    owner_id,
                )

            # 2. Selecting two options in a single-select (multi_select=False) group must fail
            with self.assertRaises(HTTPException):
                await server._resolve_and_validate_item_addons(
                    burger_doc,
                    [
                        {"group_id": "grp_cuisson", "option_id": "opt_bien_cuit"},
                        {"group_id": "grp_cuisson", "option_id": "opt_saignant"},
                    ],
                    [{"component_id": "cmp_boisson", "product_id": "prod_bissap"}],
                    owner_id,
                )

            # 3. Unknown modifier must fail
            with self.assertRaises(HTTPException):
                await server._resolve_and_validate_item_addons(
                    burger_doc,
                    [
                        {"group_id": "grp_cuisson", "option_id": "opt_bien_cuit"},
                        {"group_id": "grp_supp", "option_id": "opt_fake", "price_delta": 0},
                    ],
                    [{"component_id": "cmp_boisson", "product_id": "prod_bissap"}],
                    owner_id,
                )

            # 4. Tampered client price_delta (0) and missing price surcharge are corrected from catalog
            sale = await server.create_sale(
                server.SaleCreate(
                    items=[
                        {
                            "product_id": "prod_burger",
                            "quantity": 2,
                            "price": 3000.0,
                            "selected_modifiers": [
                                {"group_id": "grp_cuisson", "option_id": "opt_bien_cuit", "price_delta": 0},
                                {"group_id": "grp_supp", "option_id": "opt_double_cheese", "price_delta": 0},
                            ],
                            "combo_choices": [
                                {"component_id": "cmp_boisson", "product_id": "prod_bissap", "product_name": "Fake"}
                            ],
                        }
                    ],
                    payment_method="cash",
                    service_type="takeaway",
                    kitchen_sent=True,
                ),
                user,
            )

            # Unit selling price forced to 3000 + 500 = 3500 => total = 7000
            self.assertEqual(sale.total_amount, 7000.0)
            # COGS = 1200 (burger) + 2*150 (double cheddar) + 200 (bissap) = 1700 per menu
            self.assertEqual(sale.items[0].purchase_price, 1700.0)

            # Stock deducted: burger -2 => 8, fromage -4 (2 menus * 2 slices) => 26, bissap -2 => 18
            burger_after = await server.db.products.find_one({"product_id": "prod_burger", "user_id": owner_id})
            fromage_after = await server.db.products.find_one({"product_id": "prod_fromage", "user_id": owner_id})
            bissap_after = await server.db.products.find_one({"product_id": "prod_bissap", "user_id": owner_id})
            self.assertEqual(burger_after["quantity"], 8.0)
            self.assertEqual(fromage_after["quantity"], 26.0)
            self.assertEqual(bissap_after["quantity"], 18.0)

            # 5. Cancelling sale restores main product AND linked supplement + combo drink stocks
            await server.cancel_sale(
                sale.sale_id,
                server.SaleCancelRequest(reason="Erreur commande test"),
                user,
            )
            burger_restored = await server.db.products.find_one({"product_id": "prod_burger", "user_id": owner_id})
            fromage_restored = await server.db.products.find_one({"product_id": "prod_fromage", "user_id": owner_id})
            bissap_restored = await server.db.products.find_one({"product_id": "prod_bissap", "user_id": owner_id})
            self.assertEqual(burger_restored["quantity"], 10.0)
            self.assertEqual(fromage_restored["quantity"], 30.0)
            self.assertEqual(bissap_restored["quantity"], 20.0)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
