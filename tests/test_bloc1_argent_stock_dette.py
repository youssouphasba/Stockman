"""Bloc 1 audit : argent, stock, dette. Fonctions pures chargées depuis server.py."""

import ast
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
TREE = ast.parse(SOURCE)


def load(*names):
    nodes = [n for n in TREE.body if isinstance(n, (ast.FunctionDef, ast.Assign))
             and (getattr(n, "name", None) in names
                  or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in names for t in n.targets)))]
    ns: Dict[str, Any] = {"Any": Any, "List": List, "Mapping": Mapping, "Optional": Optional,
                          "datetime": datetime, "uuid": uuid}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), ns)
    return ns


class PaymentValidationTests(unittest.TestCase):
    def setUp(self):
        self.validate = load("SALE_PAYMENT_METHODS", "_validate_sale_payments")["_validate_sale_payments"]

    def test_credit_without_customer_refused(self):
        with self.assertRaises(ValueError):
            self.validate("credit", None, 100, None)
        with self.assertRaises(ValueError):
            self.validate("cash", [{"method": "cash", "amount": 60}, {"method": "credit", "amount": 40}], 100, None)

    def test_negative_split_refused(self):
        with self.assertRaises(ValueError):
            self.validate("cash", [{"method": "cash", "amount": 600}, {"method": "credit", "amount": -500}], 100, "c1")

    def test_unknown_method_and_wrong_total_refused(self):
        with self.assertRaises(ValueError):
            self.validate("foo", None, 100, None)
        with self.assertRaises(ValueError):
            self.validate("cash", [{"method": "cash", "amount": 90}], 100, None)

    def test_valid_split_normalized(self):
        cleaned = self.validate("cash", [{"method": " Cash ", "amount": 60}, {"method": "card", "amount": 40}], 100, None)
        self.assertEqual([p["method"] for p in cleaned], ["cash", "card"])


class PricingTests(unittest.TestCase):
    def test_discount_cannot_be_hidden_by_declaring_zero(self):
        fn = load("_compute_addon_adjusted_pricing")["_compute_addon_adjusted_pricing"]
        price, discount, total = fn({"selling_price": 100}, {"price": 10, "discount_amount": 0}, 2, 0, False)
        self.assertEqual((price, discount, total), (10, 180, 20))

    def test_negative_discount_does_not_inflate_total(self):
        fn = load("_compute_addon_adjusted_pricing")["_compute_addon_adjusted_pricing"]
        _, discount, total = fn({"selling_price": 100}, {"discount_amount": -50}, 1, 0, False)
        self.assertEqual((discount, total), (0, 100))


class ReturnDiscountTests(unittest.TestCase):
    def test_return_refunds_net_of_order_discount(self):
        fn = load("compute_sale_return_mutation")["compute_sale_return_mutation"]
        sale = {"total_amount": 100.0, "discount_amount": 100.0, "payment_method": "cash",
                "payments": [{"method": "cash", "amount": 100.0}],
                "items": [
                    {"product_id": "p1", "product_name": "A", "quantity": 1, "selling_price": 100, "total": 100, "tax_amount": 10},
                    {"product_id": "p2", "product_name": "B", "quantity": 1, "selling_price": 100, "total": 100, "tax_amount": 10},
                ]}
        res = fn(sale, [{"item_index": 0, "quantity": 1}], True, None, "u1", datetime.now(timezone.utc))
        self.assertEqual(res["total_refund"], 50.0)
        self.assertEqual(res["total_amount"], 50.0)
        self.assertEqual(res["tax_total"], 10.0)


class BoundsWiringTests(unittest.TestCase):
    def test_bounds_present_in_request_models(self):
        for needle in ('type: Literal["in", "out"]', "quantity: float = Field(..., gt=0)",
                       "amount: float = Field(..., gt=0)", "actual_quantity: float = Field(..., ge=0)"):
            self.assertIn(needle, SOURCE)

    def test_validation_before_stock_deduction(self):
        self.assertLess(SOURCE.index("_validate_sale_payments(sale_data.payment_method"),
                        SOURCE.index("# 2. Stock deduction"))

    def test_debt_guards_present(self):
        self.assertIn("Le paiement dépasse la dette du client.", SOURCE)
        self.assertIn("Ce client a une dette en cours", SOURCE)


if __name__ == "__main__":
    unittest.main()
