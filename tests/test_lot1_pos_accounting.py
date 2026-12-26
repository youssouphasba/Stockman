from __future__ import annotations

import io
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import facturx
from openpyxl import load_workbook

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import accounting_exports
import facturx_service
import scale_barcode


def _ean13(prefix12: str) -> str:
    total = sum(int(d) if i % 2 == 0 else int(d) * 3 for i, d in enumerate(prefix12))
    check = (10 - (total % 10)) % 10
    return f"{prefix12}{check}"


# ===================== 1. BALANCES POIDS-PRIX EAN-13 =====================

def test_scale_barcode_weight_kg_decoding():
    code = _ean13("200014201250")  # prefix 20, PLU 00142, 1.250 kg
    assert scale_barcode.validate_ean13_check_digit(code) is True
    parsed = scale_barcode.parse_scale_barcode(code, currency="EUR")
    assert parsed is not None
    assert parsed["prefix"] == "20"
    assert parsed["mode"] == "weight"
    assert parsed["plu"] == "00142"
    assert parsed["plu_normalized"] == "142"
    assert parsed["value"] == 1.25
    assert parsed["unit"] == "kg"


def test_scale_barcode_price_eur_and_xof():
    code_eur = _ean13("260004501590")  # 15.90 EUR
    parsed_eur = scale_barcode.parse_scale_barcode(code_eur, currency="EUR")
    assert parsed_eur is not None
    assert parsed_eur["mode"] == "price"
    assert parsed_eur["value"] == 15.9
    assert parsed_eur["decimals"] == 2

    code_xof = _ean13("260004502500")  # 2500 XOF
    parsed_xof = scale_barcode.parse_scale_barcode(code_xof, currency="XOF")
    assert parsed_xof is not None
    assert parsed_xof["mode"] == "price"
    assert parsed_xof["value"] == 2500
    assert parsed_xof["decimals"] == 0


def test_scale_barcode_plu4_and_invalid_check_digit():
    cfg = scale_barcode.normalize_scale_barcode_config({
        "enabled": True,
        "verify_check_digit": True,
        "presets": [
            {"prefix": "21", "mode": "weight", "plu_digits": 4, "value_digits": 5, "decimals": 3, "unit": "kg", "has_value_check_digit": True},
        ],
    }, currency="EUR")
    code = _ean13("210123700450")  # prefix 21, PLU 0123, vcd 7, weight 0.450 kg
    parsed = scale_barcode.parse_scale_barcode(code, config=cfg, currency="EUR")
    assert parsed is not None
    assert parsed["plu"] == "0123"
    assert parsed["plu_normalized"] == "123"
    assert parsed["value"] == 0.45

    bad_digit = code[:-1] + str((int(code[-1]) + 1) % 10)
    assert scale_barcode.parse_scale_barcode(bad_digit, config=cfg, currency="EUR") is None


def test_scale_barcode_plu_matching_priority():
    products = [
        {"product_id": "p1", "name": "Tomates", "sku": "142", "is_active": True},
        {"product_id": "p2", "name": "Pommes", "sku": "2000142000000", "is_active": True},
    ]
    parsed = {"prefix": "20", "plu": "00142", "plu_normalized": "142"}
    match = scale_barcode.match_product_by_plu(products, parsed)
    assert match is not None
    assert match["product"]["product_id"] == "p1"


# ===================== 2. EXPORTS FEC & SYSCOHADA =====================

