"""Bloc 4 fournisseurs : clarté d'usage (Sénégal, FCFA)."""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import supplier_experience as exp

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)


def test_checklist_empty_profile_next_step_profile():
    result = exp.onboarding_checklist(None, [], [])
    assert result["country_label"] == "Sénégal"
    assert result["currency_label"] == "FCFA"
    assert result["complete"] is False
    assert result["next_step"]["key"] == "profile"
    labels = [s["label"] for s in result["steps"]]
    assert any("photo" in label for label in labels)


def test_checklist_complete_without_optional_payment():
    profile = {"company_name": "Grossiste Dakar", "phone": "77 000 00 00", "city": "Dakar"}
    catalog = [{"name": "Riz", "price": 15000, "stock_available": 10,
                "image_url": "https://example.com/riz.jpg", "publication_status": "published"}]
    orders = [{"order_id": "ord_1", "status": "delivered"}]
    result = exp.onboarding_checklist(profile, catalog, orders, linked_merchants=1)
    assert result["complete"] is True
    # Wave/Orange Money restent optionnels : aucun bouton imposé.
    payment = [s for s in result["steps"] if s["key"] == "payment"][0]
    assert payment["done"] is False and payment["optional"] is True


def test_dashboard_actions_old_pending_first_and_clickable():
    orders = [
        {"order_id": "ord_old", "status": "pending", "created_at": NOW - timedelta(days=5)},
        {"order_id": "ord_new", "status": "pending", "created_at": NOW - timedelta(hours=2)},
        {"order_id": "ord_conf", "status": "confirmed", "created_at": NOW - timedelta(days=1)},
    ]
    checklist = exp.onboarding_checklist(None, [], orders)
    actions = exp.dashboard_actions(checklist, orders, unread_messages=2,
                                    unpaid_invoices=1, now=NOW)
    assert actions[0]["key"] == "old_pending_orders"
    assert actions[0]["count"] == 1 and actions[0]["action"] == "orders"
    keys = [a["key"] for a in actions]
    assert "orders_to_ship" in keys and "unread_messages" in keys
    assert "unpaid_invoices" in keys
    assert all(a["action"] for a in actions)


def test_old_pending_always_visible_oldest_first():
    orders = [
        {"order_id": "recent", "status": "delivered", "created_at": NOW},
        {"order_id": "old_pending", "status": "pending", "created_at": NOW - timedelta(days=30)},
        {"order_id": "new_pending", "status": "pending", "created_at": NOW - timedelta(hours=1)},
    ]
    visible = exp.sort_orders_visible(orders, now=NOW)
    assert [o["order_id"] for o in visible] == ["old_pending", "new_pending", "recent"]
    assert visible[0]["is_old_pending"] is True
    assert visible[0]["pending_age_days"] == 30


def test_delivery_detail_address_phone_and_next_step_after_shipping():
    order = {"status": "shipped", "delivery_address": "Rue 10, Médina",
             "delivery_city": "Dakar", "delivery_phone": "77 123 45 67"}
    detail = exp.delivery_detail(order, viewer_role="supplier")
    assert detail["delivery_address"] == "Rue 10, Médina"
    assert detail["delivery_phone"] == "77 123 45 67"
    assert detail["delivery_complete"] is True
    assert "validée par le commerçant" in detail["next_step"]
    merchant_view = exp.delivery_detail(order, viewer_role="merchant")
    assert "réceptionnez" in merchant_view["next_step"]


def test_delivery_detail_missing_never_invented():
    detail = exp.delivery_detail({"status": "pending"}, merchant={"name": "Boutique A"})
    assert detail["delivery_address"] == "" and detail["delivery_phone"] == ""
    assert detail["delivery_complete"] is False
    assert "adresse de livraison" in detail["delivery_missing"]


def test_purchase_order_text_fcfa_ready_to_send():
    order = {"order_id": "ord_42", "status": "pending", "total_amount": 30000,
             "expected_delivery": NOW + timedelta(days=2)}
    items = [{"product_name": "Sac de riz", "quantity": 2, "unit_price": 15000,
              "total_price": 30000}]
    text = exp.purchase_order_text(order, items, "Grossiste Dakar", "Boutique A",
                                   {"delivery_address": "Médina", "delivery_city": "Dakar",
                                    "delivery_phone": "77 123 45 67"})
    assert "Bon de commande ord_42" in text
    assert "30 000 FCFA" in text
    assert "Adresse de livraison : Médina, Dakar" in text
    assert "€" not in text


