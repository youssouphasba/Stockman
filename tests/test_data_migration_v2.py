"""Tests pour la reprise de données v2 (multi-fichiers, édition/suppression/ajout de lignes, résumés IA)."""

import asyncio
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import data_migration as mig  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402


def run(coro):
    return asyncio.run(coro)


class _FakeModel:
    def __init__(self, response_payload: dict):
        self._payload = response_payload

    async def generate_content_async(self, parts):
        return SimpleNamespace(text=json.dumps(self._payload, ensure_ascii=False))


class DataMigrationV2Tests(unittest.TestCase):
    def test_editable_rows_and_inline_row_crud(self):
        db = FakeDatabase()
        tables = [
            {
                "name": "Catalogue",
                "columns": ["Nom", "Stock", "Prix vente"],
                "rows": [
                    {"Nom": "Riz 25kg", "Stock": "12", "Prix vente": "18500"},
                    {"Nom": "Huile 5L", "Stock": "5", "Prix vente": "5500"},
                ],
            }
        ]
        summary = run(mig.create_draft(db, "owner_1", "store_1", "user_1", "stock.csv", tables, file_warnings=["page2.jpg : floue"]))
        self.assertEqual(summary["warnings"], ["page2.jpg : floue"])
        t0 = summary["tables"][0]
        self.assertEqual(t0["kind"], "products")
        self.assertEqual(len(t0["editable_rows"]), 2)
        self.assertEqual(t0["editable_rows"][0]["values"]["name"], "Riz 25kg")

        draft = run(mig.get_draft(db, summary["draft_id"], "owner_1"))
        updated = run(mig.update_table_row(db, draft, 0, 0, {"name": "Riz parfumé 25kg", "purchase_price": "16000"}))
        self.assertEqual(updated["editable_rows"][0]["values"]["name"], "Riz parfumé 25kg")
        self.assertEqual(updated["editable_rows"][0]["values"]["purchase_price"], "16000")

        draft = run(mig.get_draft(db, summary["draft_id"], "owner_1"))
        after_add = run(mig.add_table_row(db, draft, 0, {"name": "Sucre 1kg", "quantity": "38", "selling_price": "700"}))
        self.assertEqual(after_add["row_count"], 3)
        self.assertEqual(after_add["products_ready"], 3)

        draft = run(mig.get_draft(db, summary["draft_id"], "owner_1"))
        after_del = run(mig.delete_table_row(db, draft, 0, 1))
        self.assertEqual(after_del["row_count"], 2)
        self.assertEqual([r["values"]["name"] for r in after_del["editable_rows"]], ["Riz parfumé 25kg", "Sucre 1kg"])

    def test_append_tables_to_draft_adds_new_tables_and_warnings(self):
        db = FakeDatabase()
        summary = run(
            mig.create_draft(
                db,
                "owner_1",
                "store_1",
                "user_1",
                "produits.csv",
                [{"name": "Produits", "columns": ["Nom", "Prix vente"], "rows": [{"Nom": "Farine 1kg", "Prix vente": "650"}]}],
            )
        )
        draft = run(mig.get_draft(db, summary["draft_id"], "owner_1"))
        appended = run(
            mig.append_tables_to_draft(
                db,
                draft,
                "clients.csv",
                [{"name": "Clients", "columns": ["Client", "Dette"], "rows": [{"Client": "Khady Ba", "Dette": "5160"}]}],
                file_warnings=["compta.png : partiellement tronquée"],
            )
        )
        self.assertEqual(len(appended["tables"]), 2)
        self.assertEqual(appended["tables"][0]["kind"], "products")
        self.assertEqual(appended["tables"][1]["kind"], "customers")
        self.assertEqual(appended["tables"][1]["index"], 1)
        self.assertIn("compta.png : partiellement tronquée", appended["warnings"])

    def test_ai_read_document_handles_summary_screen_and_unreadable_reason(self):
        summary_model = _FakeModel({
            "tables": [
                {
                    "kind": "sales",
                    "title": "Bilan CA Décembre",
                    "is_summary": True,
                    "note": "Totaux globaux sans détail par ticket.",
                    "rows": [{"date": "2026-12-08", "product_name": "Reprise CA (bilan)", "total": 35800}],
                },
                {
                    "kind": "expenses",
                    "title": "Charges Décembre",
                    "is_summary": True,
                    "rows": [{"date": "2026-12-08", "description": "Reprise charges (bilan)", "amount": 45000, "category": "other"}],
                },
            ],
            "unreadable_reason": None,
        })
        tables = run(mig.ai_read_document(b"img", "image/jpeg", "compta.jpg", summary_model))
        self.assertEqual(len(tables), 2)
        self.assertTrue(tables[0]["is_summary"])
        self.assertEqual(tables[0]["note"], "Totaux globaux sans détail par ticket.")
        self.assertTrue(tables[1]["is_summary"])
        self.assertIn("écran récapitulatif", tables[1]["note"])

        bad_model = _FakeModel({"tables": [], "unreadable_reason": "Photo trop floue pour lire les chiffres."})
        with self.assertRaises(ValueError) as ctx:
            run(mig.ai_read_document(b"img", "image/jpeg", "floue.jpg", bad_model))
        self.assertIn("Photo trop floue", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