def _sample_ledger_data():
    now = datetime(2026, 12, 20, 10, 30, tzinfo=timezone.utc)
    sales = [
        {
            "sale_id": "sale_abc12345",
            "created_at": now,
            "total_amount": 120.0,
            "status": "completed",
            "payment_method": "card",
            "customer_id": "cust_1",
            "customer_name": "Atelier Martin",
            "items": [
                {"product_name": "Produit A", "tax_rate": 20.0, "tax_amount": 16.67},
                {"product_name": "Produit B", "tax_rate": 10.0, "tax_amount": 1.82},
            ],
        },
        {
            "sale_id": "sale_training",
            "created_at": now,
            "total_amount": 999.0,
            "status": "completed",
            "is_training": True,
            "payment_method": "cash",
        },
        {
            "sale_id": "sale_credit01",
            "created_at": now,
            "total_amount": 50.0,
            "status": "completed",
            "payment_method": "credit",
            "credit_debt_applied": 50.0,
        },
    ]
    customer_payments = [
        {"payment_id": "cpay_01", "created_at": now, "amount": 25.0, "payment_method": "cash", "customer_id": "cust_1", "status": "completed"},
        {"payment_id": "cpay_bad", "created_at": now, "amount": 500.0, "payment_method": "cash", "customer_id": "cust_1", "status": "cancelled"},
    ]
    expenses = [
        {"expense_id": "exp_rent", "created_at": now, "category": "loyer", "description": "Loyer décembre", "amount": 300.0, "payment_method": "bank"},
    ]
    supplier_payments = [
        {"payment_id": "spay_1", "order_id": "ord_1", "paid_at": now, "kind": "payment", "amount": 150.0, "method": "mobile_money", "supplier_name": "Grossiste"},
    ]
    return sales, customer_payments, expenses, supplier_payments


def test_fec_export_18_columns_balanced_and_excludes_training():
    sales, cpays, exps, spays = _sample_ledger_data()
    entries = accounting_exports.build_journal_entries(
        standard="fec",
        currency="EUR",
        sales=sales,
        customer_payments=cpays,
        expenses=exps,
        supplier_payments=spays,
    )
    check = accounting_exports.validate_entries_balance(entries)
    assert check["balanced"] is True
    assert check["total_debit"] == check["total_credit"]
    assert all("sale_training" not in str(e.get("PieceRef")) for e in entries)
    # 999 (training) and 500 (cancelled payment) must NOT be present
    assert all(e["Debit"] != Decimal("999.00") and e["Debit"] != Decimal("500.00") for e in entries)

    payload = accounting_exports.render_fec_tsv(entries)
    validation = accounting_exports.validate_fec_bytes(payload)
    assert validation["balanced"] is True
    assert not payload.startswith(b"\xef\xbb\xbf")

    lines = [l for l in payload.decode("utf-8").split("\n") if l]
    assert len(lines[0].split("\t")) == 18
    assert all(len(l.split("\t")) == 18 for l in lines[1:])

    filename = accounting_exports.build_fec_filename(
        {"invoice_siren": "102 141 876"},
        datetime(2026, 12, 31, tzinfo=timezone.utc),
    )
    assert filename == "102141876FEC20261231.txt"


def test_syscohada_export_xlsx_and_csv():
    sales, cpays, exps, spays = _sample_ledger_data()
    entries = accounting_exports.build_journal_entries(
        standard="syscohada",
        currency="XOF",
        sales=sales,
        customer_payments=cpays,
        expenses=exps,
        supplier_payments=spays,
    )
    codes = {e["CompteNum"] for e in entries}
    assert "701000" in codes
    assert "443100" in codes
    assert "571000" in codes
    assert "521200" in codes

    xlsx_bytes = accounting_exports.render_syscohada_xlsx(
        entries,
        profile={"invoice_business_name": "Boutique Dakar", "invoice_ninea": "001234567"},
        currency="XOF",
        period_start=datetime(2026, 12, 1, tzinfo=timezone.utc),
        period_end=datetime(2026, 12, 31, tzinfo=timezone.utc),
    )
    wb = load_workbook(io.BytesIO(xlsx_bytes))
    assert wb.sheetnames == ["Journal SYSCOHADA", "Balance Générale", "Synthèse & TVA"]

    csv_bytes = accounting_exports.render_syscohada_csv(entries)
    assert csv_bytes.startswith(b"\xef\xbb\xbf")
    csv_text = csv_bytes.decode("utf-8-sig")
    assert "701000" in csv_text
    assert ";" in csv_text


