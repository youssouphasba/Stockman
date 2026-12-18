import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import invoice_legal as il


def test_france_identity_and_mentions_pro():
    profile = {
        "invoice_legal_form": "SARL",
        "invoice_capital": "10 000 €",
        "invoice_siren": "123456789",
        "invoice_siret": "12345678900012",
        "invoice_vat_number": "FR12123456789",
        "invoice_operation_nature": "biens",
    }
    lines = il.legal_identity_lines(profile, "FR")
    assert "SARL au capital de 10 000 €" in lines
    assert "SIREN : 123456789" in lines
    assert "SIRET : 12345678900012" in lines
    assert any("TVA intracommunautaire" in line for line in lines)
    mentions = il.legal_footer_mentions(profile, "FR", customer_is_professional=True)
    assert any("Escompte pour paiement anticipé : néant" in m for m in mentions)
    assert any("40 €" in m for m in mentions)
    assert any("Nature des opérations : livraison de biens" in m for m in mentions)
    # Particulier : pas d'indemnité forfaitaire entre professionnels.
    mentions_b2c = il.legal_footer_mentions(profile, "FR", customer_is_professional=False)
    assert not any("40 €" in m for m in mentions_b2c)


def test_france_franchise_and_debits():
    profile = {"invoice_vat_franchise": True, "invoice_vat_on_debits": True}
    mentions = il.legal_footer_mentions(profile, "FR")
    assert "TVA non applicable, art. 293 B du CGI" in mentions
    assert any("débits" in m for m in mentions)


def test_senegal_ninea_rccm_entreprenant_cgu():
    profile = {
        "invoice_ninea": "001234567",
        "invoice_rccm_number": "SN DKR 2024 A 1234",
        "invoice_rccm_place": "Dakar",
        "invoice_tax_regime": "cgu",
    }
    lines = il.legal_identity_lines(profile, "SN")
    assert "NINEA : 001234567" in lines
    assert "RCCM : SN DKR 2024 A 1234 (Dakar)" in lines
    assert any("CGU" in m for m in il.legal_footer_mentions(profile, "SN"))
    entre = {"invoice_entreprenant_declaration": "DECL-1", "invoice_entreprenant_exempt": True}
    lines = il.legal_identity_lines(entre, "SN")
    assert any("Déclaration d'activité" in line for line in lines)
    assert any("dispensé d'immatriculation" in line for line in lines)


def test_eurozone_other_country():
    profile = {
        "invoice_vat_number": "BE0123456789",
        "invoice_registry_label": "KBO",
        "invoice_registry_id": "0123.456.789",
        "invoice_exemption_reference": "Autoliquidation, art. 44 de la directive TVA",
    }
    lines = il.legal_identity_lines(profile, "BE")
    assert any("BE0123456789" in line for line in lines)
    assert "KBO : 0123.456.789" in lines
    assert any("Autoliquidation" in m for m in il.legal_footer_mentions(profile, "BE"))


def test_no_invented_numbers():
    assert il.legal_identity_lines({}, "FR") == []
    assert il.legal_identity_lines({}, "SN") == []
    assert il.customer_legal_lines({}, "FR") == []


def test_validation():
    assert il.validate_invoice_legal_fields({"invoice_siren": "123"}) != []
    assert il.validate_invoice_legal_fields({"invoice_siret": "12345678900012"}) == []
    errors = il.validate_invoice_legal_fields(
        {"invoice_siren": "123456789", "invoice_siret": "98765432100012"}
    )
    assert any("SIRET doit commencer" in e for e in errors)
    errors = il.validate_invoice_legal_fields(
        {"invoice_country_code": "FR", "invoice_vat_number": "FR123"}
    )
    assert errors != []
    assert il.validate_invoice_legal_fields(
        {"invoice_country_code": "FR", "invoice_vat_number": "FR12123456789"}
    ) == []
    assert il.validate_invoice_legal_fields({"invoice_payment_due_days": 400}) != []


def test_customer_lines_by_country():
    customer = {"siren": "123456789", "vat_number": "FR12123456789", "ninea": "001234567"}
    assert il.customer_legal_lines(customer, "FR") == [
        "SIREN : 123456789",
        "TVA intracommunautaire : FR12123456789",
    ]
    assert il.customer_legal_lines(customer, "SN") == ["NINEA : 001234567"]


def test_tax_breakdown_by_rate():
    items = [
        {"tax_rate": 20, "line_total_ht": 100, "tax_amount": 20},
        {"tax_rate": 20, "line_total_ht": 50, "tax_amount": 10},
        {"tax_rate": 5.5, "line_total_ht": 200, "tax_amount": 11},
    ]
    rows = il.tax_breakdown(items)
    assert rows[0] == {"tax_rate": 5.5, "base_ht": 200, "tax_amount": 11}
    assert rows[1] == {"tax_rate": 20, "base_ht": 150, "tax_amount": 30}
