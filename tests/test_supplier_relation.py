"""Bloc 2 Fournisseurs — relation, invitation, notifications (Sénégal).

Scénario réel : un commerçant dakarois a une fiche manuelle pour son
grossiste. Personne ne peut prendre cette fiche en s'inscrivant avec son
email sans vérification ; le vrai fournisseur, une fois vérifié, accepte
le rattachement. L'invitation est unique (envoyée, acceptée, expirée),
la commande sur la fiche rattachée arrive chez le fournisseur connecté,
et les deux côtés sont prévenus à chaque étape.
"""
import asyncio
import os
import sys
import unittest
import uuid
from datetime import datetime, timedelta, timezone

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402
import supplier_relation  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def make_user(user_id, role, name, email=None):
    return server.User(
        user_id=user_id, email=email or f"{user_id}@stockman.pro", name=name,
        created_at=datetime.now(timezone.utc), role=role,
        active_store_id=f"store_{user_id}", store_ids=[f"store_{user_id}"],
        account_roles=["org_admin"], plan="pro", effective_plan="pro",
        subscription_plan="pro", effective_subscription_status="active",
        can_write_data=True, can_use_advanced_features=True,
        country_code="SN", currency="XOF",
        platform_modules={"suppliers": True},
    )


class SupplierRelationPureTests(unittest.TestCase):
    def test_verified_identity_only(self):
        fiche = {"email": "Grossiste@Exemple.sn", "phone": "+221 77 123 45 67"}
        unverified = {"role": "supplier", "email": "grossiste@exemple.sn",
                      "phone": "771234567", "is_email_verified": False,
                      "is_phone_verified": False}
        self.assertFalse(supplier_relation.verified_identity_matches(fiche, unverified))
        by_email = {**unverified, "is_email_verified": True}
        self.assertTrue(supplier_relation.verified_identity_matches(fiche, by_email))
        by_phone = {**unverified, "email": "autre@exemple.sn", "is_phone_verified": True}
        self.assertTrue(supplier_relation.verified_identity_matches(fiche, by_phone))
        shopkeeper = {**by_email, "role": "shopkeeper"}
        self.assertFalse(supplier_relation.verified_identity_matches(fiche, shopkeeper))

    def test_invitation_states(self):
        now = datetime.now(timezone.utc)
        self.assertEqual(supplier_relation.invitation_state({}, now), "none")
        sent = {"invitation_token": "t", "invitation_status": "sent",
                "invitation_expires_at": now + timedelta(days=3)}
        self.assertEqual(supplier_relation.invitation_state(sent, now), "sent")
        expired = {**sent, "invitation_expires_at": now - timedelta(days=1)}
        self.assertEqual(supplier_relation.invitation_state(expired, now), "expired")
        linked = {**expired, "linked_user_id": "sup_1"}
        self.assertEqual(supplier_relation.invitation_state(linked, now), "accepted")
        pending = {"invitation_status": "pending_verification"}
        self.assertEqual(
            supplier_relation.invitation_state(pending, now), "pending_verification")

    def test_notification_copy_french(self):
        title, body = supplier_relation.notification_copy(
            "order_shipped", order_id="ord_1", actor_name="Grossiste Dakar")
        self.assertIn("expédié", body)
        self.assertNotIn("shipped", title + body)


