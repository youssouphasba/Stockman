import pathlib
import sys
import unittest

BACKEND = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import customer_invoice as calc  # noqa: E402


class FreeInvoiceTest(unittest.TestCase):
    def test_discount_before_vat(self):
        result = calc.compute_free_invoice(
            [{"description": "Prestation", "quantity": 1, "unit_price": 100, "tax_rate": 20}],
            discount_amount=10,
        )
        self.assertEqual(result["subtotal_ht"], 90)
        self.assertEqual(result["tax_total"], 18)
        self.assertEqual(result["total_amount"], 108)

    def test_negative_amounts_refused_outside_credit_note(self):
        for items, discount in (
            ([{"description": "X", "quantity": -1, "unit_price": 10}], 0),
            ([{"description": "X", "quantity": 1, "unit_price": -10}], 0),
            ([{"description": "X", "quantity": 1, "unit_price": 10}], -5),
            ([{"description": "X", "quantity": 1, "unit_price": 10, "tax_rate": 120}], 0),
            ([{"description": "X", "quantity": 1, "unit_price": 10}], 11),
            ([], 0),
        ):
            with self.assertRaises(calc.InvoiceError):
                calc.compute_free_invoice(items, discount)


class EcommerceInvoiceTest(unittest.TestCase):
    def test_total_is_amount_paid_delivery_and_vat_included(self):
        result = calc.compute_ecommerce_invoice(
            [
                {"product_name": "Robe", "quantity": 2, "unit_price": 60, "total": 120, "tax_rate": 20},
                {"product_name": "Livre", "quantity": 1, "unit_price": 11, "total": 11, "tax_rate": 10},
            ],
            discount_amount=13.10,
            delivery_fee=5.90,
        )
        # 131 - 13,10 + 5,90 = montant dû par le client.
        self.assertEqual(result["total_amount"], 123.80)
        self.assertEqual(round(result["subtotal_ht"] + result["tax_total"], 2), 123.80)
        self.assertEqual(result["items"][-1]["description"], "Livraison")
        self.assertEqual(result["items"][-1]["line_total"], 5.90)
        self.assertGreater(result["tax_total"], 0)

    def test_no_vat_no_delivery(self):
        result = calc.compute_ecommerce_invoice(
            [{"product_name": "Riz", "quantity": 1, "unit_price": 5000, "total": 5000, "tax_rate": 0}],
        )
        self.assertEqual((result["subtotal_ht"], result["tax_total"], result["total_amount"]), (5000, 0, 5000))


def _original():
    computed = calc.compute_ecommerce_invoice(
        [{"product_name": "Robe", "quantity": 2, "unit_price": 60, "total": 120, "tax_rate": 20}],
        delivery_fee=6,
    )
    return {"document_type": "invoice", "total_amount": computed["total_amount"], "items": computed["items"]}


class CreditNoteTest(unittest.TestCase):
    def test_full_credit_note_mirrors_original(self):
        original = _original()
        note = calc.compute_credit_note(original)
        self.assertEqual(note["total_amount"], -126)
        self.assertEqual(round(note["subtotal_ht"] + note["tax_total"], 2), -126)
        self.assertTrue(note["is_full"])
        self.assertEqual([item["original_line_index"] for item in note["items"]], [0, 1])

    def test_partial_then_remainder_capped_per_line(self):
        original = _original()
        first = calc.compute_credit_note(original, [{"line_index": 0, "quantity": 1}])
        self.assertEqual(first["total_amount"], -60)
        previous = [{"items": first["items"], "total_amount": first["total_amount"]}]
        with self.assertRaises(calc.InvoiceError):
            calc.compute_credit_note(
                original, [{"line_index": 0, "quantity": 2}],
                already_credited_total=60, previous_credit_notes=previous)
        rest = calc.compute_credit_note(
            original, None, already_credited_total=60, previous_credit_notes=previous)
        self.assertEqual(rest["total_amount"], -66)
        self.assertTrue(rest["is_full"])

    def test_credit_note_on_credit_note_refused(self):
        with self.assertRaises(calc.InvoiceError):
            calc.compute_credit_note({"document_type": "credit_note", "total_amount": -10, "items": [{}]})


class SourceRulesTest(unittest.TestCase):
    def test_invoice_rules_present_in_source(self):
        server = (BACKEND / "server.py").read_text(encoding="utf-8")
        # Index partiel : plusieurs factures libres, une facture par vente/commande.
        self.assertIn('partialFilterExpression={"sale_id": {"$type": "string", "$gt": ""}}', server)
        self.assertIn('partialFilterExpression={"ecommerce_order_id": {"$type": "string", "$gt": ""}}', server)
        self.assertNotIn('create_index([("user_id", 1), ("sale_id", 1)], unique=True)', server)
        # Numérotation par entité, plus par boutique/préfixe.
        self.assertIn('counter_id = f"{owner_id}:entity"', server)
        self.assertNotIn('counter_id = f"{owner_id}:{store_id', server)
        # Avoir relié et facture depuis la commande.
        self.assertIn('/invoices/{invoice_id}/credit-note', server)
        self.assertIn('/invoices/from-order/{order_id}', server)
        self.assertIn('"original_invoice_id": invoice_id', server)
        # Client d'une autre boutique refusé sur la facture libre.
        self.assertIn("Client introuvable dans cette boutique.", server)
        # Adresse de facturation et identifiant pro acceptés à la commande.
        self.assertIn("billing_address: Optional[str]", server)
        self.assertIn("customer_vat_number: Optional[str]", server)


if __name__ == "__main__":
    unittest.main()
