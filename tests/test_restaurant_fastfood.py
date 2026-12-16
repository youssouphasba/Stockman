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
    FOOD_HOSPITALITY_SECTORS,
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
        self.assertEqual(server._default_restaurant_service_mode("traiteur"), "counter")
        self.assertEqual(server._default_restaurant_service_mode("restaurant"), "table")
        self.assertIsNone(server._default_restaurant_service_mode("boulangerie"))
        self.assertNotIn("boulangerie", RESTAURANT_SECTORS)
        for sec in ("restaurant", "fast_food", "boulangerie", "traiteur"):
            self.assertIn(sec, FOOD_HOSPITALITY_SECTORS)
            self.assertIn(sec, PRODUCTION_SECTORS)

    def test_four_food_profiles_have_distinct_capabilities(self):
        from datetime import datetime, timezone

        async def _run():
            def _make_user(sector: str):
                return server.User(
                    user_id=f"u_{sector}",
                    email=f"{sector}@stockman.pro",
                    name=sector,
                    created_at=datetime.now(timezone.utc),
                    role="shopkeeper",
                    business_type=sector,
                    active_store_id=f"store_{sector}",
                    store_ids=[f"store_{sector}"],
                )

            f_resto = await server.get_user_features(_make_user("restaurant"))
            self.assertTrue(f_resto["is_restaurant"])
            self.assertEqual(f_resto["restaurant_service_mode"], "table")
            self.assertEqual(f_resto["kitchen_urgency_minutes"], 15)
            self.assertTrue(f_resto["uses_tables"])
            self.assertTrue(f_resto["uses_reservations"])
            self.assertTrue(f_resto["shows_stock_alerts"])
            self.assertTrue(f_resto["shows_crm"])

            f_ff = await server.get_user_features(_make_user("fast_food"))
            self.assertTrue(f_ff["is_restaurant"])
            self.assertEqual(f_ff["restaurant_service_mode"], "counter")
            self.assertEqual(f_ff["kitchen_urgency_minutes"], 7)
            self.assertFalse(f_ff["uses_tables"])
            self.assertFalse(f_ff["uses_reservations"])
            self.assertTrue(f_ff["uses_kitchen"])
            self.assertTrue(f_ff["shows_stock_alerts"])

            f_boul = await server.get_user_features(_make_user("boulangerie"))
            self.assertFalse(f_boul["is_restaurant"])
            self.assertTrue(f_boul["has_production"])
            self.assertEqual(f_boul["food_profile"], "boulangerie")
            self.assertFalse(f_boul["uses_tables"])
            self.assertFalse(f_boul["uses_kitchen"])
            self.assertTrue(f_boul["shows_crm"])
            self.assertTrue(f_boul["shows_stock_alerts"])
            self.assertTrue(f_boul["shows_stock_inventory"])

            f_tr = await server.get_user_features(_make_user("traiteur"))
            self.assertTrue(f_tr["is_restaurant"])
            self.assertEqual(f_tr["restaurant_service_mode"], "counter")
            self.assertEqual(f_tr["kitchen_urgency_minutes"], 30)
            self.assertFalse(f_tr["uses_tables"])
            self.assertFalse(f_tr["uses_reservations"])
            self.assertTrue(f_tr["uses_kitchen"])
            self.assertTrue(f_tr["shows_crm"])
            self.assertTrue(f_tr["shows_stock_alerts"])
            self.assertTrue(f_tr["shows_stock_inventory"])

        asyncio.run(_run())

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
            self.assertEqual(sale.operator_user_id, owner_id)
            self.assertEqual(sale.operator_name, "Chef Test")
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

    def test_floor_plan_update_and_table_merge(self):
        from datetime import datetime, timezone

        async def _run():
            owner_id = "owner_merge_test"
            store_id = "store_merge_test"
            user = server.User(
                user_id=owner_id,
                email="salle@stockman.test",
                name="Gérant Salle",
                created_at=datetime.now(timezone.utc),
                role="shopkeeper",
                active_store_id=store_id,
                store_ids=[store_id],
                business_type="restaurant",
                effective_plan="pro",
                subscription_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
            )
            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Resto Plateau",
                "tax_enabled": False,
                "tax_rate": 0.0,
                "tax_mode": "ttc",
            })
            await server.db.products.insert_one({
                "product_id": "prod_thieb",
                "user_id": owner_id,
                "store_id": store_id,
                "name": "Thiéboudienne",
                "quantity": 50.0,
                "purchase_price": 1500.0,
                "selling_price": 3500.0,
                "production_mode": "prepped",
                "is_active": True,
            })

            t1 = await server.create_table(
                server.TableCreate(name="Table 1", capacity=4, zone="Terrasse", shape="round", pos_x=25.0, pos_y=40.0),
                user,
            )
            t2 = await server.create_table(
                server.TableCreate(name="Table 2", capacity=4, zone="Terrasse", shape="square", pos_x=55.0, pos_y=40.0),
                user,
            )
            self.assertEqual(t1["zone"], "Terrasse")
            self.assertEqual(t1["shape"], "round")

            updated_t1 = await server.update_table(t1["table_id"], {"pos_x": 32.0, "pos_y": 48.0, "zone": "VIP"}, user)
            self.assertEqual(updated_t1["pos_x"], 32.0)
            self.assertEqual(updated_t1["zone"], "VIP")

            # Open separate orders on t1 (2 covers, 1 dish) and t2 (3 covers, 2 dishes)
            s1 = await server.create_sale(
                server.SaleCreate(
                    items=[{"product_id": "prod_thieb", "quantity": 1}],
                    payment_method="cash",
                    status="open",
                    table_id=t1["table_id"],
                    covers=2,
                ),
                user,
            )
            s2 = await server.create_sale(
                server.SaleCreate(
                    items=[{"product_id": "prod_thieb", "quantity": 2}],
                    payment_method="cash",
                    status="open",
                    table_id=t2["table_id"],
                    covers=3,
                ),
                user,
            )

            merged = await server.merge_tables(t1["table_id"], {"source_table_ids": [t2["table_id"]]}, user)
            self.assertEqual(merged["status"], "occupied")
            self.assertEqual(merged["covers"], 5)
            self.assertEqual(merged["current_amount"], 10500.0)
            self.assertIn("Table 2", merged["merged_table_names"])

            t2_after = await server.db.tables.find_one({"table_id": t2["table_id"], "user_id": owner_id})
            self.assertEqual(t2_after["status"], "free")
            self.assertIsNone(t2_after["current_sale_id"])

            s2_after = await server.db.sales.find_one({"sale_id": s2.sale_id, "user_id": owner_id})
            self.assertEqual(s2_after["status"], "merged")
            self.assertEqual(s2_after["merged_into_sale_id"], s1.sale_id)

        asyncio.run(_run())

    def test_quick_pin_operators_and_pin_switch(self):
        from datetime import datetime, timezone
        from fastapi import HTTPException, Response
        from starlette.requests import Request

        async def _run():
            owner_id = "owner_pin_test"
            store_id = "store_pin_test"
            now = datetime.now(timezone.utc)
            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Brasserie Dakar",
            })
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": "boss@stockman.pro",
                "name": "Moussa Gérant",
                "role": "shopkeeper",
                "active_store_id": store_id,
                "store_ids": [store_id],
                "plan": "pro",
                "effective_plan": "pro",
                "created_at": now,
                "auth_version": 1,
            })
            owner_user = server.User(
                user_id=owner_id,
                email="boss@stockman.pro",
                name="Moussa Gérant",
                created_at=now,
                role="shopkeeper",
                account_roles=["org_admin"],
                active_store_id=store_id,
                store_ids=[store_id],
                effective_plan="pro",
                subscription_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
            )

            pin_res = await server.update_my_pos_pin({"pin": "2468"}, owner_user)
            self.assertTrue(pin_res["has_pos_pin"])

            feat_before = await server.get_user_features(owner_user)
            self.assertFalse(feat_before["has_staff_operators"])

            waiter = await server.create_sub_user(
                server.UserCreate(
                    email="serveur1@stockman.pro",
                    password="Password123!",
                    name="Awa Serveuse",
                    role="staff",
                    permissions={"dashboard": "read", "pos": "write", "stock": "read", "accounting": "none", "crm": "read", "suppliers": "none", "staff": "none"},
                    store_ids=[store_id],
                    staff_role_preset="waiter",
                    pos_pin="1357",
                ),
                owner_user,
            )
            self.assertTrue(waiter.has_pos_pin)
            self.assertEqual(waiter.staff_role_preset, "waiter")

            feat_after = await server.get_user_features(owner_user)
            self.assertTrue(feat_after["has_staff_operators"])

            ops = await server.list_pin_operators(owner_user)
            self.assertEqual(len(ops), 2)
            for op in ops:
                self.assertNotIn("pos_pin_hash", op)

            scope = {"type": "http", "method": "POST", "path": "/api/staff/pin-switch", "headers": [], "client": ("127.0.0.1", 12345)}
            req = Request(scope)
            resp = Response()

            with self.assertRaises(HTTPException) as ctx:
                await server.switch_operator_by_pin(req, resp, {"pin": "9999"}, owner_user)
            self.assertEqual(ctx.exception.status_code, 401)

            switched = await server.switch_operator_by_pin(req, resp, {"pin": "1357"}, owner_user)
            self.assertEqual(switched.user.user_id, waiter.user_id)
            self.assertEqual(switched.user.staff_role_preset, "waiter")
            self.assertTrue(bool(switched.access_token))

        asyncio.run(_run())

    def test_admin_can_toggle_restaurant_registration_module(self):
        from fastapi import HTTPException

        async def _run():
            # Enabled by default
            self.assertTrue(await server.platform_modules.is_restaurant_registration_enabled(server.db))
            # Admin disables restaurant module
            await server.platform_modules.save_policy(
                server.db,
                {
                    "suppliers": {"default": False, "plans": {}, "business_types": {}},
                    "restaurant": {"default": False, "plans": {}, "business_types": {}},
                },
            )
            self.assertFalse(await server.platform_modules.is_restaurant_registration_enabled(server.db))
            with self.assertRaises(HTTPException) as ctx:
                await server.require_restaurant_registration_enabled()
            self.assertEqual(ctx.exception.status_code, 403)

            # Admin re-enables restaurant module
            await server.platform_modules.save_policy(
                server.db,
                {
                    "suppliers": {"default": False, "plans": {}, "business_types": {}},
                    "restaurant": {"default": True, "plans": {}, "business_types": {}},
                },
            )
            self.assertTrue(await server.platform_modules.is_restaurant_registration_enabled(server.db))

        asyncio.run(_run())

    def test_restaurant_service_settings_persisted_and_non_admin_denied(self):
        from datetime import datetime, timezone
        import uuid
        from fastapi import HTTPException
        from starlette.requests import Request

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_{uuid.uuid4().hex[:8]}"
            store_id = f"store_{uuid.uuid4().hex[:8]}"
            await server.db.stores.insert_one({"store_id": store_id, "user_id": owner_id, "name": "Bistro Test"})
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": f"{owner_id}@stockman.pro",
                "name": "Patron",
                "role": "shopkeeper",
                "business_type": "restaurant",
                "account_roles": ["org_admin", "billing_admin"],
                "active_store_id": store_id,
                "store_ids": [store_id],
                "created_at": now,
            })

            owner_user = server.User(
                user_id=owner_id,
                email=f"{owner_id}@stockman.pro",
                name="Patron",
                role="shopkeeper",
                business_type="restaurant",
                account_roles=["org_admin", "billing_admin"],
                active_store_id=store_id,
                store_ids=[store_id],
                effective_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
                created_at=now,
            )

            updated = await server.update_restaurant_settings(
                {
                    "restaurant_service_mode": "hybrid",
                    "default_order_type": "takeaway",
                    "payment_timing": "both",
                    "kitchen_warning_minutes": 8,
                    "kitchen_urgency_minutes": 18,
                    "kitchen_stations": ["Grillade", "Four", "Boissons"],
                    "packaging_fee_amount": 250,
                    "packaging_fee_mode": "per_item",
                    "table_status_after_pay": "cleaning",
                    "require_manager_pin_for_void": True,
                    "blind_cash_close": True,
                },
                owner_user,
            )
            rs = updated["restaurant_settings"]
            self.assertEqual(rs["restaurant_service_mode"], "hybrid")
            self.assertEqual(rs["default_order_type"], "takeaway")
            self.assertEqual(rs["payment_timing"], "both")
            self.assertEqual(rs["kitchen_warning_minutes"], 8)
            self.assertEqual(rs["kitchen_urgency_minutes"], 18)
            self.assertEqual(rs["kitchen_stations"], ["Grillade", "Four", "Boissons"])
            self.assertEqual(rs["packaging_fee_amount"], 250.0)
            self.assertEqual(rs["packaging_fee_mode"], "per_item")
            self.assertEqual(rs["table_status_after_pay"], "cleaning")
            self.assertTrue(rs["require_manager_pin_for_void"])
            self.assertTrue(rs["blind_cash_close"])

            staff_user = server.User(
                user_id=f"staff_{uuid.uuid4().hex[:8]}",
                parent_user_id=owner_id,
                email="serveur@stockman.pro",
                name="Serveur",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                permissions={"pos": "write", "kitchen": "read", "settings": "none"},
                effective_permissions={"pos": "write", "kitchen": "read", "settings": "none"},
                active_store_id=store_id,
                store_ids=[store_id],
                can_write_data=True,
                created_at=now,
            )
            req = Request({"type": "http", "method": "PUT", "path": "/api/user/restaurant-settings", "headers": []})
            checker = server.require_permission("settings", "write")
            with self.assertRaises(HTTPException) as ctx:
                await checker(req, staff_user)
            self.assertEqual(ctx.exception.status_code, 403)

            # Bakery also receives restaurant_settings for packaging, call numbers & cash close
            bakery_user = server.User(
                user_id=f"bakery_{uuid.uuid4().hex[:8]}",
                email="bakery@stockman.pro",
                name="Boulangerie",
                role="shopkeeper",
                business_type="boulangerie",
                active_store_id=f"store_bak_{uuid.uuid4().hex[:6]}",
                created_at=now,
            )
            bak_features = await server.get_user_features(bakery_user)
            self.assertFalse(bak_features["is_restaurant"])
            self.assertEqual(bak_features["food_profile"], "boulangerie")
            self.assertIsNotNone(bak_features["restaurant_settings"])
            self.assertTrue(bak_features["restaurant_settings"]["enable_call_number"])

        asyncio.run(_run())

    def test_finalize_order_respects_table_status_after_pay_and_packaging_fee(self):
        from datetime import datetime, timezone
        import uuid

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_{uuid.uuid4().hex[:8]}"
            store_id = f"store_{uuid.uuid4().hex[:8]}"
            table_id = f"tbl_{uuid.uuid4().hex[:8]}"
            prod_id = f"prod_{uuid.uuid4().hex[:8]}"
            sale_id = f"sale_{uuid.uuid4().hex[:8]}"

            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Resto Clean Test",
                "restaurant_settings": {"table_status_after_pay": "cleaning"},
            })
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": f"{owner_id}@stockman.pro",
                "name": "Boss",
                "role": "shopkeeper",
                "business_type": "restaurant",
                "active_store_id": store_id,
                "created_at": now,
            })
            await server.db.products.insert_one({
                "product_id": prod_id,
                "user_id": owner_id,
                "store_id": store_id,
                "name": "Thiéboudienne",
                "selling_price": 2500.0,
                "purchase_price": 1000.0,
                "quantity": 20,
                "is_active": True,
            })
            await server.db.tables.insert_one({
                "table_id": table_id,
                "user_id": owner_id,
                "store_id": store_id,
                "name": "Table 4",
                "status": "occupied",
                "current_sale_id": sale_id,
            })
            await server.db.sales.insert_one({
                "sale_id": sale_id,
                "user_id": owner_id,
                "store_id": store_id,
                "table_id": table_id,
                "status": "open",
                "tax_mode": "ttc",
                "items": [{
                    "product_id": prod_id,
                    "product_name": "Thiéboudienne",
                    "quantity": 1,
                    "purchase_price": 1000.0,
                    "selling_price": 2500.0,
                    "total": 2500.0,
                }],
            })

            owner_user = server.User(
                user_id=owner_id,
                email=f"{owner_id}@stockman.pro",
                name="Boss",
                role="shopkeeper",
                business_type="restaurant",
                account_roles=["org_admin"],
                active_store_id=store_id,
                store_ids=[store_id],
                effective_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
                created_at=now,
            )

            finalized = await server.finalize_order(
                sale_id,
                {"payment_method": "cash", "packaging_fee": 200.0},
                owner_user,
            )
            self.assertEqual(finalized["packaging_fee"], 200.0)
            self.assertEqual(finalized["total_amount"], 2700.0)

            table_after = await server.db.tables.find_one({"table_id": table_id}, {"_id": 0})
            self.assertEqual(table_after["status"], "cleaning")

        asyncio.run(_run())

    def test_void_item_requires_manager_pin_when_enabled(self):
        from datetime import datetime, timezone
        import uuid
        from fastapi import HTTPException

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_{uuid.uuid4().hex[:8]}"
            store_id = f"store_{uuid.uuid4().hex[:8]}"
            sale_id = f"sale_{uuid.uuid4().hex[:8]}"

            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Resto PIN Void",
                "restaurant_settings": {"require_manager_pin_for_void": True},
            })
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": f"{owner_id}@stockman.pro",
                "name": "Directeur",
                "role": "shopkeeper",
                "business_type": "restaurant",
                "active_store_id": store_id,
                "pos_pin_hash": server.pwd_context.hash("4321"),
                "has_pos_pin": True,
                "created_at": now,
            })
            await server.db.sales.insert_one({
                "sale_id": sale_id,
                "user_id": owner_id,
                "store_id": store_id,
                "status": "open",
                "tax_mode": "ttc",
                "items": [{
                    "product_id": "p1",
                    "product_name": "Yassa Poulet",
                    "quantity": 1,
                    "purchase_price": 1000.0,
                    "selling_price": 3000.0,
                    "total": 3000.0,
                }],
            })

            waiter_user = server.User(
                user_id=f"waiter_{uuid.uuid4().hex[:8]}",
                parent_user_id=owner_id,
                email="waiter_void@stockman.pro",
                name="Ibrahima Serveur",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                permissions={"pos": "write", "kitchen": "read", "staff": "none"},
                effective_permissions={"pos": "write", "kitchen": "read", "staff": "none"},
                staff_role_preset="waiter",
                active_store_id=store_id,
                store_ids=[store_id],
                can_write_data=True,
                created_at=now,
            )

            # Missing PIN -> 403
            with self.assertRaises(HTTPException) as ctx:
                await server.void_item_in_open_order(sale_id, 0, {"reason": "Erreur"}, waiter_user)
            self.assertEqual(ctx.exception.status_code, 403)

            # Wrong PIN -> 403
            with self.assertRaises(HTTPException) as ctx2:
                await server.void_item_in_open_order(sale_id, 0, {"reason": "Erreur", "manager_pin": "0000"}, waiter_user)
            self.assertEqual(ctx2.exception.status_code, 403)

            # Valid owner PIN -> 200
            updated = await server.void_item_in_open_order(
                sale_id,
                0,
                {"reason": "Rupture", "manager_pin": "4321"},
                waiter_user,
            )
            self.assertTrue(updated["items"][0]["voided"])
            self.assertEqual(updated["items"][0]["void_authorized_by"], "Directeur")
            self.assertEqual(updated["total_amount"], 0.0)

        asyncio.run(_run())

    def test_kitchen_permission_strict_and_legacy_fallback(self):
        from datetime import datetime, timezone
        import uuid
        from fastapi import HTTPException
        from starlette.requests import Request

        async def _run():
            now = datetime.now(timezone.utc)
            req = Request({"type": "http", "method": "GET", "path": "/api/kitchen/pending", "headers": []})
            read_guard = server._require_kitchen_permission("read")
            write_guard = server._require_kitchen_permission("write")

            waiter_no_kitchen = server.User(
                user_id=f"u1_{uuid.uuid4().hex[:6]}",
                parent_user_id="owner_x",
                email="nokitchen@stockman.pro",
                name="Caissier Sans Cuisine",
                role="staff",
                account_roles=[],
                permissions={"pos": "write", "kitchen": "none"},
                effective_permissions={"pos": "write", "kitchen": "none"},
                can_write_data=True,
                created_at=now,
            )
            with self.assertRaises(HTTPException) as ctx_none:
                await read_guard(req, waiter_no_kitchen)
            self.assertEqual(ctx_none.exception.status_code, 403)

            cook_write = server.User(
                user_id=f"u2_{uuid.uuid4().hex[:6]}",
                parent_user_id="owner_x",
                email="cook@stockman.pro",
                name="Cheffe Fatou",
                role="staff",
                account_roles=[],
                permissions={"pos": "none", "kitchen": "write"},
                effective_permissions={"pos": "none", "kitchen": "write"},
                can_write_data=True,
                created_at=now,
            )
            self.assertEqual((await read_guard(req, cook_write)).user_id, cook_write.user_id)
            self.assertEqual((await write_guard(req, cook_write)).user_id, cook_write.user_id)

            # Legacy staff created before 'kitchen' permission key existed falls back to 'pos'
            legacy_staff = server.User(
                user_id=f"u3_{uuid.uuid4().hex[:6]}",
                parent_user_id="owner_x",
                email="legacy@stockman.pro",
                name="Ancien Serveur",
                role="staff",
                account_roles=[],
                permissions={"pos": "write"},
                effective_permissions={"pos": "write"},
                can_write_data=True,
                created_at=now,
            )
            self.assertEqual((await read_guard(req, legacy_staff)).user_id, legacy_staff.user_id)

        asyncio.run(_run())

    def test_palier1_aliases_store_isolation_stockout_discount_pin_and_recipe_perm(self):
        from datetime import datetime, timezone
        import uuid
        from fastapi import HTTPException

        # 1. Extended hospitality aliases
        self.assertEqual(normalize_sector("café"), "restaurant")
        self.assertEqual(normalize_sector("bar"), "restaurant")
        self.assertEqual(normalize_sector("cantine"), "restaurant")
        self.assertEqual(normalize_sector("grillade"), "restaurant")
        self.assertEqual(normalize_sector("food truck"), "fast_food")

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_{uuid.uuid4().hex[:8]}"
            store_a = f"store_a_{uuid.uuid4().hex[:6]}"
            store_b = f"store_b_{uuid.uuid4().hex[:6]}"
            prod_zero = f"prod_zero_{uuid.uuid4().hex[:6]}"
            prod_ok = f"prod_ok_{uuid.uuid4().hex[:6]}"

            await server.db.stores.insert_one({"store_id": store_a, "user_id": owner_id, "name": "Resto A"})
            await server.db.stores.insert_one({"store_id": store_b, "user_id": owner_id, "name": "Resto B"})
            await server.db.users.insert_one({
                "user_id": owner_id,
                "email": f"{owner_id}@stockman.pro",
                "name": "Gérant Multi",
                "role": "shopkeeper",
                "business_type": "restaurant",
                "account_roles": ["org_admin", "billing_admin"],
                "active_store_id": store_a,
                "store_ids": [store_a, store_b],
                "pos_pin_hash": server.pwd_context.hash("5678"),
                "has_pos_pin": True,
                "created_at": now,
            })

            owner_a = server.User(
                user_id=owner_id,
                email=f"{owner_id}@stockman.pro",
                name="Gérant Multi",
                role="shopkeeper",
                business_type="restaurant",
                account_roles=["org_admin", "billing_admin"],
                active_store_id=store_a,
                store_ids=[store_a, store_b],
                effective_plan="pro",
                effective_subscription_status="active",
                can_write_data=True,
                can_use_advanced_features=True,
                created_at=now,
            )
            owner_b = owner_a.model_copy(update={"active_store_id": store_b})

            # 2. Invalid numeric input returns 400 (not 500)
            with self.assertRaises(HTTPException) as ctx_bad:
                await server.update_restaurant_settings({"kitchen_urgency_minutes": "abc"}, owner_a)
            self.assertEqual(ctx_bad.exception.status_code, 400)

            # 3. Store A update does NOT contaminate Store B
            await server.update_restaurant_settings(
                {
                    "restaurant_service_mode": "counter",
                    "stockout_behavior": "block",
                    "require_manager_pin_for_discount": True,
                },
                owner_a,
            )
            feat_a = await server.get_user_features(owner_a)
            feat_b = await server.get_user_features(owner_b)
            self.assertEqual(feat_a["restaurant_service_mode"], "counter")
            self.assertEqual(feat_a["restaurant_settings"]["stockout_behavior"], "block")
            self.assertEqual(feat_b["restaurant_service_mode"], "table")
            self.assertEqual(feat_b["restaurant_settings"]["stockout_behavior"], "warn")

            # 4. stockout_behavior == "block" rejects out-of-stock prepped dish
            await server.db.products.insert_one({
                "product_id": prod_zero,
                "user_id": owner_id,
                "store_id": store_a,
                "name": "Tiep Épuisé",
                "selling_price": 2500.0,
                "purchase_price": 1000.0,
                "quantity": 0,
                "production_mode": "prepped",
                "is_active": True,
            })
            await server.db.products.insert_one({
                "product_id": prod_ok,
                "user_id": owner_id,
                "store_id": store_a,
                "name": "Yassa Dispo",
                "selling_price": 3000.0,
                "purchase_price": 1200.0,
                "quantity": 10,
                "production_mode": "prepped",
                "is_active": True,
            })

            with self.assertRaises(HTTPException) as ctx_stock:
                await server.create_sale(
                    server.SaleCreate(items=[{"product_id": prod_zero, "quantity": 1}], payment_method="cash"),
                    owner_a,
                )
            self.assertEqual(ctx_stock.exception.status_code, 400)

            # 5. require_manager_pin_for_discount blocks waiter discount without PIN and allows with owner PIN
            waiter_a = server.User(
                user_id=f"waiter_{uuid.uuid4().hex[:6]}",
                parent_user_id=owner_id,
                email="waiter_disc@stockman.pro",
                name="Serveur Test",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                permissions={"pos": "write", "kitchen": "read", "stock": "write", "staff": "none"},
                effective_permissions={"pos": "write", "kitchen": "read", "stock": "write", "staff": "none"},
                staff_role_preset="waiter",
                active_store_id=store_a,
                store_ids=[store_a],
                can_write_data=True,
                created_at=now,
            )

            with self.assertRaises(HTTPException) as ctx_disc:
                await server.create_sale(
                    server.SaleCreate(
                        items=[{"product_id": prod_ok, "quantity": 1}],
                        discount_amount=500.0,
                        payment_method="cash",
                    ),
                    waiter_a,
                )
            self.assertEqual(ctx_disc.exception.status_code, 403)

            ok_sale = await server.create_sale(
                server.SaleCreate(
                    items=[{"product_id": prod_ok, "quantity": 1}],
                    discount_amount=500.0,
                    payment_method="cash",
                    manager_pin="5678",
                ),
                waiter_a,
            )
            self.assertEqual(ok_sale.total_amount, 2500.0)

            # 6. Staff with stock:write can create a recipe (fixed nonexistent 'products' module bug)
            created_recipe = await server.create_recipe(
                server.RecipeCreate(
                    name="Recette Yassa",
                    output_quantity=1,
                    output_unit="portion",
                    ingredients=[{"product_id": prod_ok, "quantity": 1, "unit": "piece"}],
                ),
                waiter_a,
            )
            self.assertEqual(created_recipe["name"], "Recette Yassa")

        asyncio.run(_run())



    def test_palier2_and_3_bill_recall_toggle86_validation_and_stats(self):
        import uuid
        from datetime import datetime, timezone
        from fastapi import HTTPException

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_p3_{uuid.uuid4().hex[:6]}"
            store_id = f"store_p3_{uuid.uuid4().hex[:6]}"
            owner = server.User(
                user_id=owner_id,
                email="owner_p3@stockman.pro",
                name="Chef Patron",
                role="shopkeeper",
                business_type="restaurant",
                account_roles=["restaurant"],
                active_store_id=store_id,
                store_ids=[store_id],
                plan="enterprise",
                can_write_data=True,
                created_at=now,
            )
            no_pos_staff = server.User(
                user_id=f"staff_nopos_{uuid.uuid4().hex[:6]}",
                parent_user_id=owner_id,
                email="nopos@stockman.pro",
                name="Sans POS",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                permissions={"pos": "none", "kitchen": "read", "stock": "none"},
                effective_permissions={"pos": "none", "kitchen": "read", "stock": "none"},
                active_store_id=store_id,
                store_ids=[store_id],
                can_write_data=True,
                created_at=now,
            )
            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Table P3",
                "business_type": "restaurant",
            })

            # 1. Validation & permissions
            with self.assertRaises(HTTPException) as ctx_cap:
                await server.create_table(server.TableCreate(name="Bad Table", capacity=0), owner)
            self.assertEqual(ctx_cap.exception.status_code, 400)

            with self.assertRaises(HTTPException) as ctx_perm:
                await server.require_permission("pos", "read")(None, user=no_pos_staff)
            self.assertEqual(ctx_perm.exception.status_code, 403)

            # Staff with kitchen:read can read tables via require_any_read("pos", "kitchen"),
            # while staff with neither pos nor kitchen is denied (403)
            neither_staff = no_pos_staff.model_copy(update={
                "permissions": {"pos": "none", "kitchen": "none", "stock": "none"},
                "effective_permissions": {"pos": "none", "kitchen": "none", "stock": "none"},
            })
            with self.assertRaises(HTTPException) as ctx_res_perm:
                await server.require_any_read("pos", "kitchen")(None, user=neither_staff)
            self.assertEqual(ctx_res_perm.exception.status_code, 403)

            # 2. Table seat -> waiter_name, bill -> bill_requested, free -> clears waiter_name
            tb = await server.create_table(server.TableCreate(name="T-P3", capacity=4), owner)
            seated = await server.table_action(tb["table_id"], "seat", {"covers": 3}, owner)
            self.assertEqual(seated["status"], "occupied")
            self.assertEqual(seated["waiter_name"], "Chef Patron")

            billed = await server.table_action(tb["table_id"], "bill", {}, owner)
            self.assertEqual(billed["status"], "bill_requested")

            # 3. 86 toggle blocks sale, toggling back allows sale
            prod_id = f"prod_p3_{uuid.uuid4().hex[:6]}"
            await server.db.products.insert_one({
                "product_id": prod_id,
                "user_id": owner_id,
                "store_id": store_id,
                "name": "Thiéboudienne Spécial",
                "selling_price": 3500.0,
                "purchase_price": 1500.0,
                "quantity": 10,
                "production_mode": "made_to_order",
                "is_active": True,
            })

            t86_on = await server.toggle_kitchen_product_86(prod_id, {}, owner)
            self.assertTrue(t86_on["is_sold_out"])
            with self.assertRaises(HTTPException) as ctx_86:
                await server.create_sale(
                    server.SaleCreate(items=[{"product_id": prod_id, "quantity": 1}], payment_method="cash"),
                    owner,
                )
            self.assertEqual(ctx_86.exception.status_code, 400)

            t86_off = await server.toggle_kitchen_product_86(prod_id, {}, owner)
            self.assertFalse(t86_off["is_sold_out"])

            # Invalid SaleCreate status / service_type rejected
            with self.assertRaises(HTTPException) as ctx_st:
                await server.create_sale(
                    server.SaleCreate(items=[{"product_id": prod_id, "quantity": 1}], status="bogus"),
                    owner,
                )
            self.assertEqual(ctx_st.exception.status_code, 400)

            with self.assertRaises(HTTPException) as ctx_sv:
                await server.create_sale(
                    server.SaleCreate(items=[{"product_id": prod_id, "quantity": 1}], service_type="invalid_mode"),
                    owner,
                )
            self.assertEqual(ctx_sv.exception.status_code, 400)

            # 4. KDS serve -> ready -> recall -> pending
            open_sale = await server.create_sale(
                server.SaleCreate(
                    items=[{"product_id": prod_id, "quantity": 2}],
                    status="open",
                    table_id=tb["table_id"],
                    covers=2,
                    service_type="dine_in",
                ),
                owner,
            )
            await server.send_to_kitchen(open_sale.sale_id, owner)
            await server.serve_order(open_sale.sale_id, owner)
            recalled = await server.recall_kitchen_order(open_sale.sale_id, owner)
            self.assertEqual(recalled["sale_id"], open_sale.sale_id)
            pending_list = await server.get_kitchen_pending(None, owner)
            self.assertTrue(any(p["sale_id"] == open_sale.sale_id for p in pending_list))

            # 5. Stats period & voided exclusion & bill_requested counted in tables_occupied
            await server.db.tables.update_one(
                {"table_id": tb["table_id"]},
                {"$set": {"status": "bill_requested"}},
            )
            await server.db.sales.insert_one({
                "sale_id": f"sale_stats_{uuid.uuid4().hex[:6]}",
                "user_id": owner_id,
                "store_id": store_id,
                "status": "completed",
                "total_amount": 3500.0,
                "covers": 2,
                "items": [
                    {"product_id": prod_id, "product_name": "Thiéboudienne Spécial", "quantity": 1, "total": 3500.0},
                    {"product_id": prod_id, "product_name": "Plat Annulé", "quantity": 5, "total": 0.0, "voided": True},
                ],
                "created_at": now,
            })
            stats = await server.get_restaurant_stats("7d", owner)
            self.assertEqual(stats["period"], "7d")
            self.assertEqual(stats["tables_occupied"], 1)
            dish_names = [d["name"] for d in stats["top_dishes"]]
            self.assertIn("Thiéboudienne Spécial", dish_names)
            self.assertNotIn("Plat Annulé", dish_names)

            # Freeing table with an open order raises 409; after closing the order, freeing clears waiter_name
            with self.assertRaises(HTTPException) as ctx_free:
                await server.table_action(tb["table_id"], "free", {}, owner)
            self.assertEqual(ctx_free.exception.status_code, 409)

            await server.db.sales.update_one({"sale_id": open_sale.sale_id}, {"$set": {"status": "completed"}})
            await server.db.tables.update_one({"table_id": tb["table_id"]}, {"$set": {"current_sale_id": None}})
            freed = await server.table_action(tb["table_id"], "free", {}, owner)
            self.assertEqual(freed["status"], "free")
            self.assertIsNone(freed["waiter_name"])

        asyncio.run(_run())



    def test_palier4_fiscal_ledger_z_closure_and_food_cost(self):
        import uuid
        from datetime import datetime, timezone
        from fastapi import HTTPException

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_p4_{uuid.uuid4().hex[:6]}"
            store_id = f"store_p4_{uuid.uuid4().hex[:6]}"
            owner = server.User(
                user_id=owner_id,
                email="owner_p4@stockman.pro",
                name="Gérant P4",
                role="shopkeeper",
                business_type="restaurant",
                country_code="SN",
                account_roles=["restaurant"],
                active_store_id=store_id,
                store_ids=[store_id],
                plan="enterprise",
                can_write_data=True,
                created_at=now,
            )
            await server.db.users.insert_one({
                "user_id": owner_id,
                "business_type": "restaurant",
                "country_code": "SN",
            })
            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Le Dakar P4",
                "business_type": "restaurant",
            })

            # 1. Fiscal ledger is now enabled for restaurants (returns Africa/Dakar, not None)
            tz = await server._fiscal_ledger_timezone(owner_id)
            self.assertEqual(tz, "Africa/Dakar")

            # 2. Open cash session with 20 000 FCFA
            opened = await server.open_restaurant_cash_session(
                {"opening_cash": 20000, "service_label": "Service Midi"},
                owner,
            )
            self.assertTrue(opened["open"])
            self.assertEqual(opened["session"]["opening_cash"], 20000.0)

            # Second open while already open raises 409
            with self.assertRaises(HTTPException) as ctx_dup:
                await server.open_restaurant_cash_session({"opening_cash": 10000}, owner)
            self.assertEqual(ctx_dup.exception.status_code, 409)

            # Insert a completed sale with food cost (selling 10000, purchase 3000 -> 30% food cost)
            await server.db.sales.insert_one({
                "sale_id": f"sale_p4_{uuid.uuid4().hex[:6]}",
                "user_id": owner_id,
                "store_id": store_id,
                "status": "completed",
                "service_type": "dine_in",
                "payment_method": "cash",
                "total_amount": 10000.0,
                "covers": 2,
                "tip_amount": 500.0,
                "discount_amount": 0.0,
                "items": [
                    {"product_id": "p1", "product_name": "Yassa Poulet", "quantity": 2, "selling_price": 5000.0, "purchase_price": 1500.0, "total": 10000.0},
                ],
                "created_at": datetime.now(timezone.utc),
            })

            # 3. Current session summary & stats expose food_cost_percent = 30.0 & expected_cash = 30000
            cur = await server.get_current_restaurant_cash_session(owner)
            self.assertTrue(cur["open"])
            self.assertEqual(cur["summary"]["food_cost_percent"], 30.0)
            self.assertEqual(cur["summary"]["expected_cash"], 30000.0)
            self.assertEqual(cur["summary"]["tips_total"], 500.0)

            stats = await server.get_restaurant_stats("today", owner)
            self.assertEqual(stats["food_cost_percent"], 30.0)
            self.assertEqual(stats["avg_per_cover"], 5000)
            self.assertEqual(stats["channel_breakdown"]["dine_in"]["count"], 1)

            # 4. Close session with 29 500 counted -> variance = -500 and immutable Z-YYYY-0001
            z = await server.close_restaurant_cash_session({"counted_cash": 29500, "notes": "Monnaie manquante"}, owner)
            self.assertTrue(z["z_number"].startswith(f"Z-{now.year}-"))
            self.assertEqual(z["expected_cash"], 30000.0)
            self.assertEqual(z["counted_cash"], 29500.0)
            self.assertEqual(z["cash_variance"], -500.0)

            # Session is now closed and Z report appears in history
            cur_after = await server.get_current_restaurant_cash_session(owner)
            self.assertFalse(cur_after["open"])
            z_list = await server.list_restaurant_z_reports(owner)
            self.assertEqual(len(z_list), 1)
            self.assertEqual(z_list[0]["z_number"], z["z_number"])

        asyncio.run(_run())



    def test_hardening_manager_settings_z_chain_preopen_table_and_86_add_items(self):
        import uuid
        from datetime import datetime, timedelta, timezone
        from fastapi import HTTPException

        async def _run():
            now = datetime.now(timezone.utc)
            owner_id = f"owner_hard_{uuid.uuid4().hex[:6]}"
            store_id = f"store_hard_{uuid.uuid4().hex[:6]}"
            owner = server.User(
                user_id=owner_id,
                email="owner_hard@stockman.pro",
                name="Patron Hard",
                role="shopkeeper",
                business_type="restaurant",
                account_roles=["restaurant"],
                active_store_id=store_id,
                store_ids=[store_id],
                plan="enterprise",
                can_write_data=True,
                created_at=now,
            )
            manager = server.User(
                user_id=f"mgr_hard_{uuid.uuid4().hex[:6]}",
                parent_user_id=owner_id,
                email="mgr_hard@stockman.pro",
                name="Gérant Non-Proprio",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                staff_role_preset="manager",
                permissions={"pos": "write", "kitchen": "write", "stock": "write", "staff": "write"},
                effective_permissions={"pos": "write", "kitchen": "write", "stock": "write", "staff": "write"},
                active_store_id=store_id,
                store_ids=[store_id],
                can_write_data=True,
                created_at=now,
            )
            waiter = server.User(
                user_id=f"waiter_hard_{uuid.uuid4().hex[:6]}",
                parent_user_id=owner_id,
                email="waiter_hard@stockman.pro",
                name="Serveur Simple",
                role="staff",
                business_type="restaurant",
                account_roles=[],
                staff_role_preset="waiter",
                permissions={"pos": "write", "kitchen": "read", "stock": "none", "staff": "none"},
                effective_permissions={"pos": "write", "kitchen": "read", "stock": "none", "staff": "none"},
                active_store_id=store_id,
                store_ids=[store_id],
                can_write_data=True,
                created_at=now,
            )
            await server.db.stores.insert_one({
                "store_id": store_id,
                "user_id": owner_id,
                "name": "Resto Hard",
                "business_type": "restaurant",
            })

            # 1. Non-owner manager CAN update restaurant settings; regular waiter gets 403
            updated = await server.update_restaurant_settings({"blind_cash_close": True}, manager)
            self.assertTrue(updated["restaurant_settings"]["blind_cash_close"])

            with self.assertRaises(HTTPException) as ctx_waiter:
                await server.update_restaurant_settings({"blind_cash_close": False}, waiter)
            self.assertEqual(ctx_waiter.exception.status_code, 403)

            # 2. Product model preserves is_sold_out & add_items_to_order blocks 86'd items
            prod_id = f"prod_hard_{uuid.uuid4().hex[:6]}"
            prod_doc = {
                "product_id": prod_id,
                "user_id": owner_id,
                "store_id": store_id,
                "name": "Mafé Bœuf",
                "selling_price": 4000.0,
                "purchase_price": 1600.0,
                "quantity": 10,
                "production_mode": "made_to_order",
                "is_menu_item": True,
                "is_sold_out": False,
                "is_active": True,
            }
            await server.db.products.insert_one(prod_doc)

            # Open table order BEFORE opening cash session (created 10 minutes earlier)
            open_sale = await server.create_sale(
                server.SaleCreate(
                    items=[{"product_id": prod_id, "quantity": 1}],
                    status="open",
                    service_type="dine_in",
                ),
                owner,
            )
            await server.db.sales.update_one(
                {"sale_id": open_sale.sale_id},
                {"$set": {"created_at": now - timedelta(minutes=10)}},
            )

            # Mark dish 86 -> Product model keeps is_sold_out=True & add_items_to_order rejects with 400
            await server.toggle_kitchen_product_86(prod_id, {"is_sold_out": True}, owner)
            reloaded_doc = await server.db.products.find_one({"product_id": prod_id}, {"_id": 0})
            self.assertTrue(server.Product(**reloaded_doc).is_sold_out)

            with self.assertRaises(HTTPException) as ctx_add86:
                await server.add_items_to_order(
                    open_sale.sale_id,
                    {"items": [{"product_id": prod_id, "quantity": 1}]},
                    owner,
                )
            self.assertEqual(ctx_add86.exception.status_code, 400)

            # 3. Open cash session AFTER table was created, then finalize table -> included in Z!
            await server.open_restaurant_cash_session({"opening_cash": 10000, "service_label": "Midi"}, owner)
            await server.finalize_order(open_sale.sale_id, {"payment_method": "cash"}, owner)

            z1 = await server.close_restaurant_cash_session({"counted_cash": 14000}, owner)
            self.assertEqual(z1["summary"]["total_revenue"], 4000.0)
            self.assertEqual(z1["expected_cash"], 14000.0)
            self.assertEqual(z1["cash_variance"], 0.0)
            self.assertEqual(len(z1["hash"]), 64)
            self.assertEqual(z1["prev_hash"], "0" * 64)

            # 4. Second Z report chains hash to z1 and increments atomic z_number
            await server.open_restaurant_cash_session({"opening_cash": 5000, "service_label": "Soir"}, owner)
            z2 = await server.close_restaurant_cash_session({"counted_cash": 5000}, owner)
            self.assertEqual(z2["prev_hash"], z1["hash"])
            self.assertNotEqual(z2["z_number"], z1["z_number"])
            self.assertEqual(z2["seq"], z1["seq"] + 1)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