class SupplierRelationFlowTests(unittest.TestCase):
    def test_consent_invitation_order_notifications(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id = f"mer_{suffix}"
            supplier_id = f"sup_{suffix}"
            impostor_id = f"imp_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            supplier = make_user(supplier_id, "supplier", "Grossiste Dakar",
                                 email=f"grossiste-{suffix}@exemple.sn")
            impostor = make_user(impostor_id, "supplier", "Usurpateur",
                                 email=f"grossiste-{suffix}@exemple.sn")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email, "name": merchant.name,
                 "role": "shopkeeper"},
                # Vrai fournisseur : email vérifié, téléphone vérifié.
                {"user_id": supplier_id, "email": supplier.email, "name": supplier.name,
                 "role": "supplier", "phone": "+221771234567",
                 "is_email_verified": True, "is_phone_verified": True},
                # Usurpateur : même email saisi, rien de vérifié.
                {"user_id": impostor_id, "email": impostor.email, "name": impostor.name,
                 "role": "supplier", "phone": "771234567",
                 "is_email_verified": False, "is_phone_verified": False},
            ])
            await db.stores.insert_one(
                {"store_id": merchant.active_store_id, "user_id": merchant_id,
                 "name": "Boutique Awa"})
            await db.supplier_profiles.insert_one({
                "user_id": supplier_id, "company_name": "Grossiste Dakar",
                "city": "Dakar", "phone": "+221771234567", "categories": ["Alimentaire"],
                "min_order_amount": 0, "average_delivery_days": 2,
            })
            await db.products.insert_one({
                "product_id": f"prod_{suffix}", "user_id": merchant_id,
                "name": "Riz brisé 25 kg", "quantity": 5, "is_active": True,
                "store_id": merchant.active_store_id,
            })

            # Fiche manuelle + invitation unique émise à la création.
            created = await server.create_supplier(server.SupplierCreate(
                name="Grossiste Dakar", email=supplier.email, phone="77 123 45 67"), merchant)
            fiche_id = created["supplier_id"]
            self.assertEqual(created["invitation_state"], "sent")
            self.assertFalse(created["linked"])
            self.assertTrue(created["pending_consent"])

            # L'usurpateur ne voit aucune demande et ne peut pas accepter.
            impostor_requests = await server.get_supplier_link_requests(impostor)
            self.assertEqual(impostor_requests["total"], 0)
            with self.assertRaises(HTTPException):
                await server.accept_supplier_link_request(
                    fiche_id, server.SupplierLinkConsent(consent=True), impostor)
            fiche = await db.suppliers.find_one({"supplier_id": fiche_id})
            self.assertFalse(fiche.get("linked_user_id"))

            # Le vrai fournisseur voit la demande ; sans accord, rien ne se lie.
            requests = await server.get_supplier_link_requests(supplier)
            self.assertEqual([r["supplier_id"] for r in requests["items"]], [fiche_id])
            with self.assertRaises(HTTPException):
                await server.accept_supplier_link_request(
                    fiche_id, server.SupplierLinkConsent(consent=False), supplier)
            accepted = await server.accept_supplier_link_request(
                fiche_id, server.SupplierLinkConsent(consent=True), supplier)
            self.assertEqual(accepted["invitation_state"], "accepted")

            # État visible côté commerçant + notification de rattachement.
            listing = await server.get_suppliers(merchant)
            row = next(i for i in listing["items"] if i["supplier_id"] == fiche_id)
            self.assertTrue(row["linked"])
            self.assertEqual(row["invitation_state"], "accepted")
            merchant_notifs = await server.get_supplier_notifications(merchant)
            self.assertIn("supplier_linked",
                          [n["event"] for n in merchant_notifs["items"]])

            # Commande directe sur la fiche rattachée : elle arrive chez
            # le fournisseur connecté, qui est prévenu.
            order = await server.create_order(server.OrderCreate(
                supplier_id=fiche_id,
                items=[{"product_id": f"prod_{suffix}", "quantity": 4,
                        "unit_price": 11500}]), merchant)
            self.assertTrue(order["is_connected"])
            self.assertEqual(order["supplier_user_id"], supplier_id)
            supplier_orders = await server.get_supplier_orders(supplier)
            self.assertIn(order["order_id"], [o["order_id"] for o in supplier_orders])
            supplier_notifs = await server.get_supplier_notifications(supplier)
            self.assertIn("order_created",
                          [n["event"] for n in supplier_notifs["items"]])

            # Acceptation puis expédition : commerçant prévenu à chaque fois,
            # aucun stock catalogue touché pour une ligne directe.
            await server.supplier_update_order_status(
                order["order_id"], server.OrderStatusUpdate(status="confirmed"), supplier)
            await server.supplier_update_order_status(
                order["order_id"], server.OrderStatusUpdate(status="shipped"), supplier)
            merchant_notifs = await server.get_supplier_notifications(merchant)
            events = [n["event"] for n in merchant_notifs["items"]]
            self.assertIn("order_confirmed", events)
            self.assertIn("order_shipped", events)

            # Message des deux côtés : le correspondant est prévenu.
            convo = await server.create_or_get_conversation(
                partner_id=supplier_id, partner_name="", user=merchant)
            await server.send_message(
                convo["conversation_id"],
                server.ChatMessageCreate(content="Bonjour, la livraison arrive quand ?"),
                merchant)
            supplier_notifs = await server.get_supplier_notifications(supplier)
            self.assertIn("message_received",
                          [n["event"] for n in supplier_notifs["items"]])

            # Facture du fournisseur : commerçant prévenu.
            invoice = await server.create_supplier_invoice_from_order(
                server.SupplierInvoiceCreate(order_id=order["order_id"]), supplier)
            merchant_notifs = await server.get_supplier_notifications(merchant)
            self.assertIn("invoice_created",
                          [n["event"] for n in merchant_notifs["items"]])
            self.assertEqual(invoice["shopkeeper_user_id"], merchant_id)

            # Réception par le commerçant : fournisseur prévenu, stock +4.
            await server.confirm_delivery(
                order["order_id"],
                server.ConfirmDeliveryRequest(mappings=[{
                    "catalog_id": f"prod_{suffix}",
                    "product_id": f"prod_{suffix}",
                    "create_new": False,
                }]), merchant)
            product = await db.products.find_one({"product_id": f"prod_{suffix}"})
            self.assertEqual(product["quantity"], 9)
            supplier_notifs = await server.get_supplier_notifications(supplier)
            self.assertIn("order_delivered",
                          [n["event"] for n in supplier_notifs["items"]])

        asyncio.run(_run())

    def test_invitation_expiry_resend_and_registration(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id = f"mer_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            db = server.db
            await db.users.insert_one(
                {"user_id": merchant_id, "email": merchant.email,
                 "name": merchant.name, "role": "shopkeeper"})
            await db.stores.insert_one(
                {"store_id": merchant.active_store_id, "user_id": merchant_id,
                 "name": "Boutique Awa"})
            created = await server.create_supplier(server.SupplierCreate(
                name="Fournisseur Thiès", email=f"thies-{suffix}@exemple.sn"), merchant)
            fiche_id = created["supplier_id"]
            first = await server.get_supplier_invitation_link(fiche_id, merchant)
            self.assertEqual(first["invitation_state"], "sent")
            # Le lien copié est l'invitation en cours, pas un nouveau jeton.
            again = await server.get_supplier_invitation_link(fiche_id, merchant)
            self.assertEqual(first["link"], again["link"])

            # Expiration : état visible, lien inutilisable.
            await db.suppliers.update_one(
                {"supplier_id": fiche_id},
                {"$set": {"invitation_expires_at":
                          datetime.now(timezone.utc) - timedelta(days=1)}})
            listing = await server.get_suppliers(merchant)
            row = next(i for i in listing["items"] if i["supplier_id"] == fiche_id)
            self.assertEqual(row["invitation_state"], "expired")
            info = await server.get_supplier_invite_info(
                first["link"].split("token=")[1])
            self.assertEqual(info["invitation_state"], "expired")

            # Renvoi : nouveau lien, l'ancien ne vaut plus rien.
            resent = await server.resend_supplier_invitation(fiche_id, merchant)
            self.assertEqual(resent["invitation_state"], "sent")
            self.assertNotEqual(resent["link"], first["link"])
            with self.assertRaises(HTTPException):
                await server.get_supplier_invite_info(first["link"].split("token=")[1])

            # Inscription par invitation : consentement enregistré, mais
            # rattachement seulement après vérification du compte.
            from starlette.requests import Request
            from starlette.responses import Response
            request = Request({"type": "http", "headers": [], "client": ("test", 1234)})
            token = resent["link"].split("token=")[1]
            # Module coupé par défaut : on l'ouvre le temps du test,
            # comme l'admin le fera pour le test ensemble, puis on recoupe.
            await db.platform_settings.update_one(
                {"key": "module_policy"},
                {"$set": {"key": "module_policy", "modules": {
                    "suppliers": {"default": True, "plans": {}, "business_types": {}},
                    "restaurant": {"default": True, "plans": {}, "business_types": {}}}}},
                upsert=True)
            try:
                result = await server.register_from_invitation(
                    request, Response(),
                    server.UserCreate(
                        email=f"thies-{suffix}@exemple.sn",
                        password="motdepasse-test-123",
                        name="Fournisseur Thiès", role="supplier"),
                    token)
            finally:
                await db.platform_settings.update_one(
                    {"key": "module_policy"},
                    {"$set": {"modules": {
                        "suppliers": {"default": False, "plans": {}, "business_types": {}},
                        "restaurant": {"default": True, "plans": {}, "business_types": {}}}}})
            fiche = await db.suppliers.find_one({"supplier_id": fiche_id})
            self.assertEqual(fiche["invitation_status"], "pending_verification")
            # Copier ou renvoyer le lien ne doit pas annuler l'acceptation.
            link_payload = await server.get_supplier_invitation_link(fiche_id, merchant)
            self.assertEqual(link_payload["invitation_state"], "pending_verification")
            with self.assertRaises(HTTPException):
                await server.resend_supplier_invitation(fiche_id, merchant)
            fiche = await db.suppliers.find_one({"supplier_id": fiche_id})
            self.assertEqual(fiche["invitation_status"], "pending_verification")
            self.assertFalse(fiche.get("linked_user_id"))
            new_user_id = result.user.user_id
            listing = await server.get_suppliers(merchant)
            row = next(i for i in listing["items"] if i["supplier_id"] == fiche_id)
            self.assertEqual(row["invitation_state"], "pending_verification")

            # Vérification du compte : le rattachement prend effet.
            await db.users.update_one(
                {"user_id": new_user_id}, {"$set": {"is_email_verified": True}})
            user_doc = await db.users.find_one({"user_id": new_user_id}, {"_id": 0})
            completed = await server._complete_pending_invitation_for_supplier(user_doc)
            self.assertEqual(completed, 1)
            fiche = await db.suppliers.find_one({"supplier_id": fiche_id})
            self.assertEqual(fiche["linked_user_id"], new_user_id)
            listing = await server.get_suppliers(merchant)
            row = next(i for i in listing["items"] if i["supplier_id"] == fiche_id)
            self.assertEqual(row["invitation_state"], "accepted")
            self.assertTrue(row["linked"])

        asyncio.run(_run())

    def test_decline_link_request(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"mer_{suffix}", f"sup_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            supplier = make_user(supplier_id, "supplier", "Grossiste",
                                 email=f"g-{suffix}@exemple.sn")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email,
                 "name": merchant.name, "role": "shopkeeper"},
                {"user_id": supplier_id, "email": supplier.email,
                 "name": supplier.name, "role": "supplier",
                 "is_email_verified": True},
            ])
            created = await server.create_supplier(server.SupplierCreate(
                name="Grossiste", email=supplier.email), merchant)
            await server.decline_supplier_link_request(created["supplier_id"], supplier)
            requests = await server.get_supplier_link_requests(supplier)
            self.assertEqual(requests["total"], 0)
            listing = await server.get_suppliers(merchant)
            row = next(i for i in listing["items"]
                       if i["supplier_id"] == created["supplier_id"])
            self.assertFalse(row["pending_consent"])
            self.assertFalse(row["linked"])

        asyncio.run(_run())

    def test_marketplace_connect_links_existing_manual_fiche(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"mer_{suffix}", f"sup_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email,
                 "name": merchant.name, "role": "shopkeeper"},
                {"user_id": supplier_id, "email": f"g-{suffix}@exemple.sn",
                 "name": "Grossiste", "role": "supplier",
                 "is_email_verified": True},
            ])
            await db.supplier_profiles.insert_one({
                "user_id": supplier_id, "company_name": "Grossiste Dakar",
                "phone": "+221771234567", "categories": []})
            created = await server.create_supplier(server.SupplierCreate(
                name="Mon grossiste", phone="771234567"), merchant)
            connected = await server.connect_marketplace_supplier(supplier_id, merchant)
            # Même fiche, pas de doublon.
            self.assertEqual(connected["supplier_id"], created["supplier_id"])
            self.assertTrue(connected["linked"])
            count = await db.suppliers.count_documents({"user_id": merchant_id})
            self.assertEqual(count, 1)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
