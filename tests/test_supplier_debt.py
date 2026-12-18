"""Bloc 3 Fournisseurs — dette partagée (Sénégal).

Scénario réel : un commerçant commande chez un fournisseur connecté au
Sénégal. Le prix unitaire est renégocié avec l'accord tracé de l'autre
côté, la facture porte une échéance, les deux côtés lisent exactement la
même dette, un paiement partiel Wave (compte configuré par le
propriétaire du compte fournisseur), un avoir utilisé, puis le solde
marqué payé. Le grand livre ne compte que l'argent réellement payé.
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
import supplier_debt  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from starlette.requests import Request  # noqa: E402


def make_user(user_id, role, name, country="SN", currency="XOF"):
    return server.User(
        user_id=user_id, email=f"{user_id}@stockman.pro", name=name,
        created_at=datetime.now(timezone.utc), role=role,
        active_store_id=f"store_{user_id}", store_ids=[f"store_{user_id}"],
        account_roles=["org_admin"], plan="pro", effective_plan="pro",
        subscription_plan="pro", effective_subscription_status="active",
        can_write_data=True, can_use_advanced_features=True,
        country_code=country, currency=currency,
    )


def request():
    return Request({"type": "http", "method": "POST", "path": "/", "headers": []})


class SupplierDebtPureTests(unittest.TestCase):
    def test_wave_orange_only_senegal_and_configured(self):
        profile = {"wave_phone": "+221771234567", "orange_money_phone": ""}
        sn = {"country_code": "SN", "currency": "XOF"}
        methods = [o["method"] for o in supplier_debt.payment_options(profile, sn)]
        self.assertIn("wave", methods)
        self.assertNotIn("orange_money", methods, "non configuré : aucun bouton ni numéro")
        wave = [o for o in supplier_debt.payment_options(profile, sn)
                if o["method"] == "wave"][0]
        self.assertEqual(wave["phone"], "+221771234567")

        fr = {"country_code": "FR", "currency": "EUR"}
        methods_fr = [o["method"] for o in supplier_debt.payment_options(profile, fr)]
        self.assertNotIn("wave", methods_fr)
        self.assertNotIn("orange_money", methods_fr)

        unconfigured = [o["method"] for o in supplier_debt.payment_options({}, sn)]
        self.assertEqual(unconfigured, ["cash", "bank_transfer", "other"])
        manual = [o["method"] for o in supplier_debt.payment_options(None, None)]
        self.assertEqual(manual, ["cash", "bank_transfer", "other"])

    def test_compute_debt_partial_credit_paid(self):
        order = {"order_id": "o1", "status": "delivered", "total_amount": 10000}
        invoice = {"invoice_id": "i1", "invoice_number": "FAC-1",
                   "total_amount": 10000, "due_date": "2027-01-15"}
        entries = [
            {"payment_id": "p1", "kind": "payment", "amount": 4000,
             "method": "wave", "paid_at": "2026-12-20"},
            {"payment_id": "p2", "kind": "credit_note", "amount": 1000,
             "method": "credit_note", "paid_at": "2026-12-21"},
        ]
        debt = supplier_debt.compute_debt(order, invoice, entries)
        self.assertEqual(debt["paid_amount"], 4000, "l'avoir n'est pas de l'argent payé")
        self.assertEqual(debt["credit_applied_amount"], 1000)
        self.assertEqual(debt["remaining_amount"], 5000)
        self.assertEqual(debt["payment_status"], "partial")
        self.assertEqual(debt["due_date"], "2027-01-15")
        self.assertIsNone(supplier_debt.valid_payment_amount(0))
        self.assertIsNone(supplier_debt.valid_payment_amount(-5))
        self.assertIsNone(supplier_debt.valid_payment_amount(True))


class SupplierDebtEndToEndTests(unittest.TestCase):
    def test_shared_debt_price_agreement_credit_and_ledger(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id, supplier_id = f"dm_{suffix}", f"ds_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Awa")
            supplier = make_user(supplier_id, "supplier", "Grossiste Dakar")
            db = server.db
            await db.users.insert_many([
                {"user_id": merchant_id, "email": merchant.email, "name": merchant.name,
                 "role": "shopkeeper", "country_code": "SN", "currency": "XOF"},
                {"user_id": supplier_id, "email": supplier.email, "name": supplier.name,
                 "role": "supplier", "country_code": "SN", "currency": "XOF"},
            ])
            await db.supplier_profiles.insert_one({
                "user_id": supplier_id, "company_name": "Grossiste Dakar", "city": "Dakar",
                "phone": "771234567", "categories": ["Alimentaire"],
                "min_order_amount": 0, "average_delivery_days": 2,
                # Wave configuré par le propriétaire, Orange Money non.
                "wave_phone": "+221771234567", "wave_name": "Grossiste Dakar",
            })
            await db.catalog_products.insert_one({
                "catalog_id": f"dcata_{suffix}", "supplier_user_id": supplier_id,
                "name": "Riz brisé 25 kg", "price": 1000, "stock_available": 50,
                "min_order_quantity": 1, "available": True,
                "publication_status": "published", "category": "Alimentaire",
            })
            created = await server.create_order(server.OrderCreate(
                supplier_id="x", supplier_user_id=supplier_id,
                items=[{"product_id": f"dcata_{suffix}", "quantity": 10, "unit_price": 1}]),
                merchant)
            order_id = created["order_id"]
            item = await db.order_items.find_one({"order_id": order_id})
            self.assertEqual(item["unit_price"], 1000)

            # Prix renégocié : proposition du commerçant, accord du fournisseur.
            proposal = await server.propose_merchant_price_change(
                order_id, item["item_id"],
                server.SupplierPriceProposalCreate(
                    new_unit_price=900, note="Prix convenu au téléphone"), merchant)
            self.assertEqual(proposal["status"], "pending")
            self.assertEqual((proposal["old_unit_price"], proposal["new_unit_price"]), (1000, 900))
            with self.assertRaises(HTTPException):
                await server.decide_merchant_price_change(
                    order_id, proposal["change_id"],
                    server.SupplierPriceProposalDecision(accept=True), merchant)
            decided = await server.decide_supplier_price_change(
                order_id, proposal["change_id"],
                server.SupplierPriceProposalDecision(accept=True), supplier)
            self.assertEqual(decided["status"], "accepted")
            self.assertEqual(decided["decided_by_role"], "supplier")
            order = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(order["total_amount"], 9000)
            item = await db.order_items.find_one({"order_id": order_id})
            self.assertEqual((item["unit_price"], item["total_price"]), (900, 9000))

            # Facture du fournisseur avec échéance explicite.
            due = datetime.now(timezone.utc) + timedelta(days=15)
            invoice = await server.create_supplier_invoice_from_order(
                server.SupplierInvoiceCreate(order_id=order_id, due_date=due), supplier)
            self.assertEqual(invoice["total_amount"], 9000)

            # Le prix ne change plus après facture.
            with self.assertRaises(HTTPException):
                await server.propose_supplier_price_change(
                    order_id, item["item_id"],
                    server.SupplierPriceProposalCreate(new_unit_price=800), supplier)

            # Même dette des deux côtés, Wave proposé, Orange Money absent.
            merchant_debt = await server.get_merchant_order_debt(order_id, merchant)
            supplier_debt_view = await server.get_supplier_order_debt(order_id, supplier)
            self.assertEqual(merchant_debt, supplier_debt_view)
            self.assertEqual(merchant_debt["remaining_amount"], 9000)
            self.assertEqual(merchant_debt["invoice_number"], invoice["invoice_number"])
            methods = [o["method"] for o in merchant_debt["payment_options"]]
            self.assertIn("wave", methods)
            self.assertNotIn("orange_money", methods)

            # Orange Money non configuré et trop-payé : rejetés.
            with self.assertRaises(HTTPException):
                await server.record_merchant_supplier_payment(
                    order_id, server.SupplierPaymentCreate(amount=1000, method="orange_money"),
                    request(), merchant)
            with self.assertRaises(HTTPException):
                await server.record_merchant_supplier_payment(
                    order_id, server.SupplierPaymentCreate(amount=99999, method="cash"),
                    request(), merchant)
            with self.assertRaises(HTTPException):
                await server.record_merchant_supplier_payment(
                    order_id, server.SupplierPaymentCreate(amount=0, method="cash"),
                    request(), merchant)

            # Paiement partiel Wave du commerçant.
            paid = await server.record_merchant_supplier_payment(
                order_id, server.SupplierPaymentCreate(amount=4000, method="wave"),
                request(), merchant)
            self.assertEqual(paid["debt"]["paid_amount"], 4000)
            self.assertEqual(paid["debt"]["remaining_amount"], 5000)
            self.assertEqual(paid["debt"]["payment_status"], "partial")
            supplier_view = await server.get_supplier_order_debt(order_id, supplier)
            self.assertEqual(supplier_view["remaining_amount"], 5000)
            self.assertEqual(supplier_view["payments"][0]["method"], "wave")

            # Avoir du même fournisseur, utilisé partiellement.
            order = await db.orders.find_one({"order_id": order_id})
            await db.credit_notes.insert_one({
                "credit_note_id": f"cn_{suffix}", "return_id": f"ret_{suffix}",
                "user_id": merchant_id, "supplier_id": order["supplier_id"],
                "type": "supplier", "amount": 1500, "used_amount": 0,
                "status": "active", "created_at": datetime.now(timezone.utc),
            })
            usable = await server.get_order_credit_notes(order_id, merchant)
            self.assertEqual(usable["items"][0]["available_amount"], 1500)
            applied = await server.apply_credit_note_to_order(
                order_id, f"cn_{suffix}",
                server.SupplierCreditNoteApply(amount=1000), request(), merchant)
            self.assertEqual(applied["debt"]["credit_applied_amount"], 1000)
            self.assertEqual(applied["debt"]["paid_amount"], 4000)
            self.assertEqual(applied["debt"]["remaining_amount"], 4000)
            note = await db.credit_notes.find_one({"credit_note_id": f"cn_{suffix}"})
            self.assertEqual((note["used_amount"], note["status"]), (1000, "active"))
            with self.assertRaises(HTTPException):
                await server.apply_credit_note_to_order(
                    order_id, f"cn_{suffix}",
                    server.SupplierCreditNoteApply(amount=9999), request(), merchant)

            # Marquer payée : montant exact du reste, enregistré par le fournisseur.
            with self.assertRaises(HTTPException):
                await server.mark_supplier_order_paid(
                    order_id, server.SupplierPaymentCreate(amount=3000, method="cash"),
                    request(), supplier)
            settled = await server.mark_supplier_order_paid(
                order_id, server.SupplierPaymentCreate(amount=4000, method="cash"),
                request(), supplier)
            self.assertEqual(settled["debt"]["payment_status"], "paid")
            self.assertEqual(settled["debt"]["remaining_amount"], 0)
            self.assertEqual(settled["debt"]["paid_amount"], 8000)
            with self.assertRaises(HTTPException):
                await server.record_merchant_supplier_payment(
                    order_id, server.SupplierPaymentCreate(amount=1, method="cash"),
                    request(), merchant)

            # Factures des deux côtés : même statut, même échéance, même dette.
            supplier_invoices = await server.get_supplier_invoices_list(supplier)
            mine = [i for i in supplier_invoices if i["invoice_id"] == invoice["invoice_id"]][0]
            self.assertEqual(mine["status"], "paid")
            self.assertEqual(mine["debt"]["remaining_amount"], 0)
            merchant_invoices = await server.get_supplier_invoices(order["supplier_id"], merchant)
            theirs = [i for i in merchant_invoices if i["invoice_id"] == invoice["invoice_id"]][0]
            self.assertEqual(theirs["status"], "paid")
            self.assertEqual(theirs["debt"], mine["debt"])

            # Grand livre : argent réellement payé seulement (8 000),
            # ni le total de la commande (9 000), ni l'avoir (1 000).
            ledger = await server.get_grand_livre(user=merchant)
            supplier_entries = [e for e in ledger["entries"]
                                if e["type_code"] == "supplier_payment"]
            self.assertEqual(sum(e["amount_out"] for e in supplier_entries), 8000)
            self.assertEqual({e["payment_method"] for e in supplier_entries},
                             {"wave", "cash"})

            # Notification de l'autre côté à chaque paiement.
            notifications = await db.supplier_notifications.find(
                {"event": "payment_recorded"}).to_list(20)
            recipients = {n["user_id"] for n in notifications}
            self.assertIn(supplier_id, recipients)
            self.assertIn(merchant_id, recipients)

        asyncio.run(_run())

    def test_manual_supplier_no_mobile_money_and_direct_price_trace(self):
        async def _run():
            suffix = uuid.uuid4().hex[:8]
            merchant_id = f"mm_{suffix}"
            merchant = make_user(merchant_id, "shopkeeper", "Boutique Manuelle")
            db = server.db
            await db.products.insert_one({
                "product_id": f"mprod_{suffix}", "user_id": merchant_id,
                "store_id": merchant.active_store_id, "name": "Huile 1 L",
                "quantity": 0, "purchase_price": 800, "selling_price": 1200,
                "is_active": True,
            })
            await db.suppliers.insert_one({
                "supplier_id": f"mfiche_{suffix}", "user_id": merchant_id,
                "name": "Fournisseur manuel", "is_active": True,
            })
            created = await server.create_order(server.OrderCreate(
                supplier_id=f"mfiche_{suffix}",
                items=[{"product_id": f"mprod_{suffix}", "quantity": 5, "unit_price": 800}]),
                merchant)
            order_id = created["order_id"]
            item = await db.order_items.find_one({"order_id": order_id})

            debt = await server.get_merchant_order_debt(order_id, merchant)
            methods = [o["method"] for o in debt["payment_options"]]
            self.assertNotIn("wave", methods, "fiche manuelle : aucun compte configuré")
            self.assertNotIn("orange_money", methods)
            with self.assertRaises(HTTPException):
                await server.record_merchant_supplier_payment(
                    order_id, server.SupplierPaymentCreate(amount=1000, method="wave"),
                    request(), merchant)

            # Correction directe du bon de commande, tracée comme manuelle.
            change = await server.propose_merchant_price_change(
                order_id, item["item_id"],
                server.SupplierPriceProposalCreate(new_unit_price=750), merchant)
            self.assertEqual(change["status"], "accepted")
            self.assertEqual(change["decided_by_role"], "merchant_manual")
            order = await db.orders.find_one({"order_id": order_id})
            self.assertEqual(order["total_amount"], 3750)

            # Facture manuelle : montant différent du bon de commande rejeté,
            # statut « payée » déclaré rejeté.
            with self.assertRaises(HTTPException):
                await server.create_supplier_invoice(
                    f"mfiche_{suffix}",
                    {"invoice_number": "F-1", "amount": 4000, "order_id": order_id},
                    merchant)
            with self.assertRaises(HTTPException):
                await server.create_supplier_invoice(
                    f"mfiche_{suffix}",
                    {"invoice_number": "F-1", "amount": 3750, "order_id": order_id,
                     "status": "paid"},
                    merchant)
            invoice = await server.create_supplier_invoice(
                f"mfiche_{suffix}",
                {"invoice_number": "F-1", "amount": 3750, "order_id": order_id},
                merchant)
            self.assertEqual(invoice["debt"]["remaining_amount"], 3750)

            paid = await server.record_merchant_supplier_payment(
                order_id, server.SupplierPaymentCreate(amount=1750, method="cash"),
                request(), merchant)
            self.assertEqual(paid["debt"]["payment_status"], "partial")
            invoices = await server.get_supplier_invoices(f"mfiche_{suffix}", merchant)
            self.assertEqual(invoices[0]["status"], "partial")
            self.assertEqual(invoices[0]["debt"]["remaining_amount"], 2000)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
