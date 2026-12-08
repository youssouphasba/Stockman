"""Tests unitaires pour Finance Phase 2 (agrégation mensuelle et charges fixes récurrentes)."""

import ast
import asyncio
import re
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import finance_report  # noqa: E402

SERVER_SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
SERVER_TREE = ast.parse(SERVER_SOURCE)


def _load_server_fn(name: str, extra_namespace: Dict[str, Any]):
    nodes = [
        node
        for node in SERVER_TREE.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name
    ]
    assert len(nodes) == 1, f"Fonction introuvable dans server.py : {name}"
    namespace: Dict[str, Any] = {
        "Any": Any,
        "Dict": Dict,
        "List": List,
        "datetime": datetime,
        "timezone": timezone,
        "_RECURRING_MONTH_RE": re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$"),
        **extra_namespace,
    }
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), namespace)
    return namespace[name]


class _FakeExpenseModel:
    def __init__(self, **kwargs):
        self._data = dict(kwargs)

    def model_dump(self):
        return dict(self._data)


class _FakeCursor:
    def __init__(self, rows: List[Dict[str, Any]]):
        self._rows = list(rows)

    async def to_list(self, length=None):
        return self._rows if length is None else self._rows[:length]


class _FakeExpensesCollection:
    def __init__(self, initial_docs: List[Dict[str, Any]] | None = None):
        self.docs: List[Dict[str, Any]] = list(initial_docs or [])

    def find(self, query: Dict[str, Any], projection=None):
        matched = []
        for doc in self.docs:
            ok = True
            for key, val in query.items():
                if isinstance(val, dict) and "$ne" in val:
                    if doc.get(key) == val["$ne"]:
                        ok = False
                        break
                elif doc.get(key) != val:
                    ok = False
                    break
            if ok:
                matched.append(dict(doc))
        return _FakeCursor(matched)

    async def insert_one(self, doc: Dict[str, Any]):
        self.docs.append(dict(doc))
        return {"inserted_id": len(self.docs)}


class _FakeDatabase:
    def __init__(self, expenses: List[Dict[str, Any]] | None = None):
        self.expenses = _FakeExpensesCollection(expenses)


class FinancePhase2Tests(unittest.TestCase):
    def test_monthly_operating_expenses_excludes_stock_purchases(self):
        db = _FakeDatabase([
            {
                "category": "rent",
                "amount": 150000,
                "created_at": datetime(2026, 1, 5, 10, 0, tzinfo=timezone.utc),
            },
            {
                "category": "electricity",
                "amount": 45000,
                "created_at": "2026-01-20T09:00:00Z",
            },
            {
                # Achat de marchandise : exclu des charges de fonctionnement
                "category": finance_report.MERCHANDISE_CATEGORY,
                "amount": 500000,
                "created_at": datetime(2026, 1, 12, 10, 0, tzinfo=timezone.utc),
            },
            {
                "category": "internet",
                "amount": 25000,
                "created_at": datetime(2026, 3, 2, 12, 0, tzinfo=timezone.utc),
            },
        ])
        totals = asyncio.run(finance_report.monthly_operating_expenses(db, {}))
        self.assertEqual(totals, {"2026-01": 195000.0, "2026-03": 25000.0})

    def test_build_monthly_summary_zero_fills_and_orders_months(self):
        daily_rows = [
            {"date": "2026-01-10", "revenue": 100000, "profit": 40000},
            {"date": "2026-01-22", "revenue": 50000, "profit": 15000},
            {"date": "2026-03-05", "revenue": 80000, "profit": 25000},
        ]
        expenses_by_month = {"2026-01": 30000.0, "2026-02": 10000.0}
        summary = finance_report.build_monthly_summary(
            daily_rows,
            expenses_by_month,
            datetime(2026, 1, 1, tzinfo=timezone.utc),
            datetime(2026, 3, 31, tzinfo=timezone.utc),
        )
        self.assertEqual(
            summary,
            [
                {
                    "month": "2026-01",
                    "revenue": 150000.0,
                    "gross_profit": 55000.0,
                    "expenses": 30000.0,
                    "net_profit": 25000.0,
                },
                {
                    "month": "2026-02",
                    "revenue": 0.0,
                    "gross_profit": 0.0,
                    "expenses": 10000.0,
                    "net_profit": -10000.0,
                },
                {
                    "month": "2026-03",
                    "revenue": 80000.0,
                    "gross_profit": 25000.0,
                    "expenses": 0.0,
                    "net_profit": 25000.0,
                },
            ],
        )

    def test_apply_recurring_templates_for_month_is_idempotent(self):
        apply_fn = _load_server_fn(
            "apply_recurring_templates_for_month",
            {"Expense": _FakeExpenseModel},
        )
        db = _FakeDatabase()
        templates = [
            {
                "recurring_id": "rec_rent",
                "store_id": "store_1",
                "category": "rent",
                "amount": 200000,
                "description": "Loyer boutique",
                "day_of_month": 5,
            },
            {
                "recurring_id": "rec_net",
                "store_id": "store_1",
                "category": "internet",
                "amount": 25000,
                "description": "Fibre optique",
                "day_of_month": 31,
            },
        ]

        first_count = asyncio.run(apply_fn(db, "owner_1", templates, "2026-12"))
        self.assertEqual(first_count, 2)
        self.assertEqual(len(db.expenses.docs), 2)
        self.assertEqual(db.expenses.docs[0]["recurring_month"], "2026-12")
        self.assertEqual(db.expenses.docs[1]["created_at"].day, 28)

        # Deuxième appel pour le même mois : aucun doublon créé
        second_count = asyncio.run(apply_fn(db, "owner_1", templates, "2026-12"))
        self.assertEqual(second_count, 0)
        self.assertEqual(len(db.expenses.docs), 2)

        # Appel pour un autre mois : crée à nouveau les 2 écritures
        next_month_count = asyncio.run(apply_fn(db, "owner_1", templates, "2027-01"))
        self.assertEqual(next_month_count, 2)
        self.assertEqual(len(db.expenses.docs), 4)


if __name__ == "__main__":
    unittest.main()
