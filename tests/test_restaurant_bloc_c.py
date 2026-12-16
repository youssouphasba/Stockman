"""Bloc C — réglages, équipe PIN Starter, gating web serveur, Mobile Money.

Scénario réel : un restaurant Starter au Sénégal crée un serveur prénom/rôle/PIN
sans e-mail, bascule, applique ses réglages de service et reste en consultation
sur le web (décision serveur, pas navigateur).
"""
import asyncio
import os
import sys
import unittest
from datetime import datetime, timezone

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from starlette.requests import Request  # noqa: E402


def web_request():
    return Request({
        "type": "http", "method": "POST", "path": "/",
        "headers": [(b"x-stockman-surface", b"web")],
    })


def mobile_request():
    return Request({"type": "http", "method": "POST", "path": "/", "headers": []})


class BlocCStarterRestaurantTest(unittest.TestCase):
    def test_starter_restaurant_end_to_end(self):
        async def _run():
            owner_id = "owner_bloc_c"
            store_id = "store_bloc_c"
            owner = server.User(
                user_id=owner_id, email="patron@stockman.pro", name="Patron",
                created_at=datetime.now(timezone.utc), role="shopkeeper",
                business_type="restaurant", active_store_id=store_id, store_ids=[store_id],
                account_roles=["org_admin"], plan="starter", effective_plan="starter",
                subscription_plan="starter", effective_subscription_status="active",
                can_write_data=True, can_use_advanced_features=True,
                country_code="SN", currency="XOF",
            )
            await server.db.users.insert_one({
                "user_id": owner_id, "email": owner.email, "name": "Patron", "role": "shopkeeper",
                "business_type": "restaurant", "active_store_id": store_id, "store_ids": [store_id],
                "account_roles": ["org_admin"], "plan": "starter",
            })
            await server.db.business_accounts.insert_one({
                "account_id": "acc_bloc_c", "owner_user_id": owner_id, "plan": "starter",
                "country_code": "SN", "currency": "XOF", "store_ids": [store_id],
            })
            await server.db.stores.insert_one({
                "store_id": store_id, "user_id": owner_id, "name": "Resto Bloc C",
                "tax_enabled": False, "tax_rate": 0.0, "tax_mode": "ttc",
            })
            await server.db.products.insert_one({
                "product_id": "prod_bloc_c", "user_id": owner_id, "store_id": store_id,
                "name": "Thieboudienne", "quantity": 2.0, "purchase_price": 1000.0,
                "selling_price": 3000.0, "production_mode": "prepped", "is_active": True,
                "is_menu_item": True,
            })
            await server.db.tables.insert_one({
                "table_id": "table_bloc_c", "user_id": owner_id, "store_id": store_id,
                "name": "T1", "capacity": 4, "status": "free", "covers": 0, "current_sale_id": None,
            })

            # 1) Équipe Starter : serveur prénom/rôle/PIN, sans e-mail.
            waiter = await server.create_staff_pin_operator(
                server.StaffPinOperatorCreate(name="Awa", staff_role_preset="waiter", pos_pin="1234"),
                owner, mobile_request(),
            )
            self.assertEqual(waiter.name, "Awa")
            self.assertEqual(waiter.staff_role_preset, "waiter")
            self.assertTrue(waiter.email.endswith("@operators.stockman.local"))
            doc = await server.db.users.find_one({"user_id": waiter.user_id})
            self.assertFalse(doc["password_set"])
            self.assertTrue(doc["is_pin_operator"])

            # PIN unique : doublon refusé (409), y compris pour le propriétaire.
            with self.assertRaises(HTTPException) as ctx:
                await server.create_staff_pin_operator(
                    server.StaffPinOperatorCreate(name="Moussa", staff_role_preset="cashier", pos_pin="1234"),
                    owner, mobile_request(),
                )
            self.assertEqual(ctx.exception.status_code, 409)
            with self.assertRaises(HTTPException):
                await server.update_my_pos_pin({"pin": "1234"}, owner, mobile_request())

            # Limite Starter : 3 opérateurs max.
            await server.create_staff_pin_operator(
                server.StaffPinOperatorCreate(name="Fatou", staff_role_preset="kitchen", pos_pin="2345"), owner, mobile_request())
            await server.create_staff_pin_operator(
                server.StaffPinOperatorCreate(name="Ibra", staff_role_preset="cashier", pos_pin="3456"), owner, mobile_request())
            with self.assertRaises(HTTPException) as ctx:
                await server.create_staff_pin_operator(
                    server.StaffPinOperatorCreate(name="Trop", staff_role_preset="waiter", pos_pin="4567"), owner, mobile_request())
            self.assertEqual(ctx.exception.status_code, 403)

            # Bascule PIN vers Awa (opérateur identifié sans ambiguïté).
            from starlette.responses import Response
            token = await server.switch_operator_by_pin(
                mobile_request(), Response(), {"pin": "1234"}, owner)
            self.assertTrue(token.access_token)
            self.assertEqual(token.user.name, "Awa")

            # 2) Réglages appliqués côté serveur.
            await server.update_restaurant_settings({
                "payment_timing": "before_prep", "require_covers": True,
                "enable_call_number": False, "stockout_behavior": "block",
                "require_manager_pin_for_discount": True, "require_manager_pin_for_void": True,
                "table_status_after_pay": "cleaning",
            }, owner, mobile_request())

            def sale(**kw):
                base = {"items": [{"product_id": "prod_bloc_c", "quantity": 1}], "payment_method": "cash"}
                base.update(kw)
                return server.SaleCreate(**base)

            # Couverts obligatoires sur place.
            with self.assertRaises(HTTPException) as ctx:
                await server.create_sale(sale(status="completed", service_type="dine_in"), owner)
            self.assertEqual(ctx.exception.status_code, 400)
            # Paiement avant préparation : commande ouverte envoyée en cuisine refusée.
            with self.assertRaises(HTTPException) as ctx:
                await server.create_sale(sale(status="open", kitchen_sent=True, covers=2, table_id="table_bloc_c"), owner)
            self.assertEqual(ctx.exception.status_code, 409)
            # Rupture bloquante : quantité demandée > stock.
            with self.assertRaises(HTTPException):
                await server.create_sale(sale(items=[{"product_id": "prod_bloc_c", "quantity": 5}], covers=2), owner)
            # Mobile Money non configuré : Wave refusé même au Sénégal.
            with self.assertRaises(HTTPException):
                await server.create_sale(sale(payment_method="wave", covers=2), owner)
            # Vente comptoir payée : OK, sans numéro d'appel (réglage désactivé).
            paid = await server.create_sale(sale(covers=2, kitchen_sent=True, service_type="takeaway"), owner)
            self.assertIsNone(paid.daily_order_number)

            # Numéro d'appel réactivé : attribué.
            await server.update_restaurant_settings({"enable_call_number": True, "payment_timing": "both"}, owner, mobile_request())
            paid2 = await server.create_sale(sale(covers=2, kitchen_sent=True, service_type="takeaway"), owner)
            self.assertIsNotNone(paid2.daily_order_number)

            # PIN remise : serveur sans PIN gérant refusé, avec PIN patron accepté.
            await server.db.products.update_one({"product_id": "prod_bloc_c"}, {"$set": {"quantity": 10.0}})
            await server.update_my_pos_pin({"pin": "9999"}, owner, mobile_request())
            waiter_user = await server.build_user_from_doc(doc)
            waiter_user.business_type = "restaurant"
            waiter_user.active_store_id = store_id
            waiter_user.store_ids = [store_id]
            waiter_user.can_write_data = True
            waiter_user.can_use_advanced_features = True
            with self.assertRaises(HTTPException) as ctx:
                await server.create_sale(sale(covers=2, discount_amount=500), waiter_user)
            self.assertEqual(ctx.exception.status_code, 403)
            discounted = await server.create_sale(sale(covers=2, discount_amount=500, manager_pin="9999"), waiter_user)
            self.assertEqual(discounted.discount_amount, 500)

            # Statut après paiement : table en nettoyage.
            open_sale = await server.create_sale(
                sale(status="open", covers=3, table_id="table_bloc_c"), owner)
            await server.finalize_order(open_sale.sale_id, {"payment_method": "cash", "covers": 3}, owner)
            table = await server.db.tables.find_one({"table_id": "table_bloc_c"})
            self.assertEqual(table["status"], "cleaning")

            # 3) Gating web Starter prouvé côté serveur (org_admin compris).
            features_web = await server.get_user_features(owner, web_request())
            self.assertTrue(features_web["web_consultation_only"])
            self.assertEqual(features_web["staff_limit"], 3)
            self.assertFalse(features_web["mobile_money"]["wave"])
            with self.assertRaises(HTTPException) as ctx:
                await server.update_restaurant_settings({"enable_tips": False}, owner, web_request())
            self.assertEqual(ctx.exception.status_code, 403)
            with self.assertRaises(HTTPException):
                await server.create_staff_pin_operator(
                    server.StaffPinOperatorCreate(name="Web", staff_role_preset="waiter", pos_pin="7777"),
                    owner, web_request())
            kitchen_write = server._require_kitchen_permission("write")
            with self.assertRaises(HTTPException) as ctx:
                await kitchen_write(web_request(), owner)
            self.assertEqual(ctx.exception.status_code, 403)
            # Mobile : même propriétaire, écriture autorisée.
            ok_user = await kitchen_write(mobile_request(), owner)
            self.assertEqual(ok_user.user_id, owner_id)

            # Wave configuré par le propriétaire au Sénégal : accepté.
            await server.db.business_accounts.update_one(
                {"owner_user_id": owner_id}, {"$set": {"ecommerce_wave_phone": "+221771234567"}})
            cfg = await server._mobile_money_config(owner_id)
            self.assertTrue(cfg["wave"])
            self.assertFalse(cfg["orange_money"])
            wave_sale = await server.create_sale(sale(payment_method="wave", covers=2), owner)
            self.assertEqual(wave_sale.payment_method, "wave")
            # Hors Sénégal : plus rien, même configuré.
            await server.db.business_accounts.update_one(
                {"owner_user_id": owner_id}, {"$set": {"country_code": "FR", "currency": "EUR"}})
            cfg = await server._mobile_money_config(owner_id)
            self.assertFalse(cfg["available"] or cfg["wave"] or cfg["orange_money"])
            with self.assertRaises(HTTPException):
                await server.create_sale(sale(payment_method="wave", covers=2), owner)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