# ===================== 3. FACTUR-X (PDF/A-3 + EN 16931) =====================

def test_facturx_invoice_380_and_roundtrip_extraction():
    inv = {
        "invoice_id": "cinv_1",
        "invoice_number": "FAC-2026-0042",
        "invoice_label": "Facture",
        "document_type": "invoice",
        "issued_at": datetime(2026, 12, 26, tzinfo=timezone.utc),
        "sale_created_at": datetime(2026, 12, 25, tzinfo=timezone.utc),
        "payment_due_date": datetime(2027, 1, 25, tzinfo=timezone.utc),
        "currency": "EUR",
        "business_name": "Stockman Pro",
        "business_address": "19 Rue de Vez, 60800 Crépy-en-Valois",
        "business_legal_lines": ["SIREN : 102 141 876", "SIRET : 102 141 876 00015"],
        "country_code": "FR",
        "customer_name": "Commerce Exemple",
        "customer_billing_address": "10 Rue de la Paix, 75002 Paris",
        "customer_legal_lines": ["SIREN : 552 100 554"],
        "customer_is_professional": True,
        "status": "issued",
        "subtotal_ht": 150.0,
        "tax_total": 30.0,
        "total_amount": 180.0,
        "tax_breakdown": [{"tax_rate": 20.0, "base_ht": 150.0, "tax_amount": 30.0}],
        "items": [
            {"description": "Abonnement mensuel", "quantity": 1, "unit_price_ht": 100.0, "line_total_ht": 100.0, "tax_rate": 20.0, "tax_amount": 20.0, "line_total": 120.0},
            {"description": "Formation équipe", "quantity": 2, "unit_price_ht": 25.0, "line_total_ht": 50.0, "tax_rate": 20.0, "tax_amount": 10.0, "line_total": 60.0},
        ],
    }
    profile = {
        "invoice_business_name": "Stockman Pro",
        "invoice_business_address": "19 Rue de Vez, 60800 Crépy-en-Valois",
        "invoice_country_code": "FR",
        "invoice_siren": "102141876",
        "invoice_siret": "10214187600015",
    }
    pdf_bytes, xml_bytes, readiness = facturx_service.generate_facturx_pdf(inv, profile)
    assert readiness["ready"] is True
    assert b"<ram:TypeCode>380</ram:TypeCode>" in xml_bytes
    assert facturx.xml_check_xsd(xml_bytes, flavor="factur-x", level="en16931") is True

    name, extracted = facturx.get_xml_from_pdf(pdf_bytes, check_xsd=True)
    assert name == "factur-x.xml"
    assert b"FAC-2026-0042" in extracted


def test_facturx_credit_note_381_positive_amounts_valid_xsd():
    credit_note = {
        "invoice_id": "cinv_av1",
        "invoice_number": "AV-2026-0001",
        "invoice_label": "Avoir",
        "document_type": "credit_note",
        "original_invoice_number": "FAC-2026-0042",
        "original_invoice_issued_at": datetime(2026, 12, 26, tzinfo=timezone.utc),
        "credit_reason": "Retour client",
        "issued_at": datetime(2026, 12, 27, tzinfo=timezone.utc),
        "currency": "EUR",
        "business_name": "Stockman Pro",
        "business_address": "19 Rue de Vez, 60800 Crépy-en-Valois",
        "country_code": "FR",
        "customer_name": "Commerce Exemple",
        "customer_billing_address": "10 Rue de la Paix, 75002 Paris",
        "status": "issued",
        "subtotal_ht": -50.0,
        "tax_total": -10.0,
        "total_amount": -60.0,
        "items": [
            {"description": "Formation équipe", "quantity": -2, "unit_price_ht": -25.0, "line_total_ht": -50.0, "tax_rate": 20.0, "tax_amount": -10.0, "line_total": -60.0},
        ],
    }
    profile = {
        "invoice_business_name": "Stockman Pro",
        "invoice_business_address": "19 Rue de Vez, 60800 Crépy-en-Valois",
        "invoice_country_code": "FR",
        "invoice_siren": "102141876",
    }
    xml_bytes = facturx_service.build_facturx_xml(credit_note, profile)
    assert b"<ram:TypeCode>381</ram:TypeCode>" in xml_bytes
    assert b"FAC-2026-0042" in xml_bytes
    assert b"<ram:GrandTotalAmount>60.00</ram:GrandTotalAmount>" in xml_bytes
    assert facturx.xml_check_xsd(xml_bytes, flavor="factur-x", level="en16931") is True


