"""Tests complets du registre fiscal inaltérable (fiscal_ledger.py + câblage server.py)."""

from __future__ import annotations

import ast
import copy
import os
import sys
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import fiscal_ledger  # noqa: E402

SERVER_SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
SERVER_TREE = ast.parse(SERVER_SOURCE)


# ---------------------------------------------------------------------------
# Faux MongoDB asynchrone fidèle en mémoire (aucun accès réseau)
# ---------------------------------------------------------------------------
def _get_nested(doc: dict, path: str) -> Any:
    cur: Any = doc
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return _MISSING
        cur = cur[part]
    return cur


class _Missing:
    pass


_MISSING = _Missing()


def _cmp_val(a: Any, b: Any, op: str) -> bool:
    if a is _MISSING:
        return False
    if isinstance(a, datetime) and isinstance(b, datetime):
        aa = a if a.tzinfo else a.replace(tzinfo=timezone.utc)
        bb = b if b.tzinfo else b.replace(tzinfo=timezone.utc)
        a, b = aa, bb
    if op == "$gt":
        return a > b
    if op == "$gte":
        return a >= b
    if op == "$lt":
        return a < b
    if op == "$lte":
        return a <= b
    return False


def _match(doc: dict, query: Optional[dict]) -> bool:
    if not query:
        return True
    for k, cond in query.items():
        if k == "$or":
            if not any(_match(doc, sub) for sub in cond):
                return False
            continue
        if k == "$and":
            if not all(_match(doc, sub) for sub in cond):
                return False
            continue
        val = _get_nested(doc, k)
        if isinstance(cond, dict):
            for op, expected in cond.items():
                if op == "$exists":
                    exists = val is not _MISSING
                    if exists != bool(expected):
                        return False
                elif op == "$ne":
                    if val is not _MISSING and val == expected:
                        return False
                elif op == "$in":
                    actual = None if val is _MISSING else val
                    if actual not in expected:
                        return False
                elif op in ("$gt", "$gte", "$lt", "$lte"):
                    if not _cmp_val(val, expected, op):
                        return False
                else:
                    raise NotImplementedError(f"Unsupported op: {op}")
        else:
            if val is _MISSING or val != cond:
                return False
    return True


def _apply_update(doc: dict, update: dict) -> None:
    if "$set" in update:
        for k, v in update["$set"].items():
            parts = k.split(".")
            cur = doc
            for part in parts[:-1]:
                cur = cur.setdefault(part, {})
            cur[parts[-1]] = copy.deepcopy(v)
    if "$unset" in update:
        for k in update["$unset"]:
            doc.pop(k, None)
    if "$inc" in update:
        for k, v in update["$inc"].items():
            doc[k] = (doc.get(k) or 0) + v


class _FakeCursor:
    def __init__(self, docs: List[dict]):
        self._docs = docs

    def sort(self, field: str, direction: int = 1) -> "_FakeCursor":
        self._docs.sort(key=lambda d: (d.get(field) is None, d.get(field)), reverse=(direction < 0))
        return self

    def limit(self, n: int) -> "_FakeCursor":
        self._docs = self._docs[:n]
        return self

    async def to_list(self, _length: Any = None) -> List[dict]:
        return [copy.deepcopy(d) for d in self._docs]