def test_duplicates_alert_and_merge_without_loss():
    fiches = [
        {"supplier_id": "s1", "name": "Grossiste Dakar", "phone": "+221 77 123 45 67",
         "email": "", "products_supplied": "Riz", "is_active": True},
        {"supplier_id": "s2", "name": "grossiste dakar", "phone": "771234567",
         "email": "contact@example.com", "products_supplied": "Huile",
         "linked_user_id": "user_9", "is_active": True},
        {"supplier_id": "s3", "name": "Autre", "phone": "78 000 00 00", "is_active": True},
    ]
    pairs = exp.find_duplicates(fiches)
    assert len(pairs) == 1
    assert "même numéro de téléphone" in pairs[0]["reasons"]
    assert "Fusionnez-les" in pairs[0]["alert"]
    merged = exp.merge_fiche_fields(fiches[0], fiches[1])
    assert merged["email"] == "contact@example.com"
    assert merged["linked_user_id"] == "user_9"
    assert merged["products_supplied"] == "Riz, Huile"


def test_senegal_profile_fields_drop_france():
    cleaned = exp.senegal_profile_fields(
        {"invoice_country_code": "FR", "invoice_siren": "123", "invoice_ninea": "N1"})
    assert cleaned["invoice_country_code"] == "SN"
    assert cleaned["invoice_siren"] == ""
    assert cleaned["invoice_ninea"] == "N1"


def test_valid_image_url():
    assert exp.valid_image_url("https://example.com/a.jpg") == "https://example.com/a.jpg"
    assert exp.valid_image_url("") == ""
    assert exp.valid_image_url("javascript:alert(1)") is None
    assert exp.valid_image_url("pas un lien") is None


import asyncio
import unittest
import uuid

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")

import server  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def _make_user(user_id, role, name):
    return server.User(
        user_id=user_id, email=f"{user_id}@stockman.pro", name=name,
        phone="77 555 44 33", created_at=datetime.now(timezone.utc), role=role,
        active_store_id=f"store_{user_id}", store_ids=[f"store_{user_id}"],
        account_roles=["org_admin"], plan="pro", effective_plan="pro",
        subscription_plan="pro", effective_subscription_status="active",
        can_write_data=True, can_use_advanced_features=True,
        country_code="SN", currency="XOF")