# ===================== 4. ADAPTATION RÉGIONALE (PAYS & DEVISES) =====================

def test_recommended_accounting_standard_by_country():
    for code in ("FR", "GP", "MQ", "GF", "RE", "YT", "PM", "BL", "MF"):
        assert accounting_exports.recommended_standard_for_country(code) == "fec"
    for code in ("SN", "CI", "ML", "BF", "BJ", "TG", "NE", "GW", "CM", "GA", "CG", "TD", "CF", "GQ", "GN", "KM", "CD"):
        assert accounting_exports.recommended_standard_for_country(code) == "syscohada"
    for code in ("BE", "CH", "MA", "TN", "GB", "US", "CA", "DE", ""):
        assert accounting_exports.recommended_standard_for_country(code) == "standard"


def test_regional_export_warnings_and_standard_xlsx():
    check_ok = {"lines_count": 2, "balanced": True}
    w_sn = accounting_exports.build_export_warnings(standard="syscohada", profile={}, check=check_ok, country_code="SN")
    assert any("NINEA" in w for w in w_sn)

    w_ci = accounting_exports.build_export_warnings(standard="syscohada", profile={}, check=check_ok, country_code="CI")
    assert any("Identifiant fiscal ou RCCM" in w for w in w_ci)
    assert all("NINEA" not in w for w in w_ci)

    w_ma = accounting_exports.build_export_warnings(standard="standard", profile={}, check=check_ok, country_code="MA")
    assert w_ma == []

    sales, cpays, exps, spays = _sample_ledger_data()
    entries = accounting_exports.build_journal_entries(
        standard="standard",
        currency="MAD",
        sales=sales,
        customer_payments=cpays,
        expenses=exps,
        supplier_payments=spays,
    )
    xlsx_bytes = accounting_exports.render_accounting_xlsx(
        entries,
        profile={"invoice_business_name": "Magasin Casablanca"},
        currency="MAD",
        period_start=datetime(2026, 12, 1, tzinfo=timezone.utc),
        period_end=datetime(2026, 12, 31, tzinfo=timezone.utc),
        standard="standard",
    )
    wb = load_workbook(io.BytesIO(xlsx_bytes))
    assert wb.sheetnames == ["Journal Comptable", "Balance Générale", "Synthèse & TVA"]


def test_facturx_applicability_by_country():
    base_inv = {
        "document_type": "invoice",
        "business_name": "Commerce",
        "business_address": "1 Rue Principale",
        "items": [{"description": "Article", "quantity": 1, "unit_price_ht": 10.0}],
    }
    for code in ("FR", "GP", "DE", "BE"):
        rd = facturx_service.assess_facturx_readiness({**base_inv, "country_code": code}, {"invoice_country_code": code})
        assert rd["applicable"] is True
    for code in ("SN", "CI", "MA", "US", ""):
        rd = facturx_service.assess_facturx_readiness({**base_inv, "country_code": code}, {"invoice_country_code": code})
        assert rd["applicable"] is False

    # DOM-TOM (Guadeloupe) vérifie bien le SIREN comme en métropole
    rd_gp = facturx_service.assess_facturx_readiness({**base_inv, "country_code": "GP"}, {"invoice_country_code": "GP"})
    assert "siren_vendeur" in rd_gp["missing_fields"]