class _FakeCollection:
    def __init__(self, name: str):
        self.name = name
        self.docs: List[dict] = []
        self.indexes: Dict[str, dict] = {"_id_": {"key": [("_id", 1)]}}

    async def index_information(self) -> Dict[str, dict]:
        return copy.deepcopy(self.indexes)

    async def drop_index(self, name: str) -> None:
        self.indexes.pop(name, None)

    async def create_index(self, keys: List[tuple], unique: bool = False, partialFilterExpression: Optional[dict] = None) -> str:
        name = "_".join(f"{k}_{d}" for k, d in keys)
        self.indexes[name] = {
            "key": list(keys),
            "unique": unique,
            **({"partialFilterExpression": partialFilterExpression} if partialFilterExpression else {}),
        }
        return name

    def _check_unique(self, doc: dict, exclude_idx: Optional[int] = None) -> None:
        for spec in self.indexes.values():
            if not spec.get("unique"):
                continue
            pfe = spec.get("partialFilterExpression")
            if pfe and not _match(doc, pfe):
                continue
            keys = [k for k, _ in spec["key"]]
            if keys == ["_id"]:
                continue
            sig = tuple(doc.get(k, _MISSING) for k in keys)
            for idx, existing in enumerate(self.docs):
                if idx == exclude_idx:
                    continue
                if pfe and not _match(existing, pfe):
                    continue
                if tuple(existing.get(k, _MISSING) for k in keys) == sig:
                    raise RuntimeError(f"Duplicate key on {self.name} {keys}: {sig}")

    async def insert_one(self, doc: dict) -> None:
        stored = copy.deepcopy(doc)
        self._check_unique(stored)
        self.docs.append(stored)

    async def find_one(self, query: dict, projection: Optional[dict] = None) -> Optional[dict]:
        for doc in self.docs:
            if _match(doc, query):
                res = copy.deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    res.pop("_id", None)
                return res
        return None

    def find(self, query: dict, projection: Optional[dict] = None) -> _FakeCursor:
        matched = [copy.deepcopy(d) for d in self.docs if _match(d, query)]
        if projection and projection.get("_id") == 0:
            for d in matched:
                d.pop("_id", None)
        return _FakeCursor(matched)

    async def count_documents(self, query: dict) -> int:
        return sum(1 for d in self.docs if _match(d, query))

    async def update_one(self, query: dict, update: dict, upsert: bool = False) -> None:
        for idx, doc in enumerate(self.docs):
            if _match(doc, query):
                candidate = copy.deepcopy(doc)
                _apply_update(candidate, update)
                self._check_unique(candidate, exclude_idx=idx)
                self.docs[idx] = candidate
                return
        if upsert:
            new_doc = {k: v for k, v in query.items() if not k.startswith("$") and not isinstance(v, dict)}
            if "$setOnInsert" in update:
                for k, v in update["$setOnInsert"].items():
                    new_doc[k] = copy.deepcopy(v)
            _apply_update(new_doc, {k: v for k, v in update.items() if k != "$setOnInsert"})
            self._check_unique(new_doc)
            self.docs.append(new_doc)

    async def update_many(self, query: dict, update: dict) -> None:
        for idx, doc in enumerate(self.docs):
            if _match(doc, query):
                candidate = copy.deepcopy(doc)
                _apply_update(candidate, update)
                self.docs[idx] = candidate

    async def find_one_and_update(self, query: dict, update: dict, return_document: bool = False) -> Optional[dict]:
        for idx, doc in enumerate(self.docs):
            if _match(doc, query):
                before = copy.deepcopy(doc)
                candidate = copy.deepcopy(doc)
                _apply_update(candidate, update)
                self._check_unique(candidate, exclude_idx=idx)
                self.docs[idx] = candidate
                return copy.deepcopy(candidate if return_document else before)
        return None

    async def delete_one(self, query: dict) -> None:
        for idx, doc in enumerate(self.docs):
            if _match(doc, query):
                self.docs.pop(idx)
                return


class _FakeDB:
    def __init__(self):
        self._colls: Dict[str, _FakeCollection] = {}

    def __getattr__(self, name: str) -> _FakeCollection:
        if name not in self._colls:
            self._colls[name] = _FakeCollection(name)
        return self._colls[name]


def _make_sale(
    sale_id: str,
    store_id: str,
    items: List[dict],
    *,
    created_at: datetime,
    tax_mode: str = "ttc",
    payment_method: str = "cash",
    payments: Optional[List[dict]] = None,
    is_training: bool = False,
) -> dict:
    total = round(sum(float(i["total"]) for i in items), 2)
    tax = round(sum(float(i.get("tax_amount") or 0) for i in items), 2)
    return {
        "sale_id": sale_id,
        "user_id": "owner_1",
        "store_id": store_id,
        "created_at": created_at,
        "status": "training" if is_training else "completed",
        "is_training": is_training,
        "source": "physical",
        "items": copy.deepcopy(items),
        "total_amount": total,
        "subtotal_ht": round(total - tax, 2) if tax_mode == "ttc" else total,
        "tax_total": tax,
        "tax_mode": tax_mode,
        "discount_amount": 0.0,
        "payment_method": payment_method,
        "payments": copy.deepcopy(payments or [{"method": payment_method, "amount": total}]),
    }


def _load_server_fn(*names):
    nodes = [
        n for n in SERVER_TREE.body
        if isinstance(n, (ast.FunctionDef, ast.Assign))
        and (getattr(n, "name", None) in names
             or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in names for t in n.targets)))
    ]
    ns: Dict[str, Any] = {
        "Any": Any, "List": List, "Mapping": Mapping, "Optional": Optional,
        "datetime": datetime, "uuid": uuid,
    }
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), ns)
    return ns


class FiscalLedgerTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self._prev_secret = os.environ.get("FISCAL_LEDGER_SECRET")
        os.environ["FISCAL_LEDGER_SECRET"] = "test-fiscal-secret-key-2026"
        self.db = _FakeDB()
        await fiscal_ledger.ensure_indexes(self.db)
        self.return_fn = _load_server_fn("compute_sale_return_mutation")["compute_sale_return_mutation"]

    async def asyncTearDown(self):
        if self._prev_secret is None:
            os.environ.pop("FISCAL_LEDGER_SECRET", None)
        else:
            os.environ["FISCAL_LEDGER_SECRET"] = self._prev_secret

    async def test_hash_chain_hmac_and_tamper_detection(self):
        t1 = datetime(2026, 3, 1, 10, 0, tzinfo=timezone.utc)
        s1 = _make_sale("s1", "store_a", [{"product_id": "p1", "product_name": "Pain", "quantity": 1, "selling_price": 120.0, "total": 120.0, "tax_rate": 20.0, "tax_amount": 20.0}], created_at=t1)
        await self.db.sales.insert_one(s1)
        e1 = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s1, timezone_name="Europe/Paris", actor_id="u1")
        self.assertEqual(e1["seq"], 1)
        self.assertIsNotNone(e1["signature"])

        s2 = _make_sale("s2", "store_a", [{"product_id": "p2", "product_name": "Eau", "quantity": 1, "selling_price": 55.0, "total": 55.0, "tax_rate": 10.0, "tax_amount": 5.0}], created_at=datetime(2026, 3, 1, 11, 0, tzinfo=timezone.utc))
        await self.db.sales.insert_one(s2)
        e2 = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s2, timezone_name="Europe/Paris", actor_id="u1")
        self.assertEqual(e2["prev_hash"], e1["hash"])
        self.assertEqual(e2["cumulative_total"], 175.0)

        res_ok = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(res_ok["ok"], res_ok["problems"])

        # Altération du montant en base
        await self.db.fiscal_ledger.update_one({"seq": 1}, {"$set": {"amount": 99.0}})
        res_bad = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertFalse(res_bad["ok"])
        self.assertTrue(any(p["kind"] == "integrity" for p in res_bad["problems"]))

        # Restauration puis suppression physique d'une vente réelle
        await self.db.fiscal_ledger.update_one({"seq": 1}, {"$set": {"amount": 120.0}})
        await self.db.sales.delete_one({"sale_id": "s2"})
        res_del = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertFalse(res_del["ok"])
        self.assertTrue(any(p["kind"] == "deleted_sale" for p in res_del["problems"]))

    async def test_partial_returns_multiple_until_full_and_no_double_deduction(self):
        t0 = datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc)
        sale = _make_sale(
            "s_ret",
            "store_a",
            [
                {"product_id": "p1", "product_name": "Article A (20%)", "quantity": 1, "selling_price": 120.0, "total": 120.0, "tax_rate": 20.0, "tax_amount": 20.0},
                {"product_id": "p2", "product_name": "Article B (10%)", "quantity": 1, "selling_price": 110.0, "total": 110.0, "tax_rate": 10.0, "tax_amount": 10.0},
            ],
            created_at=t0,
            payment_method="card",
            payments=[{"method": "card", "amount": 230.0}],
        )
        await self.db.sales.insert_one(sale)
        await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", sale, timezone_name="Europe/Paris")

        # 1er retour partiel (Article A)
        m1 = self.return_fn(sale, [{"item_index": 0, "quantity": 1}], True, "Défectueux", "u1", datetime(2026, 4, 2, 10, 0, tzinfo=timezone.utc))
        self.assertEqual(m1["return_record"]["tax_refund"], 20.0)
        self.assertEqual(m1["return_record"]["payments"], [{"method": "card", "amount": 120.0}])
        updated1 = {
            **sale,
            "items": m1["items"],
            "total_amount": m1["total_amount"],
            "returned_total": m1["returned_total"],
            "original_total_amount": m1["original_total_amount"],
            "payments": m1["payments"],
            "tax_total": m1["tax_total"],
            "returns": [m1["return_record"]],
        }
        await self.db.sales.update_one({"sale_id": "s_ret"}, {"$set": updated1})
        r1 = await fiscal_ledger.record_return(self.db, "owner_1", "store_a", updated1, m1["return_record"], timezone_name="Europe/Paris")
        self.assertEqual(r1["type"], fiscal_ledger.ENTRY_RETURN)
        self.assertEqual(r1["amount"], -120.0)
        self.assertEqual(r1["cumulative_total"], 110.0)

        ver1 = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(ver1["ok"], ver1["problems"])

        # 2e retour (solde complet — Article B)
        m2 = self.return_fn(updated1, [{"item_index": 1, "quantity": 1}], True, "Changement d'avis", "u1", datetime(2026, 4, 2, 11, 0, tzinfo=timezone.utc))
        self.assertTrue(m2["is_full_return"])
        updated2 = {
            **updated1,
            "items": m2["items"],
            "total_amount": m2["total_amount"],
            "returned_total": m2["returned_total"],
            "payments": m2["payments"],
            "tax_total": m2["tax_total"],
            "status": "cancelled",
            "cancelled_at": datetime(2026, 4, 2, 11, 0, tzinfo=timezone.utc),
            "returns": [m1["return_record"], m2["return_record"]],
        }
        await self.db.sales.update_one({"sale_id": "s_ret"}, {"$set": updated2})
        r2 = await fiscal_ledger.record_return(self.db, "owner_1", "store_a", updated2, m2["return_record"], timezone_name="Europe/Paris")
        self.assertEqual(r2["cumulative_total"], 0.0)

        ver2 = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(ver2["ok"], ver2["problems"])

        # Détection d'altération d'un retour
        await self.db.sales.update_one({"sale_id": "s_ret"}, {"$set": {"returned_total": 100.0}})
        ver3 = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertFalse(ver3["ok"])
        self.assertTrue(any(p["kind"] == "modified_sale" for p in ver3["problems"]))

    async def test_cancellation_after_partial_return_only_cancels_remainder(self):
        t0 = datetime(2026, 4, 5, 9, 0, tzinfo=timezone.utc)
        sale = _make_sale(
            "s_cp",
            "store_a",
            [
                {"product_id": "p1", "product_name": "X", "quantity": 2, "selling_price": 50.0, "total": 100.0, "tax_rate": 0.0, "tax_amount": 0.0},
            ],
            created_at=t0,
        )
        await self.db.sales.insert_one(sale)
        await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", sale, timezone_name="Europe/Paris")

        m1 = self.return_fn(sale, [{"item_index": 0, "quantity": 1}], True, "Retour partiel", "u1", datetime(2026, 4, 5, 10, 0, tzinfo=timezone.utc))
        updated = {**sale, "items": m1["items"], "total_amount": 50.0, "returned_total": 50.0, "original_total_amount": 100.0, "returns": [m1["return_record"]], "status": "cancelled"}
        await self.db.sales.update_one({"sale_id": "s_cp"}, {"$set": updated})
        await fiscal_ledger.record_return(self.db, "owner_1", "store_a", updated, m1["return_record"], timezone_name="Europe/Paris")
        cancel_entry = await fiscal_ledger.record_cancellation(self.db, "owner_1", "store_a", updated, timezone_name="Europe/Paris", reason="Annulation solde")
        self.assertEqual(cancel_entry["amount"], -50.0)
        self.assertEqual(cancel_entry["cumulative_total"], 0.0)
        ver = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(ver["ok"], ver["problems"])

    async def test_debt_payment_and_nondestructive_cancellation(self):
        t0 = datetime(2026, 5, 1, 10, 0, tzinfo=timezone.utc)
        pay = {
            "payment_id": "pay_1",
            "user_id": "owner_1",
            "store_id": "store_a",
            "customer_id": "c1",
            "amount": 3000.0,
            "payment_method": "wave",
            "created_at": t0,
            "status": "completed",
        }
        await self.db.customer_payments.insert_one(pay)
        e1 = await fiscal_ledger.record_debt_payment(self.db, "owner_1", "store_a", pay, timezone_name="Africa/Dakar")
        self.assertEqual(e1["amount"], 0.0)  # hors CA ventes (pas de double comptage)
        self.assertEqual(e1["cumulative_total"], 0.0)
        self.assertEqual(e1["debt_payment_amount"], 3000.0)
        self.assertEqual(e1["cumulative_debt_payments"], 3000.0)

        cancelled_pay = {**pay, "status": "cancelled", "cancelled_at": datetime(2026, 5, 1, 12, 0, tzinfo=timezone.utc), "cancellation_reason": "Erreur de saisie"}
        await self.db.customer_payments.update_one({"payment_id": "pay_1"}, {"$set": cancelled_pay})
        e2 = await fiscal_ledger.record_debt_payment_cancellation(self.db, "owner_1", "store_a", cancelled_pay, timezone_name="Africa/Dakar")
        self.assertEqual(e2["debt_payment_amount"], -3000.0)
        self.assertEqual(e2["cumulative_debt_payments"], 0.0)

        ver = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(ver["ok"], ver["problems"])

        # Suppression physique détectée
        await self.db.customer_payments.delete_one({"payment_id": "pay_1"})
        ver2 = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertFalse(ver2["ok"])
        self.assertTrue(any(p["kind"] == "deleted_debt_payment" for p in ver2["problems"]))

    async def test_training_mode_isolated_and_blocking_error(self):
        t0 = datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc)
        tr = _make_sale("s_train", "store_a", [{"product_id": "p1", "product_name": "Test", "quantity": 1, "selling_price": 500.0, "total": 500.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0, is_training=True)
        await self.db.sales.insert_one(tr)
        et = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", tr, timezone_name="Europe/Paris", training=True)
        self.assertEqual(et["amount"], 0.0)
        self.assertTrue(et["training"])

        real = _make_sale("s_real", "store_a", [{"product_id": "p1", "product_name": "Réel", "quantity": 1, "selling_price": 100.0, "total": 100.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0, is_training=False)
        await self.db.sales.insert_one(real)
        er = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", real, timezone_name="Europe/Paris", training=False)
        self.assertEqual(er["amount"], 100.0)
        self.assertFalse(er["training"])

        # Erreur bloquante si chaîne cassée (pas avalée)
        await self.db.fiscal_ledger.delete_one({"seq": 2})
        s3 = _make_sale("s_after_gap", "store_a", [{"product_id": "p1", "product_name": "X", "quantity": 1, "selling_price": 50.0, "total": 50.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0)
        with self.assertRaises(fiscal_ledger.FiscalLedgerError):
            await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s3, timezone_name="Europe/Paris")

    async def test_multi_store_isolation(self):
        t0 = datetime(2026, 7, 1, 9, 0, tzinfo=timezone.utc)
        sa = _make_sale("sa1", "store_a", [{"product_id": "p1", "product_name": "A", "quantity": 1, "selling_price": 100.0, "total": 100.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0)
        sb = _make_sale("sb1", "store_b", [{"product_id": "p1", "product_name": "B", "quantity": 1, "selling_price": 250.0, "total": 250.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0)
        await self.db.sales.insert_one(sa)
        await self.db.sales.insert_one(sb)
        ea = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", sa, timezone_name="Europe/Paris")
        eb = await fiscal_ledger.record_sale(self.db, "owner_1", "store_b", sb, timezone_name="Africa/Dakar")
        self.assertEqual(ea["seq"], 1)
        self.assertEqual(eb["seq"], 1)
        self.assertEqual(ea["timezone"], "Europe/Paris")
        self.assertEqual(eb["timezone"], "Africa/Dakar")
        self.assertTrue((await fiscal_ledger.verify(self.db, "owner_1", "store_a"))["ok"])
        self.assertTrue((await fiscal_ledger.verify(self.db, "owner_1", "store_b"))["ok"])

    async def test_zero_closures_vat_breakdown_jet_and_auto_annual_archive(self):
        # Vente fin 2025 avec deux taux de TVA (5.5% et 20%)
        s_2025 = _make_sale(
            "s2025",
            "store_a",
            [
                {"product_id": "p1", "product_name": "Livre", "quantity": 1, "selling_price": 105.5, "total": 105.5, "tax_rate": 5.5, "tax_amount": 5.5},
                {"product_id": "p2", "product_name": "Service", "quantity": 1, "selling_price": 120.0, "total": 120.0, "tax_rate": 20.0, "tax_amount": 20.0},
            ],
            created_at=datetime(2025, 12, 30, 12, 0, tzinfo=timezone.utc),
        )
        await self.db.sales.insert_one(s_2025)
        await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s_2025, timezone_name="Europe/Paris")

        # record_sale a déjà clôturé les périodes échues jusqu'à la veille ;
        # la tâche planifiée doit créer l'archive annuelle automatique de 2025.
        res = await fiscal_ledger.run_scheduled_closures_and_archives(self.db)
        self.assertEqual(res["archives_created"], 1)

        day_zero = await self.db.fiscal_closures.find_one({"owner_id": "owner_1", "store_id": "store_a", "period_type": "day", "period_key": "2026-01-01"})
        self.assertIsNotNone(day_zero)
        self.assertTrue(day_zero["zero_activity"])
        self.assertEqual(day_zero["totals"]["net_total"], 0.0)
        self.assertEqual(day_zero["cumulative_total"], 225.5)

        year_2025 = await self.db.fiscal_closures.find_one({"owner_id": "owner_1", "store_id": "store_a", "period_type": "year", "period_key": "2025"})
        self.assertEqual(year_2025["totals"]["by_tax_rate"]["5.5"]["tax_amount"], 5.5)
        self.assertEqual(year_2025["totals"]["by_tax_rate"]["20"]["tax_amount"], 20.0)

        # Archive d'une journée à zéro
        zero_archive = await fiscal_ledger.build_archive(self.db, "owner_1", "store_a", "day", "2026-01-01")
        self.assertIsNotNone(zero_archive)
        self.assertTrue(zero_archive["matches_first_archive"])
        self.assertEqual(zero_archive["entries"], [])

        # Vérification globale + JET intact
        ver_ok = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertTrue(ver_ok["ok"], ver_ok["problems"])
        self.assertGreater(ver_ok["events"], 0)

        # Altération du JET détectée
        await self.db.fiscal_events.update_one({"seq": 1}, {"$set": {"description": "altéré"}})
        ver_jet = await fiscal_ledger.verify(self.db, "owner_1", "store_a")
        self.assertFalse(ver_jet["ok"])
        self.assertTrue(any(p["kind"] == "event_integrity" for p in ver_jet["problems"]))

    async def test_legacy_v1_index_migration_is_idempotent(self):
        legacy_db = _FakeDB()
        await legacy_db.fiscal_counters.create_index([("owner_id", 1)], unique=True)
        await legacy_db.fiscal_ledger.create_index([("owner_id", 1), ("seq", 1)], unique=True)
        await legacy_db.fiscal_ledger.create_index([("owner_id", 1), ("sale_id", 1), ("type", 1)], unique=True)
        await legacy_db.fiscal_closures.create_index([("owner_id", 1), ("period_type", 1), ("period_key", 1)], unique=True)
        await legacy_db.fiscal_archives.create_index([("owner_id", 1), ("period_type", 1), ("period_key", 1)], unique=True)
        await legacy_db.fiscal_counters.insert_one({"owner_id": "old_owner", "seq": 0, "timezone": "Europe/Paris"})
        await legacy_db.fiscal_counters.insert_one({"owner_id": "old_owner_null", "store_id": None, "seq": 1, "timezone": "Europe/Paris"})

        await fiscal_ledger.ensure_indexes(legacy_db)
        await fiscal_ledger.ensure_indexes(legacy_db)  # idempotent

        migrated = await legacy_db.fiscal_counters.find_one({"owner_id": "old_owner"})
        self.assertEqual(migrated["store_id"], fiscal_ledger.LEGACY_V1_STORE_ID)
        migrated_null = await legacy_db.fiscal_counters.find_one({"owner_id": "old_owner_null"})
        self.assertEqual(migrated_null["store_id"], fiscal_ledger.LEGACY_V1_STORE_ID)
        c_indexes = await legacy_db.fiscal_counters.index_information()
        self.assertIn("owner_id_1_store_id_1", c_indexes)
        self.assertNotIn("owner_id_1", c_indexes)

    async def test_attestation_never_invents_editor_ids(self):
        for var in ("FISCAL_EDITOR_NAME", "FISCAL_EDITOR_SIRET", "FISCAL_EDITOR_ADDRESS", "FISCAL_EDITOR_SIGNATORY", "FISCAL_EDITOR_ROLE", "FISCAL_SOFTWARE_VERSION"):
            os.environ.pop(var, None)
        data = await fiscal_ledger.build_attestation_data(self.db, "owner_1", "store_a", {"name": "Ma Boutique"})
        self.assertIsNone(data["editor_siret"])
        self.assertFalse(data["ready_to_sign"])
        self.assertIn("editor_siret", data["missing_editor_fields"])
        html_doc = fiscal_ledger.render_attestation_html(data)
        self.assertIn("BOI-LETTRE-000242", html_doc)
        self.assertIn("compléter par l'éditeur", html_doc)

    async def test_editor_config_admin_crud_and_french_country_scope(self):
        self.assertTrue(fiscal_ledger.is_french_fiscal_country("FR"))
        self.assertTrue(fiscal_ledger.is_french_fiscal_country("GP"))
        self.assertFalse(fiscal_ledger.is_french_fiscal_country("SN"))
        self.assertFalse(fiscal_ledger.is_french_fiscal_country("CI"))

        st_fr = await fiscal_ledger.status(self.db, "owner_1", "store_a", country_code="FR")
        st_sn = await fiscal_ledger.status(self.db, "owner_1", "store_a", country_code="SN")
        self.assertTrue(st_fr["attestation_applicable"])
        self.assertFalse(st_sn["attestation_applicable"])

        with self.assertRaises(ValueError):
            await fiscal_ledger.save_editor_config(self.db, {"editor_siret": "12345"}, updated_by="admin@stockman.pro")

        saved = await fiscal_ledger.save_editor_config(
            self.db,
            {
                "editor_name": "Youssoupha Saer Ba (Stockman Pro)",
                "editor_legal_form": "Entreprise individuelle — RCS Compiègne 102 141 876",
                "editor_siret": "102 141 876 00015",
                "editor_address": "19 Rue de Vez, 60800 Crépy-en-Valois, France",
                "signatory_name": "Youssoupha Saer Ba",
                "signatory_role": "Fondateur / Entrepreneur individuel",
                "software_version": "1.0.26",
            },
            updated_by="admin@stockman.pro",
        )
        self.assertEqual(saved["editor_siret"], "10214187600015")
        self.assertEqual(saved["missing_editor_fields"], [])

        # Priorité base sur variable d'env
        os.environ["FISCAL_EDITOR_NAME"] = "Env Override Ignoré"
        try:
            att = await fiscal_ledger.build_attestation_data(self.db, "owner_1", "store_a", {"name": "Boutique FR"})
            self.assertEqual(att["editor_name"], "Youssoupha Saer Ba (Stockman Pro)")
            self.assertTrue(att["ready_to_sign"])
        finally:
            os.environ.pop("FISCAL_EDITOR_NAME", None)

        overview = await fiscal_ledger.admin_overview(self.db)
        self.assertTrue(overview["signed_hmac"])
        self.assertEqual(overview["editor_config"]["editor_siret"], "10214187600015")

        summary = await fiscal_ledger.admin_user_summary(
            self.db,
            "owner_1",
            [{"store_id": "store_a", "name": "Paris", "country_code": "FR"}, {"store_id": "store_b", "name": "Dakar", "country_code": "SN"}],
        )
        self.assertEqual(len(summary["stores"]), 2)
        self.assertTrue(summary["stores"][0]["attestation_applicable"])
        self.assertFalse(summary["stores"][1]["attestation_applicable"])

    async def test_imported_sales_stay_out_and_no_pii_copied(self):
        old_imp = {**_make_sale("old1", "store_a", [{"product_id": "p1", "product_name": "Ancien", "quantity": 1, "selling_price": 9000.0, "total": 9000.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=datetime(2025, 1, 1, tzinfo=timezone.utc)), "source": "import"}
        await self.db.sales.insert_one(old_imp)
        self.assertIsNone(await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", {**old_imp, "sale_id": "old2"}, timezone_name="Europe/Paris"))
        s1 = {**_make_sale("s_nopii", "store_a", [{"product_id": "p1", "product_name": "Gaze", "quantity": 1, "selling_price": 1500.0, "total": 1500.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=datetime(2026, 8, 1, 10, 0, tzinfo=timezone.utc)), "customer_name": "Client à ne pas copier"}
        await self.db.sales.insert_one(s1)
        entry = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s1, timezone_name="Europe/Paris")
        self.assertEqual(entry["seq"], 1)
        self.assertEqual(entry["cumulative_total"], 1500.0)
        self.assertNotIn("customer_name", entry["sale"])
        # Idempotence : une même vente n'est inscrite qu'une seule fois.
        again = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s1, timezone_name="Europe/Paris")
        self.assertEqual(again["seq"], 1)
        self.assertEqual(await self.db.fiscal_ledger.count_documents({"owner_id": "owner_1", "store_id": "store_a"}), 1)
        self.assertTrue((await fiscal_ledger.verify(self.db, "owner_1", "store_a"))["ok"])

    async def test_existing_sales_backfilled_in_order_and_training_cleanup(self):
        t0 = datetime(2026, 8, 10, 8, 0, tzinfo=timezone.utc)
        old1 = _make_sale("old1", "store_a", [{"product_id": "p1", "product_name": "A", "quantity": 1, "selling_price": 100.0, "total": 100.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=t0)
        old2 = _make_sale("old2", "store_a", [{"product_id": "p1", "product_name": "B", "quantity": 1, "selling_price": 200.0, "total": 200.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=datetime(2026, 8, 10, 9, 0, tzinfo=timezone.utc))
        await self.db.sales.insert_one(old2)
        await self.db.sales.insert_one(old1)
        new_tr = _make_sale("demo_tr", "store_a", [{"product_id": "p1", "product_name": "Demo", "quantity": 1, "selling_price": 900.0, "total": 900.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=datetime(2026, 8, 10, 10, 0, tzinfo=timezone.utc), is_training=True)
        await self.db.sales.insert_one(new_tr)
        entry = await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", new_tr, timezone_name="Europe/Paris", training=True)
        self.assertEqual(entry["seq"], 3)
        rows = await self.db.fiscal_ledger.find({"owner_id": "owner_1", "store_id": "store_a"}).sort("seq", 1).to_list(None)
        self.assertEqual([r["sale_id"] for r in rows], ["old1", "old2", "demo_tr"])
        self.assertEqual([r["backfilled"] for r in rows], [True, True, False])
        self.assertEqual(rows[-1]["cumulative_total"], 300.0)
        # La suppression d'une vente d'exercice (ex. guide) ne casse pas verify().
        await self.db.sales.delete_one({"sale_id": "demo_tr"})
        self.assertTrue((await fiscal_ledger.verify(self.db, "owner_1", "store_a"))["ok"])

    async def test_ledger_survives_account_deletion(self):
        s1 = _make_sale("s_keep", "store_a", [{"product_id": "p1", "product_name": "X", "quantity": 1, "selling_price": 1500.0, "total": 1500.0, "tax_rate": 0.0, "tax_amount": 0.0}], created_at=datetime(2026, 9, 1, 10, 0, tzinfo=timezone.utc))
        await self.db.sales.insert_one(s1)
        await fiscal_ledger.record_sale(self.db, "owner_1", "store_a", s1, timezone_name="Europe/Paris")
        self.assertTrue(await fiscal_ledger.mark_retention(self.db, "owner_1", "Ma boutique"))
        retention = await self.db.fiscal_retention.find_one({"owner_id": "owner_1"})
        self.assertIsNotNone(retention)
        self.assertFalse(await fiscal_ledger.mark_retention(self.db, "inconnu"))


class ServerFiscalWiringTests(unittest.TestCase):
    def test_server_guards_and_routes(self):
        self.assertIn('FISCAL_LEDGER_SECRET environment variable is not set. This is required in production.', SERVER_SOURCE)
        self.assertIn('fiscal_record_return(', SERVER_SOURCE)
        self.assertIn('is_training_sale = bool(sale_data.is_training)', SERVER_SOURCE)
        self.assertIn('/sales/{sale_id}/receipt-print', SERVER_SOURCE)
        self.assertIn('fiscal_closures_and_archives', SERVER_SOURCE)
        self.assertIn('/fiscal/events', SERVER_SOURCE)
        self.assertIn('/fiscal/attestation', SERVER_SOURCE)
        self.assertIn('/fiscal/training-mode', SERVER_SOURCE)
        self.assertIn('/fiscal/settings', SERVER_SOURCE)
        self.assertIn('/fiscal/attestation-preview', SERVER_SOURCE)
        self.assertIn('/users/{user_id}/fiscal/verify', SERVER_SOURCE)
        self.assertIn('fiscal_incident', (ROOT / "backend" / "admin_alerts.py").read_text(encoding="utf-8"))
        self.assertIn('run_scheduled_fiscal_closures_loop', SERVER_SOURCE)
        self.assertIn('_schedule_fiscal_incident_alert(', SERVER_SOURCE)

        # ecommerce_events must use a partial unique index instead of sparse=True on a compound key
        self.assertNotIn(
            'create_index([("site_slug", 1), ("client_event_id", 1)], unique=True, sparse=True)',
            SERVER_SOURCE,
        )
        self.assertIn("site_slug_client_event_unique", SERVER_SOURCE)
        self.assertIn(
            'partialFilterExpression={"client_event_id": {"$type": "string", "$gt": ""}}',
            SERVER_SOURCE,
        )

        # fiscal_ledger.ensure_indexes(db) must run before rag_service.index_documents() in init_rag_and_migrations
        init_start = SERVER_SOURCE.index("async def init_rag_and_migrations():")
        init_end = SERVER_SOURCE.index("asyncio.create_task(init_rag_and_migrations())", init_start)
        init_body = SERVER_SOURCE[init_start:init_end]
        self.assertLess(
            init_body.index("await fiscal_ledger.ensure_indexes(db)"),
            init_body.index("await rag_service.index_documents()"),
        )

        # _schedule_fiscal_incident_alert must not pass unsupported section= kwarg to admin_alert_service.notify
        alert_start = SERVER_SOURCE.index("def _schedule_fiscal_incident_alert(")
        alert_end = SERVER_SOURCE.index("async def run_scheduled_fiscal_closures_loop(", alert_start)
        alert_body = SERVER_SOURCE[alert_start:alert_end]
        self.assertNotIn("section=", alert_body)
        self.assertIn('severity="error"', alert_body)

        # Aucune suppression physique dans cancel_customer_payment
        cancel_start = SERVER_SOURCE.index("async def cancel_customer_payment(")
        cancel_end = SERVER_SOURCE.index("@api_router.get(\"/customers/{customer_id}/debt-history\")")
        cancel_body = SERVER_SOURCE[cancel_start:cancel_end]
        self.assertNotIn("db.customer_payments.delete_one", cancel_body)
        self.assertIn("fiscal_record_debt_payment_cancellation", cancel_body)


if __name__ == "__main__":
    unittest.main()
