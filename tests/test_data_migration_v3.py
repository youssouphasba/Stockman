import asyncio
import io
import sys
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import data_migration as mig  # noqa: E402
from services.catalog_service import CatalogService  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402

try:
    import openpyxl
    HAS_OPENPYXL = True
except ImportError:
    HAS_OPENPYXL = False


def run(coro):
    return asyncio.run(coro)


class FakeImportService:
    def __init__(self, db):
        self.db = db

    async def validate_and_prepare_products(self, rows, user_id, store_id):
        products = []
        for idx, row in enumerate(rows):
            products.append({
                "product_id": f"prod_{idx}_{row['name'][:4]}",
                "name": row["name"],
                "user_id": user_id,
                "store_id": store_id,
                "quantity": row.get("quantity", 0),
                "purchase_price": row.get("purchase_price", 0),
                "selling_price": row.get("selling_price", 0),
                "sku": row.get("sku", ""),
                "barcode": row.get("barcode"),
                "tax_rate": row.get("tax_rate"),
                "plu_code": row.get("plu_code"),
                "images": [row["image"]] if row.get("image") else [],
                "has_variants": bool(row.get("has_variants")),
                "variants": row.get("variants") or [],
                "options": row.get("options") or [],
                "is_active": True,
            })
        return {"products": products, "errors": []}

    async def execute_bulk_insert(self, products):
        if products:
            await self.db.products.insert_many(products)
        return len(products)


class FakeModel:
    def __init__(self, text):
        self.text = text
        self.calls = 0

    async def generate_content_async(self, _prompt):
        self.calls += 1
        return SimpleNamespace(text=self.text)


def _build_minimal_ods(rows_data):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        row_xml = []
        for row in rows_data:
            cells = "".join(
                f'<table:table-cell office:value-type="string"><text:p>{val}</text:p></table:table-cell>'
                for val in row
            )
            row_xml.append(f"<table:table-row>{cells}</table:table-row>")
        content_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<office:document-content '
            'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
            'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
            'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">'
            '<office:body><office:spreadsheet>'
            f'<table:table table:name="Stock">{"".join(row_xml)}</table:table>'
            '</office:spreadsheet></office:body></office:document-content>'
        )
        zf.writestr("content.xml", content_xml.encode("utf-8"))
    return buf.getvalue()