class SupplierExperienceEndToEndTests(unittest.TestCase):
    def test_bloc4_senegal_flow(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"em_{suffix}", f"es_{suffix}"
            merchant = _make_user(merchant_id, "shopkeeper", "Boutique Awa")
            supplier = _make_user(supplier_id, "supplier", "Grossiste Dakar")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email, "name": merchant.name,
                 "phone": merchant.phone, "role": "shopkeeper",
                 "country_code": "SN", "currency": "XOF"},
                {"user_id": supplier_id, "email": supplier.email, "name": supplier.name,
                 "role": "supplier", "country_code": "SN", "currency": "XOF"},
            ])
            await db.stores.insert_one({
                "store_id": f"store_{merchant_id}", "user_id": merchant_id,
                "name": "Boutique Awa", "address": "Rue 10, Médina, Dakar"})

            # Profil : Sénégal forcé, champs France écartés.
            profile = await server.create_supplier_profile(
                server.SupplierProfileCreate(
                    company_name="Grossiste Dakar", phone="77 123 45 67",
                    city="Dakar", delivery_zones=["Dakar"],
                    invoice_country_code="FR", invoice_siren="123456789",
                    invoice_ninea="NINEA-1"), supplier)
            self.assertEqual(profile.invoice_country_code, "SN")
            self.assertEqual(profile.invoice_siren, "")
            self.assertEqual(profile.invoice_ninea, "NINEA-1")

            # Photo produit : lien invalide refusé, lien valide conservé.
            with self.assertRaises(HTTPException):
                await server.create_catalog_product(server.CatalogProductCreate(
                    name="Riz", price=15000, stock_available=10,
                    image_url="pas un lien", publication_status="published"), supplier)
            product = await server.create_catalog_product(server.CatalogProductCreate(
                name="Sac de riz", price=15000, stock_available=10, unit="pièce",
                image_url="https://example.com/riz.jpg",
                publication_status="published"), supplier)
            self.assertEqual(product.image_url, "https://example.com/riz.jpg")

            # Commande : adresse et téléphone de livraison figés.
            created = await server.create_order(server.OrderCreate(
                supplier_id="x", supplier_user_id=supplier_id,
                items=[{"product_id": product.catalog_id, "quantity": 2}],
                delivery_address="Marché Tilène, Dakar",
                delivery_phone="77 999 88 77"), merchant)
            order_id = created["order_id"]
            order = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(order["delivery_address"], "Marché Tilène, Dakar")
            self.assertEqual(order["delivery_phone"], "77 999 88 77")

            # Ancienne commande en attente : toujours visible, en tête.
            await db.orders.update_one(
                {"order_id": order_id},
                {"$set": {"created_at": datetime.now(timezone.utc) - timedelta(days=9)}})
            supplier_orders = await server.get_supplier_orders(supplier)
            mine = [o for o in supplier_orders if o["order_id"] == order_id]
            self.assertEqual(len(mine), 1)
            self.assertTrue(mine[0]["is_old_pending"])
            self.assertEqual(mine[0]["delivery"]["delivery_phone"], "77 999 88 77")
            self.assertIn("Confirmez", mine[0]["delivery"]["next_step"])

            # Même avec une fenêtre de 30 jours, l'ancienne en attente
            # reste visible côté commerçant.
            recent_start = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
            merchant_orders = await server.get_orders(
                merchant, start_date=recent_start)
            self.assertIn(order_id, [o["order_id"] for o in merchant_orders["items"]])
            first = merchant_orders["items"][0]
            self.assertEqual(first["order_id"], order_id)
            self.assertTrue(first["is_old_pending"])

            # Dashboard : checklist, actions cliquables, FCFA.
            dashboard = await server.get_supplier_dashboard(supplier)
            self.assertEqual(dashboard["currency_label"], "FCFA")
            self.assertEqual(dashboard["country_label"], "Sénégal")
            self.assertEqual(dashboard["old_pending_count"], 1)
            self.assertEqual(dashboard["actions"][0]["key"], "old_pending_orders")
            steps = {s["key"]: s["done"] for s in dashboard["onboarding"]["steps"]}
            self.assertTrue(steps["profile"] and steps["catalog"] and steps["photo"])

            # Bon de commande prêt à envoyer depuis l'écran.
            purchase = await server.get_purchase_order(order_id, merchant)
            self.assertIn("Bon de commande", purchase["text"])
            self.assertIn("30 000 FCFA", purchase["text"])
            self.assertIn("77 999 88 77", purchase["text"])

            # Doublons : alerte motivée puis fusion sans perte.
            fiche_id = created["supplier_id"]
            duplicate = await server.create_supplier(server.SupplierCreate(
                name="Grossiste Dakar", phone="77 123 45 67",
                email=f"doublon-{suffix}@example.com"), merchant)
            duplicates = await server.get_supplier_duplicates(merchant)
            pair = [d for d in duplicates["items"]
                    if {d["supplier_id"], d["duplicate_id"]} == {fiche_id, duplicate["supplier_id"]}]
            self.assertEqual(len(pair), 1)
            merged = await server.merge_supplier_fiche(
                fiche_id, server.SupplierMergeRequest(duplicate_id=duplicate["supplier_id"]),
                merchant)
            self.assertEqual(merged["supplier"]["email"], f"doublon-{suffix}@example.com")
            gone = await db.suppliers.find_one({"supplier_id": duplicate["supplier_id"]})
            self.assertFalse(gone["is_active"])
            self.assertEqual(gone["merged_into"], fiche_id)
            still = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(still["supplier_id"], fiche_id)

        asyncio.run(_run())


class SupplierExperiencePureTests(unittest.TestCase):
    def test_pure_functions(self):
        for name, func in sorted(globals().items()):
            if name.startswith("test_") and callable(func):
                with self.subTest(name=name):
                    func()


if __name__ == "__main__":
    unittest.main()
