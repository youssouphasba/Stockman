"""Bloc 1 Fournisseurs — fiabilité serveur.

Scénario réel : un commerçant au Sénégal commande chez un fournisseur
connecté. Le prix vient du catalogue fournisseur (pas du téléphone), les
transitions sont strictes, le stock fournisseur baisse à l'expédition, la
réception n'ajoute le stock qu'une fois avec un prix de vente saisi, le
profil public est limité, le chat exige une relation vérifiée et la
suppression du compte fournisseur retire son catalogue.
"""
import asyncio
import os
import sys
import unittest
import uuid
from datetime import datetime, timezone

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402
import supplier_reliability  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from starlette.requests import Request  # noqa: E402
from starlette.responses import Response  # noqa: E402


def make_user(user_id, role, name):
    return server.User(
        user_id=user_id, email=f"{user_id}@stockman.pro", name=name,
        created_at=datetime.now(timezone.utc), role=role,
        active_store_id=f"store_{user_id}", store_ids=[f"store_{user_id}"],
        account_roles=["org_admin"], plan="pro", effective_plan="pro",
        subscription_plan="pro", effective_subscription_status="active",
        can_write_data=True, can_use_advanced_features=True,
        country_code="SN", currency="XOF",
    )


class SupplierReliabilityTests(unittest.TestCase):
    def test_pure_rules(self):
        self.assertIsNone(supplier_reliability.valid_quantity(-2))
        self.assertIsNone(supplier_reliability.valid_quantity(0))
        self.assertIsNone(supplier_reliability.valid_quantity(True))
        self.assertEqual(supplier_reliability.valid_quantity(3), 3)
        self.assertIsNone(supplier_reliability.valid_price(-100))
        draft = {"supplier_user_id": "sup", "available": True, "publication_status": "draft"}
        self.assertFalse(supplier_reliability.catalog_product_orderable(draft, "sup"))
        published = {**draft, "publication_status": "published"}
        self.assertTrue(supplier_reliability.catalog_product_orderable(published, "sup"))
        self.assertFalse(supplier_reliability.catalog_product_orderable(published, "autre"))
        public = supplier_reliability.public_supplier_profile({
            "user_id": "sup", "company_name": "Grossiste Dakar", "city": "Dakar",
            "phone": "770000000", "address": "Rue secrète", "invoice_ninea": "123",
            "invoice_siren": "456", "rating_average": 4.5,
        })
        self.assertEqual(public["company_name"], "Grossiste Dakar")
        for hidden in ("phone", "address", "invoice_ninea", "invoice_siren"):
            self.assertNotIn(hidden, public)

    def test_connected_order_end_to_end(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id, other_id = f"mer_{suffix}", f"sup_{suffix}", f"oth_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            supplier = make_user(supplier_id, "supplier", "Grossiste Dakar")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email, "name": merchant.name, "role": "shopkeeper"},
                {"user_id": supplier_id, "email": supplier.email, "name": supplier.name, "role": "supplier"},
                {"user_id": other_id, "email": f"{other_id}@stockman.pro", "name": "Autre", "role": "supplier"},
            ])
            await db.supplier_profiles.insert_one({
                "user_id": supplier_id, "company_name": "Grossiste Dakar", "city": "Dakar",
                "phone": "770000000", "address": "Adresse précise", "invoice_ninea": "NINEA-SECRET",
                "categories": ["Alimentaire"], "min_order_amount": 0,
                "average_delivery_days": 2, "rating_average": 4.5, "rating_count": 3,
                "is_verified": True,
            })
            await db.catalog_products.insert_many([
                {"catalog_id": f"cata_{suffix}", "supplier_user_id": supplier_id, "name": "Riz brisé 25 kg",
                 "price": 1000, "stock_available": 10, "min_order_quantity": 2,
                 "available": True, "publication_status": "published", "category": "Alimentaire"},
                {"catalog_id": f"draft_{suffix}", "supplier_user_id": supplier_id, "name": "Brouillon",
                 "price": 500, "stock_available": 10, "min_order_quantity": 1,
                 "available": True, "publication_status": "draft"},
                {"catalog_id": f"other_{suffix}", "supplier_user_id": other_id, "name": "Produit autre",
                 "price": 500, "stock_available": 10, "min_order_quantity": 1,
                 "available": True, "publication_status": "published"},
            ])

            async def expect_reject(items):
                with self.assertRaises(HTTPException):
                    await server.create_order(server.OrderCreate(
                        supplier_id="x", supplier_user_id=supplier_id, items=items), merchant)

            await expect_reject([{"product_id": f"other_{suffix}", "quantity": 2, "unit_price": 1}])
            await expect_reject([{"product_id": f"draft_{suffix}", "quantity": 2, "unit_price": 1}])
            await expect_reject([{"product_id": f"cata_{suffix}", "quantity": -2, "unit_price": 1}])
            await expect_reject([{"product_id": f"cata_{suffix}", "quantity": 1, "unit_price": 1}])  # minimum 2
            await expect_reject([{"product_id": f"cata_{suffix}", "quantity": 99, "unit_price": 1}])  # stock

            # Prix falsifié par le téléphone (1) ignoré : catalogue = 1 000.
            created = await server.create_order(server.OrderCreate(
                supplier_id="x", supplier_user_id=supplier_id,
                items=[{"product_id": f"cata_{suffix}", "quantity": 2, "unit_price": 1}]), merchant)
            order_id = created["order_id"]
            order = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(order["total_amount"], 2000)
            item = await db.order_items.find_one({"order_id": order_id})
            self.assertEqual((item["unit_price"], item["product_name"]), (1000, "Riz brisé 25 kg"))

            # Transitions strictes des deux côtés.
            with self.assertRaises(HTTPException):
                await server.update_order_status(order_id, server.OrderStatusUpdate(status="confirmed"), merchant)
            with self.assertRaises(HTTPException):
                await server.supplier_update_order_status(order_id, server.OrderStatusUpdate(status="shipped"), supplier)
            await server.supplier_update_order_status(order_id, server.OrderStatusUpdate(status="confirmed"), supplier)
            await server.supplier_update_order_status(order_id, server.OrderStatusUpdate(status="shipped"), supplier)
            catalog = await db.catalog_products.find_one({"catalog_id": f"cata_{suffix}"})
            self.assertEqual(catalog["stock_available"], 8)
            with self.assertRaises(HTTPException):
                await server.supplier_update_order_status(order_id, server.OrderStatusUpdate(status="shipped"), supplier)
            catalog = await db.catalog_products.find_one({"catalog_id": f"cata_{suffix}"})
            self.assertEqual(catalog["stock_available"], 8, "expédition rejouée : stock décrémenté une seule fois")

            # Réception : statut seul refusé, prix de vente saisi obligatoire.
            with self.assertRaises(HTTPException):
                await server.update_order_status(order_id, server.OrderStatusUpdate(status="delivered"), merchant)
            with self.assertRaises(HTTPException):
                await server.confirm_delivery(order_id, server.ConfirmDeliveryRequest(mappings=[
                    server.DeliveryMappingItem(catalog_id=f"cata_{suffix}", create_new=True)]), merchant)
            order = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(order["status"], "shipped")

            await server.confirm_delivery(order_id, server.ConfirmDeliveryRequest(mappings=[
                server.DeliveryMappingItem(catalog_id=f"cata_{suffix}", create_new=True, selling_price=1500)]), merchant)
            product = await db.products.find_one({"user_id": merchant_id, "source_catalog_id": f"cata_{suffix}"})
            self.assertEqual((product["quantity"], product["selling_price"], product["purchase_price"]), (2, 1500, 1000))

            with self.assertRaises(HTTPException):
                await server.confirm_delivery(order_id, server.ConfirmDeliveryRequest(mappings=[
                    server.DeliveryMappingItem(catalog_id=f"cata_{suffix}", create_new=True, selling_price=1500)]), merchant)
            product = await db.products.find_one({"user_id": merchant_id, "source_catalog_id": f"cata_{suffix}"})
            self.assertEqual(product["quantity"], 2, "réception rejouée : stock ajouté une seule fois")

            # Profil public limité.
            profiles = await server.search_marketplace_suppliers(user=merchant, q="Grossiste Dakar")
            mine = [p for p in profiles if p["user_id"] == supplier_id]
            self.assertTrue(mine)
            for hidden in ("phone", "address", "invoice_ninea"):
                self.assertNotIn(hidden, mine[0])
            detail = await server.get_marketplace_supplier(supplier_id, merchant)
            self.assertNotIn("invoice_ninea", detail["profile"])

            # Chat : relation vérifiée (la commande connectée existe ici).
            convo = await server.create_or_get_conversation(partner_id=supplier_id, partner_name="Nom falsifié", user=merchant)
            self.assertEqual(convo["supplier_name"], "Grossiste Dakar")
            await server.send_message(convo["conversation_id"], server.ChatMessageCreate(content="Bonjour"), merchant)

        asyncio.run(_run())

    def test_manual_order_partial_then_final_reception_once(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id = f"man_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Manuelle")
            db = server.db
            await db.products.insert_one({
                "product_id": f"prod_{suffix}", "user_id": merchant_id,
                "store_id": merchant.active_store_id, "name": "Huile 1 L",
                "quantity": 0, "purchase_price": 800, "selling_price": 1200, "is_active": True,
            })
            await db.suppliers.insert_many([
                {"supplier_id": f"fiche_{suffix}", "user_id": merchant_id, "name": "Fournisseur manuel", "is_active": True},
                {"supplier_id": f"deleted_{suffix}", "user_id": merchant_id, "name": "Supprimé", "is_active": False},
            ])
            with self.assertRaises(HTTPException):
                await server.create_order(server.OrderCreate(
                    supplier_id=f"deleted_{suffix}",
                    items=[{"product_id": f"prod_{suffix}", "quantity": 1, "unit_price": 800}]), merchant)
            with self.assertRaises(HTTPException):
                await server.create_order(server.OrderCreate(
                    supplier_id=f"fiche_{suffix}",
                    items=[{"product_id": f"prod_{suffix}", "quantity": 1, "unit_price": -5}]), merchant)

            created = await server.create_order(server.OrderCreate(
                supplier_id=f"fiche_{suffix}",
                items=[{"product_id": f"prod_{suffix}", "quantity": 5, "unit_price": 800}]), merchant)
            order_id = created["order_id"]
            item = await db.order_items.find_one({"order_id": order_id})
            request = Request({"type": "http", "method": "PUT", "path": "/", "headers": []})

            with self.assertRaises(HTTPException):  # pending -> delivered : saut interdit
                await server.update_order_status(order_id, server.OrderStatusUpdate(status="delivered"), merchant)
            await server.update_order_status(order_id, server.OrderStatusUpdate(status="confirmed"), merchant)

            partial = server.PartialDeliveryRequest(items=[
                server.PartialDeliveryItem(item_id=item["item_id"], received_quantity=3)])
            await server.receive_partial_delivery(order_id, partial, request, merchant)
            await server.receive_partial_delivery(order_id, partial, request, merchant)  # rejeu
            product = await db.products.find_one({"product_id": f"prod_{suffix}"})
            self.assertEqual(product["quantity"], 3, "réception partielle rejouée : stock une seule fois")

            with self.assertRaises(HTTPException):  # plus que commandé
                await server.receive_partial_delivery(order_id, server.PartialDeliveryRequest(items=[
                    server.PartialDeliveryItem(item_id=item["item_id"], received_quantity=6)]), request, merchant)

            await server.update_order_status(order_id, server.OrderStatusUpdate(status="delivered"), merchant)
            product = await db.products.find_one({"product_id": f"prod_{suffix}"})
            self.assertEqual(product["quantity"], 5, "réception finale : seul le reliquat entre en stock")
            with self.assertRaises(HTTPException):
                await server.update_order_status(order_id, server.OrderStatusUpdate(status="delivered"), merchant)
            product = await db.products.find_one({"product_id": f"prod_{suffix}"})
            self.assertEqual(product["quantity"], 5)

        asyncio.run(_run())

    def test_chat_requires_relation_and_account_deletion_removes_catalog(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"chatm_{suffix}", f"chats_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Chat")
            supplier = make_user(supplier_id, "supplier", "Fournisseur Chat")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email, "name": merchant.name, "role": "shopkeeper"},
                {"user_id": supplier_id, "email": supplier.email, "name": supplier.name, "role": "supplier",
                 "password_hash": server.get_password_hash("mot-de-passe-test")},
            ])
            await db.supplier_profiles.insert_one({
                "user_id": supplier_id, "company_name": "Fournisseur Chat", "city": "Thiès"})
            await db.catalog_products.insert_one({
                "catalog_id": f"chatcata_{suffix}", "supplier_user_id": supplier_id, "name": "Sucre",
                "price": 600, "stock_available": 5, "available": True, "publication_status": "published"})

            with self.assertRaises(HTTPException):  # aucune relation
                await server.create_or_get_conversation(partner_id=supplier_id, user=merchant)

            await db.suppliers.insert_one({
                "supplier_id": f"link_{suffix}", "user_id": merchant_id,
                "linked_user_id": supplier_id, "name": "Fournisseur Chat", "is_active": True})
            convo = await server.create_or_get_conversation(partner_id=supplier_id, user=merchant)
            await server.send_message(convo["conversation_id"], server.ChatMessageCreate(content="Salam"), merchant)

            # Relation supprimée : l'envoi est bloqué.
            await db.suppliers.update_one(
                {"supplier_id": f"link_{suffix}"}, {"$set": {"is_active": False}})
            with self.assertRaises(HTTPException):
                await server.send_message(convo["conversation_id"], server.ChatMessageCreate(content="Encore là ?"), merchant)

            # Suppression du compte fournisseur : catalogue et profil retirés.
            request = Request({"type": "http", "method": "DELETE", "path": "/profile", "headers": []})
            await server.delete_account(
                server.PasswordConfirmation(password="mot-de-passe-test"), request, Response(), supplier)
            self.assertIsNone(await db.catalog_products.find_one({"supplier_user_id": supplier_id}))
            self.assertIsNone(await db.supplier_profiles.find_one({"user_id": supplier_id}))
            self.assertIsNone(await db.users.find_one({"user_id": supplier_id}))

        asyncio.run(_run())

    def test_supplier_shipping_blocked_when_stock_became_insufficient(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"shipm_{suffix}", f"ships_{suffix}"
            supplier = make_user(supplier_id, "supplier", "Fournisseur Stock")
            db = server.db
            await db.catalog_products.insert_one({
                "catalog_id": f"shipcata_{suffix}", "supplier_user_id": supplier_id, "name": "Lait",
                "price": 500, "stock_available": 1, "available": True, "publication_status": "published"})
            await db.orders.insert_one({
                "order_id": f"shipord_{suffix}", "user_id": merchant_id,
                "supplier_id": "x", "supplier_user_id": supplier_id,
                "is_connected": True, "status": "confirmed", "total_amount": 1500})
            await db.order_items.insert_one({
                "item_id": f"shipitem_{suffix}", "order_id": f"shipord_{suffix}",
                "product_id": f"shipcata_{suffix}", "product_name": "Lait",
                "quantity": 3, "unit_price": 500, "total_price": 1500})
            with self.assertRaises(HTTPException):
                await server.supplier_update_order_status(
                    f"shipord_{suffix}", server.OrderStatusUpdate(status="shipped"), supplier)
            order = await db.orders.find_one({"order_id": f"shipord_{suffix}"})
            self.assertEqual(order["status"], "confirmed", "expédition annulée proprement")
            catalog = await db.catalog_products.find_one({"catalog_id": f"shipcata_{suffix}"})
            self.assertEqual(catalog["stock_available"], 1)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
