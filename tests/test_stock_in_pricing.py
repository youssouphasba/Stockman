"""Tests pour le calcul du CMP et l'ajustement optionnel du prix de vente lors d'une entrée en stock."""

import ast
import unittest
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[1]
SERVER_SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
SERVER_TREE = ast.parse(SERVER_SOURCE)


def _load_compute_wac():
    nodes = [
        node
        for node in SERVER_TREE.body
        if isinstance(node, ast.FunctionDef) and node.name == "compute_weighted_avg_cost"
    ]
    assert len(nodes) == 1
    ns: Dict[str, Any] = {}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), ns)
    return ns["compute_weighted_avg_cost"]


class StockInPricingTests(unittest.TestCase):
    def test_weighted_average_cost_blends_existing_and_incoming_batches(self):
        compute_wac = _load_compute_wac()
        self.assertEqual(compute_wac(10, 1000, 10, 1200), 1100.0)
        self.assertEqual(compute_wac(0, 1000, 5, 1300), 1300.0)
        self.assertEqual(compute_wac(8, 0, 4, 1500), 1500.0)

    def test_stock_movement_models_and_route_support_selling_price_update(self):
        self.assertIn("selling_price: Optional[float] = None", SERVER_SOURCE)
        self.assertIn("new_selling_price: Optional[float] = None", SERVER_SOURCE)
        start = SERVER_SOURCE.index("async def create_stock_movement(")
        end = SERVER_SOURCE.index("async def reverse_stock_movement(")
        block = SERVER_SOURCE[start:end]
        self.assertIn("mov_data.selling_price", block)
        self.assertIn('update_set["selling_price"] = new_selling_price', block)
        self.assertIn("new_selling_price=new_selling_price", block)
        self.assertIn("db.price_history.insert_one", block)


if __name__ == "__main__":
    unittest.main()