class DataMigrationV3Tests(unittest.TestCase):
    def test_ods_and_xls_html_and_xml_and_corrupt(self):
        ods = _build_minimal_ods([["Nom", "Prix", "Stock"], ["Sucre", "700", "25"]])
        tables = mig.read_tables(ods, "inventaire.ods")
        self.assertEqual(len(tables), 1)
        self.assertEqual(tables[0]["name"], "Stock")
        self.assertEqual(tables[0]["rows"][0]["Nom"], "Sucre")

        html_xls = (
            b"<html><body><table><tr><th>Nom</th><th>Prix</th></tr>"
            b"<tr><td>Cafe</td><td>1200</td></tr></table></body></html>"
        )
        tables_html = mig.read_tables(html_xls, "export.xls")
        self.assertEqual(tables_html[0]["rows"][0]["Nom"], "Cafe")

        xml_xls = (
            b'<?xml version="1.0"?>'
            b'<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">'
            b'<Worksheet ss:Name="Ventes"><Table>'
            b'<Row><Cell><Data ss:Type="String">Date</Data></Cell><Cell><Data ss:Type="String">Total</Data></Cell></Row>'
            b'<Row><Cell><Data ss:Type="String">2026-01-10</Data></Cell><Cell><Data ss:Type="Number">5000</Data></Cell></Row>'
            b'</Table></Worksheet></Workbook>'
        )
        tables_xml = mig.read_tables(xml_xls, "rapport.xls")
        self.assertEqual(tables_xml[0]["name"], "Ventes")
        self.assertEqual(tables_xml[0]["rows"][0]["Total"], "5000")

        with self.assertRaises(ValueError) as ctx:
            mig.read_tables(b"\xd0\xcf\x11\xe0", "vieux.xls")
        self.assertIn("xlsx", str(ctx.exception).lower())

    def test_competitor_detection_and_product_variants_and_fields(self):
        loyverse_cols = ["Handle", "Name", "Option 1 name", "Option 1 value", "SKU", "Barcode", "Default purchase cost", "Price", "In stock", "Image"]
        src = mig.detect_table_source(loyverse_cols, "export.csv")
        self.assertIsNotNone(src)
        self.assertEqual(src["id"], "loyverse")

        self.assertEqual(mig.detect_table_source(["Title", "Handle", "Variant SKU", "Variant Price", "Variant Inventory Qty"])["id"], "shopify")
        self.assertEqual(mig.detect_table_source(["Item name", "Variation name", "GTIN", "Current quantity"])["id"], "square")
        self.assertEqual(mig.detect_table_source(["Item name", "Variations", "Low stock threshold"])["id"], "sumup")
        self.assertEqual(mig.detect_table_source(["Variant name", "Option 1 name", "VAT pct"])["id"], "zettle")
        self.assertEqual(mig.detect_table_source(["Internal Reference", "Sales Price", "Quantity On Hand"])["id"], "odoo")
        self.assertEqual(mig.detect_table_source(["Regular price", "Stock", "Categories"])["id"], "woocommerce")
        self.assertEqual(mig.detect_table_source(["Product model", "Product price", "Product barcode"])["id"], "hiboutik")

        mapping = mig.mapping_for_kind(
            ["Handle", "Name", "Option 1 name", "Option 1 value", "SKU", "Barcode", "Price", "In stock", "TVA", "PLU", "Image"],
            mig.KIND_PRODUCTS,
        )
        rows = [
            {"Handle": "tshirt-wax", "Name": "T-shirt Wax", "Option 1 name": "Taille", "Option 1 value": "M", "SKU": "TS-M", "Barcode": "3017620422003", "Price": "10000", "In stock": "4", "TVA": "18", "PLU": "101", "Image": "https://cdn.example.com/ts.jpg"},
            {"Handle": "tshirt-wax", "Name": "", "Option 1 name": "Taille", "Option 1 value": "L", "SKU": "TS-L", "Barcode": "3017620422010", "Price": "10000", "In stock": "6", "TVA": "18", "PLU": "101", "Image": "https://cdn.example.com/ts.jpg"},
        ]
        prep = mig.prepare_products(rows, mapping, existing=[])
        self.assertEqual(len(prep["rows"]), 1)
        prod = prep["rows"][0]
        self.assertTrue(prod["has_variants"])
        self.assertEqual(len(prod["variants"]), 2)
        self.assertEqual(prod["quantity"], 10.0)
        self.assertEqual(prod["tax_rate"], 18.0)
        self.assertEqual(prod["plu_code"], "101")
        self.assertEqual(prod["image"], "https://cdn.example.com/ts.jpg")

    def test_duplicate_mode_update_and_undo_restore(self):
        db = FakeDatabase()
        svc = FakeImportService(db)
        run(db.products.insert_one({
            "product_id": "p1", "user_id": "owner_1", "store_id": "s1", "name": "Riz 25kg",
            "sku": "RIZ25", "quantity": 5.0, "purchase_price": 12000.0, "selling_price": 15000.0, "is_active": True,
        }))
        run(db.customers.insert_one({
            "customer_id": "c1", "user_id": "owner_1", "store_id": "s1", "name": "Moussa Diop",
            "phone": "770001122", "current_debt": 5000.0, "loyalty_points": 10, "credit_balance": 0.0,
        }))
        tables = [
            {
                "name": "Produits",
                "columns": ["Nom", "SKU", "Quantité", "Prix de vente"],
                "rows": [{"Nom": "Riz 25kg", "SKU": "RIZ25", "Quantité": "20", "Prix de vente": "16500"}],
            },
            {
                "name": "Clients",
                "columns": ["Nom", "Téléphone", "Points de fidélité", "Avoir"],
                "rows": [{"Nom": "Moussa Diop", "Téléphone": "770001122", "Points de fidélité": "35", "Avoir": "2000"}],
            },
        ]
        draft = run(mig.create_draft(db, "owner_1", "s1", "owner_1", "maj.csv", tables))
        run(mig.change_table_options(db, run(mig.get_draft(db, draft["draft_id"], "owner_1")), 0, {"duplicate_mode": "update"}))
        run(mig.change_table_options(db, run(mig.get_draft(db, draft["draft_id"], "owner_1")), 1, {"duplicate_mode": "update"}))
        loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        report = run(mig.run_import(db, loaded, "owner_1", svc))
        self.assertEqual(report["products_updated"], 1)
        self.assertEqual(report["customers_updated"], 1)

        updated_p = run(db.products.find_one({"product_id": "p1"}))
        self.assertEqual(updated_p["selling_price"], 16500.0)
        self.assertEqual(updated_p["quantity"], 20.0)
        updated_c = run(db.customers.find_one({"customer_id": "c1"}))
        self.assertEqual(updated_c["loyalty_points"], 35)
        self.assertEqual(updated_c["credit_balance"], 2000.0)

        undo_res = run(mig.undo_batch(db, report["batch_id"], "owner_1"))
        self.assertEqual(undo_res["products_restored"], 1)
        self.assertEqual(undo_res["customers_restored"], 1)
        restored_p = run(db.products.find_one({"product_id": "p1"}))
        self.assertEqual(restored_p["selling_price"], 15000.0)
        self.assertEqual(restored_p["quantity"], 5.0)
        restored_c = run(db.customers.find_one({"customer_id": "c1"}))
        self.assertEqual(restored_c["loyalty_points"], 10)
        self.assertEqual(restored_c["credit_balance"], 0.0)

    def test_suppliers_import_and_undo_guard(self):
        db = FakeDatabase()
        svc = FakeImportService(db)
        tables = [{
            "name": "Fournisseurs",
            "columns": ["Nom", "Téléphone", "Contact", "Solde dû", "Conditions de paiement"],
            "rows": [
                {"Nom": "Grossiste Alpha", "Téléphone": "771112233", "Contact": "Ibrahima", "Solde dû": "125000", "Conditions de paiement": "30 jours"},
                {"Nom": "Grossiste Beta", "Téléphone": "774445566", "Contact": "Awa", "Solde dû": "0", "Conditions de paiement": "Comptant"},
            ],
        }]
        draft = run(mig.create_draft(db, "owner_1", "s1", "owner_1", "fournisseurs.csv", tables))
        self.assertEqual(draft["tables"][0]["kind"], mig.KIND_SUPPLIERS)
        self.assertEqual(draft["tables"][0]["suppliers_ready"], 2)
        self.assertEqual(draft["tables"][0]["suppliers_balance_total"], 125000.0)

        loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        report = run(mig.run_import(db, loaded, "owner_1", svc))
        self.assertEqual(report["suppliers_created"], 2)

        alpha = run(db.suppliers.find_one({"name": "Grossiste Alpha"}))
        run(db.supplier_orders.insert_one({"order_id": "ord_1", "user_id": "owner_1", "supplier_id": alpha["supplier_id"]}))

        undo_res = run(mig.undo_batch(db, report["batch_id"], "owner_1"))
        self.assertEqual(undo_res["suppliers_removed"], 1)
        self.assertEqual(undo_res["suppliers_kept"], 1)

    def test_list_batches_preserves_concierge_metadata(self):
        db = FakeDatabase()
        svc = FakeImportService(db)
        draft = run(mig.create_draft(
            db, "owner_1", "s1", "admin_1", "concierge.csv",
            [{"name": "Produits", "columns": ["Nom", "Prix de vente"], "rows": [{"Nom": "Savon", "Prix de vente": "500"}]}],
        ))
        loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        report = run(mig.run_import(db, loaded, "admin_1", svc))
        run(db.migration_batches.update_one(
            {"batch_id": report["batch_id"]},
            {"$set": {"concierge_admin_id": "admin_1", "concierge_admin_email": "ops@stockman.pro"}},
        ))
        batches = run(mig.list_batches(db, "owner_1", "s1"))
        self.assertEqual(len(batches), 1)
        self.assertEqual(batches[0]["concierge_admin_id"], "admin_1")
        self.assertEqual(batches[0]["concierge_admin_email"], "ops@stockman.pro")

    def test_xlsx_merged_title_and_two_row_headers(self):
        if not HAS_OPENPYXL:
            self.skipTest("openpyxl absent")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Catalogue"
        ws.merge_cells("A1:F1")
        ws["A1"] = "INVENTAIRE 2026"
        ws.merge_cells("A2:B2")
        ws["A2"] = "Produit"
        ws.merge_cells("C2:D2")
        ws["C2"] = "Prix"
        ws.merge_cells("E2:F2")
        ws["E2"] = "Stock"
        ws.append(["Code", "Désignation", "Achat", "Vente", "Actuel", "Minimum"])
        ws.append(["R01", "Riz 25kg", 12000, 15000, 20, 5])
        buf = io.BytesIO()
        wb.save(buf)

        tables = mig.read_tables(buf.getvalue(), "catalogue.xlsx")
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]["rows"]), 1)
        guess = mig.guess_table(tables[0]["columns"], tables[0]["name"])
        self.assertEqual(guess["kind"], mig.KIND_PRODUCTS)
        row = tables[0]["rows"][0]
        mapping = guess["mapping"]
        self.assertEqual(row[mapping["sku"]], "R01")
        self.assertEqual(row[mapping["name"]], "Riz 25kg")
        self.assertEqual(row[mapping["purchase_price"]], 12000)
        self.assertEqual(row[mapping["selling_price"]], 15000)
        self.assertEqual(row[mapping["quantity"]], 20)
        self.assertEqual(row[mapping["min_stock"]], 5)

    def test_xlsx_mixed_vertical_and_horizontal_merged_headers(self):
        if not HAS_OPENPYXL:
            self.skipTest("openpyxl absent")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Articles"
        ws.merge_cells("A1:A2")
        ws["A1"] = "Nom"
        ws.merge_cells("B1:B2")
        ws["B1"] = "SKU"
        ws.merge_cells("C1:D1")
        ws["C1"] = "Prix"
        ws["C2"] = "Achat"
        ws["D2"] = "Vente"
        ws.append(["Sucre 1kg", "SUC-1", 600, 800])
        buf = io.BytesIO()
        wb.save(buf)

        tables = mig.read_tables(buf.getvalue(), "articles.xlsx")
        self.assertEqual(len(tables[0]["rows"]), 1)
        guess = mig.guess_table(tables[0]["columns"], tables[0]["name"])
        self.assertEqual(guess["kind"], mig.KIND_PRODUCTS)
        mapping = guess["mapping"]
        row = tables[0]["rows"][0]
        self.assertEqual(row[mapping["name"]], "Sucre 1kg")
        self.assertEqual(row[mapping["sku"]], "SUC-1")
        self.assertEqual(row[mapping["purchase_price"]], 600)
        self.assertEqual(row[mapping["selling_price"]], 800)

    def test_ods_merged_headers_with_covered_cells(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            content_xml = (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<office:document-content '
                'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
                'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
                'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">'
                '<office:body><office:spreadsheet>'
                '<table:table table:name="Produits">'
                '<table:table-row>'
                '<table:table-cell table:number-rows-spanned="2"><text:p>Nom</text:p></table:table-cell>'
                '<table:table-cell table:number-columns-spanned="2"><text:p>Prix</text:p></table:table-cell>'
                '<table:covered-table-cell/>'
                '</table:table-row>'
                '<table:table-row>'
                '<table:covered-table-cell/>'
                '<table:table-cell><text:p>Achat</text:p></table:table-cell>'
                '<table:table-cell><text:p>Vente</text:p></table:table-cell>'
                '</table:table-row>'
                '<table:table-row>'
                '<table:table-cell><text:p>Huile 1L</text:p></table:table-cell>'
                '<table:table-cell office:value-type="float" office:value="1100"><text:p>1100</text:p></table:table-cell>'
                '<table:table-cell office:value-type="float" office:value="1500"><text:p>1500</text:p></table:table-cell>'
                '</table:table-row>'
                '</table:table></office:spreadsheet></office:body></office:document-content>'
            )
            zf.writestr("content.xml", content_xml.encode("utf-8"))

        tables = mig.read_tables(buf.getvalue(), "fusion.ods")
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]["rows"]), 1)
        guess = mig.guess_table(tables[0]["columns"], tables[0]["name"])
        self.assertEqual(guess["kind"], mig.KIND_PRODUCTS)
        row = tables[0]["rows"][0]
        mapping = guess["mapping"]
        self.assertEqual(row[mapping["name"]], "Huile 1L")
        self.assertEqual(row[mapping["purchase_price"]], "1100")
        self.assertEqual(row[mapping["selling_price"]], "1500")

    def test_html_xls_colspan_and_rowspan_headers(self):
        html_xls = (
            b"<html><body><table>"
            b'<tr><th rowspan="2">Nom</th><th colspan="2">Prix</th></tr>'
            b"<tr><th>Achat</th><th>Vente</th></tr>"
            b"<tr><td>Lait 1L</td><td>700</td><td>950</td></tr>"
            b"</table></body></html>"
        )
        tables = mig.read_tables(html_xls, "export_fusion.xls")
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]["rows"]), 1)
        guess = mig.guess_table(tables[0]["columns"], tables[0]["name"])
        self.assertEqual(guess["kind"], mig.KIND_PRODUCTS)
        row = tables[0]["rows"][0]
        mapping = guess["mapping"]
        self.assertEqual(row[mapping["name"]], "Lait 1L")
        self.assertEqual(row[mapping["purchase_price"]], "700")
        self.assertEqual(row[mapping["selling_price"]], "950")

    def test_all_text_simple_table_does_not_eat_first_data_row(self):
        matrix = [
            ["Nom", "Catégorie", "Unité"],
            ["Riz", "Épicerie", "kg"],
            ["Huile", "Épicerie", "L"],
        ]
        table = mig.table_from_matrix("Simple", matrix)
        self.assertIsNotNone(table)
        self.assertEqual(table["columns"], ["Nom", "Catégorie", "Unité"])
        self.assertEqual(len(table["rows"]), 2)
        self.assertEqual(table["rows"][0]["Nom"], "Riz")

    def test_xlsb_reader_and_corrupt_xlsb(self):
        class FakeCell:
            def __init__(self, v):
                self.v = v

        class FakeSheet:
            def __init__(self, data):
                self._data = data

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def rows(self):
                return [[FakeCell(v) for v in r] for r in self._data]

        class FakeWorkbook:
            sheets = ["Ventes"]

            def __init__(self, _buf):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def get_sheet(self, _name):
                return FakeSheet([
                    ["Prix", None, "Nom"],
                    ["Achat", "Vente", None],
                    [1000.0, 1500.0, "Café 250g"],
                ])

        with patch("pyxlsb.open_workbook", FakeWorkbook):
            tables = mig.read_tables(b"PK_FAKE_XLSB", "export.xlsb")
            self.assertEqual(len(tables), 1)
            self.assertEqual(len(tables[0]["rows"]), 1)
            guess = mig.guess_table(tables[0]["columns"], tables[0]["name"])
            self.assertEqual(guess["kind"], mig.KIND_PRODUCTS)
            row = tables[0]["rows"][0]
            mapping = guess["mapping"]
            self.assertEqual(row[mapping["name"]], "Café 250g")
            self.assertEqual(row[mapping["purchase_price"]], 1000)
            self.assertEqual(row[mapping["selling_price"]], 1500)

        with self.assertRaises(ValueError) as ctx:
            mig.read_tables(b"not-a-valid-xlsb", "corrompu.xlsb")
        self.assertIn("xlsb", str(ctx.exception).lower())

    def test_negative_debt_as_credit_toggle(self):
        db = FakeDatabase()
        tables = [{
            "name": "Dettes",
            "columns": ["Nom", "Téléphone", "Dette"],
            "rows": [{"Nom": "Fatou", "Téléphone": "778889900", "Dette": "-3500"}],
        }]
        draft = run(mig.create_draft(db, "owner_1", "s1", "owner_1", "dettes.csv", tables))
        self.assertEqual(draft["tables"][0]["negative_debt_count"], 1)
        self.assertEqual(draft["tables"][0].get("credit_total") or 0, 0)

        loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        updated = run(mig.change_table_options(db, loaded, 0, {"import_negative_debt_as_credit": True}))
        self.assertEqual(updated["credit_total"], 3500.0)

    def test_chunked_draft_error_rows_past_100_and_cleanup(self):
        db = FakeDatabase()
        svc = FakeImportService(db)
        rows = [{"Nom": f"Article {i}", "Prix de vente": "1000", "Quantité": "2"} for i in range(1200)]
        rows[1150]["Prix de vente"] = "-500"  # erreur au-delà de la ligne 100 et > 1000
        tables = [{"name": "Catalogue", "columns": ["Nom", "Prix de vente", "Quantité"], "rows": rows}]

        draft = run(mig.create_draft(db, "owner_1", "s1", "owner_1", "gros.csv", tables))
        chunks = run(db.migration_draft_chunks.find({"draft_id": draft["draft_id"]}).to_list(20))
        self.assertGreaterEqual(len(chunks), 1)
        error_rows = draft["tables"][0]["error_rows"]
        self.assertTrue(any(er["row_index"] == 1150 for er in error_rows))

        loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        err_page = run(mig.get_table_rows_page(db, loaded, 0, offset=0, limit=50, errors_only=True))
        self.assertEqual(err_page["total"], 1)
        self.assertEqual(err_page["rows"][0]["row_index"], 1150)

        # Corriger la ligne 1150 puis importer -> les chunks doivent être nettoyés.
        run(mig.update_table_row(db, loaded, 0, 1150, {"selling_price": "1500"}))
        reloaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
        self.assertEqual(reloaded["tables"][0]["rows"][1150]["Prix de vente"], "1500")
        report = run(mig.run_import(db, reloaded, "owner_1", svc))
        self.assertEqual(report["products_created"], 1200)
        leftover_chunks = run(db.migration_draft_chunks.find({"draft_id": draft["draft_id"]}).to_list(20))
        self.assertEqual(len(leftover_chunks), 0)

    def test_template_xlsx_headers_only(self):
        if not HAS_OPENPYXL:
            self.skipTest("openpyxl absent")
        content = mig.generate_template_xlsx()
        wb = openpyxl.load_workbook(io.BytesIO(content))
        self.assertEqual(wb.sheetnames, ["Produits", "Clients et Dettes", "Fournisseurs", "Ventes", "Dépenses"])
        for sheet in wb.worksheets:
            # Ligne 1 = en-têtes, aucune donnée simulée.
            self.assertEqual(sheet.max_row, 1)

    def test_parse_free_text_deterministic_without_model(self):
        tables = run(mig.parse_free_text_to_tables("Sucre 1kg 800\nHuile 1L 1500", model=None))
        self.assertGreaterEqual(len(tables), 1)
        self.assertGreaterEqual(len(tables[0]["rows"]), 2)

        ai_model = FakeModel('[{"kind":"products","name":"Dictée","columns":["name","selling_price"],"rows":[{"name":"Thé vert","selling_price":"2500"}]}]')
        ai_tables = run(mig.parse_free_text_to_tables("Thé vert 2500", model=ai_model))
        self.assertEqual(ai_tables[0]["rows"][0]["name"], "Thé vert")
        self.assertEqual(ai_model.calls, 1)

    def test_lookup_barcode_enriched_and_draft_enrichment(self):
        db = FakeDatabase()
        svc = CatalogService(db)
        fake_resp = SimpleNamespace(
            status_code=200,
            json=lambda: {
                "status": 1,
                "product": {
                    "product_name": "Nutella 400g",
                    "brands": "Ferrero",
                    "categories": "Pâtes à tartiner",
                    "image_front_url": "https://images.openfoodfacts.org/nutella.jpg",
                },
            },
        )
        fake_client = AsyncMock()
        fake_client.__aenter__.return_value = fake_client
        fake_client.__aexit__.return_value = False
        fake_client.get.return_value = fake_resp

        with patch("httpx.AsyncClient", return_value=fake_client):
            enriched = run(svc.lookup_barcode_enriched("3017620422003"))
            self.assertIsNotNone(enriched)
            self.assertIn("Nutella", enriched["display_name"])
            self.assertNotIn("selling_price", enriched)

            draft = run(mig.create_draft(
                db, "owner_1", "s1", "owner_1", "ean.csv",
                [{"name": "Produits", "columns": ["Nom", "Code-barres", "Prix de vente"], "rows": [{"Nom": "", "Code-barres": "3017620422003", "Prix de vente": "3500"}]}],
            ))
            loaded = run(mig.get_draft(db, draft["draft_id"], "owner_1"))
            updated = run(mig.enrich_product_table_barcodes(db, loaded, 0, svc))
            self.assertEqual(updated["enriched_count"], 1)
            self.assertEqual(updated["products_ready"], 1)


if __name__ == "__main__":
    unittest.main()
