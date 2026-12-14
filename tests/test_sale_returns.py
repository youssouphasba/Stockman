"""Tests unitaires pour les retours produits sur ventes existantes (partiel, total, crédit, sur-retour)."""

import ast
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[1]
SERVER_SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
SERVER_TREE = ast.parse(SERVER_SOURCE)


def _load_compute_return():
    nodes = [
        node
        for node in SERVER_TREE.body
        if isinstance(node, ast.FunctionDef) and node.name == "compute_sale_return_mutation"
    ]
    assert len(nodes) == 1
    ns: Dict[str, Any] = {
        "Any": Any,
        "List": List,
        "Optional": Optional,
        "datetime": datetime,
        "uuid": uuid,
    }
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), ns)
    return ns["compute_sale_return_mutation"]


class SaleReturnTests(unittest.TestCase):
    def test_partial_return_updates_remaining_qty_total_and_history(self):
        fn = _load_compute_return()
        sale = {
            "sale_id": "sale_1",
            "total_amount": 3500.0,
            "payment_method": "cash",
            "payments": [{"method": "cash", "amount": 3500.0}],
            "items": [
                {"product_id": "p1", "product_name": "Sucre 1kg", "quantity": 3, "selling_price": 700, "total": 2100},
                {"product_id": "p2", "product_name": "Riz 1kg", "quantity": 2, "selling_price": 700, "total": 1400},
            ],
        }
        now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        res = fn(sale, [{"item_index": 0, "quantity": 1}], restock=True, reason="Défectueux", actor_user_id="u1", now=now)
        self.assertFalse(res["is_full_return"])
        self.assertEqual(res["total_refund"], 700.0)
        self.assertEqual(res["total_amount"], 2800.0)
        self.assertEqual(res["returned_total"], 700.0)
        self.assertEqual(res["original_total_amount"], 3500.0)
        self.assertEqual(res["payments"], [{"method": "cash", "amount": 2800.0}])
        self.assertEqual(res["items"][0]["quantity"], 2)
        self.assertEqual(res["items"][0]["returned_quantity"], 1)
        self.assertEqual(res["items"][0]["total"], 1400.0)
        self.assertTrue(res["return_record"]["restock"])

    def test_credit_sale_full_return_reduces_debt_and_cancels_sale(self):
        fn = _load_compute_return()
        sale = {
            "sale_id": "sale_2",
            "total_amount": 2000.0,
            "payment_method": "credit",
            "credit_debt_applied": 2000.0,
            "payments": [{"method": "credit", "amount": 2000.0}],
            "items": [
                {"product_id": "p1", "product_name": "Huile", "quantity": 1, "selling_price": 2000, "total": 2000},
            ],
        }
        now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        res = fn(sale, [{"item_index": 0, "quantity": 1}], restock=False, reason="Abîmé", actor_user_id="u1", now=now)
        self.assertTrue(res["is_full_return"])
        self.assertEqual(res["total_amount"], 0.0)
        self.assertEqual(res["debt_reduction"], 2000.0)
        self.assertEqual(res["credit_debt_applied"], 0.0)
        self.assertEqual(res["payments"], [{"method": "credit", "amount": 0.0}])

    def test_over_return_raises_value_error(self):
        fn = _load_compute_return()
        sale = {
            "sale_id": "sale_3",
            "total_amount": 1000.0,
            "items": [{"product_id": "p1", "product_name": "Jus", "quantity": 1, "selling_price": 1000, "total": 1000}],
        }
        now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        with self.assertRaises(ValueError):
            fn(sale, [{"item_index": 0, "quantity": 2}], restock=True, reason=None, actor_user_id="u1", now=now)

    def test_return_endpoint_is_wired_in_server(self):
        self.assertIn('@api_router.post("/sales/{sale_id}/return"', SERVER_SOURCE)
        self.assertIn("source_type=\"sale_return\"", SERVER_SOURCE)
        self.assertIn("source_type=\"sale_return_loss\"", SERVER_SOURCE)


if __name__ == "__main__":
    unittest.main()
