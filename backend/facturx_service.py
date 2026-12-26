"""Génération de factures hybrides Factur-X (PDF/A-3 + XML CII profil EN 16931).

Principes :
- Aucune donnée fictive n'est inventée : les identifiants absents (SIREN, TVA, adresse client)
  sont signalés par assess_facturx_readiness() et omis du XML plutôt que simulés.
- Pour un avoir (document_type == "credit_note"), TypeCode = 381 et tous les montants/quantités
  sont exprimés en valeur positive conformément à la norme EN 16931 / UN/CEFACT CII.
- Le PDF visuel utilise les polices TrueType embarquées (Vera) pour garantir le rendu du symbole €
  et de tous les accents français ainsi que l'incorporation complète des polices.
"""

from __future__ import annotations

import io
import os
import re
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Mapping, Optional, Tuple

import facturx
import reportlab
from lxml import etree
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

NS_RSM = "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
NS_RAM = "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
NS_UDT = "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"
NS_QDT = "urn:un:unece:uncefact:data:standard:QualifiedDataType:100"

NSMAP = {
    "rsm": NS_RSM,
    "ram": NS_RAM,
    "udt": NS_UDT,
    "qdt": NS_QDT,
}

EN16931_GUIDELINE_ID = "urn:cen.eu:en16931:2017"

FRENCH_FISCAL_COUNTRIES = frozenset({"FR", "GP", "MQ", "GF", "RE", "YT", "PM", "BL", "MF"})
EU_COUNTRIES = frozenset({
    "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "GR", "HR",
    "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK",
})
FACTURX_ELIGIBLE_COUNTRIES = FRENCH_FISCAL_COUNTRIES | EU_COUNTRIES


def is_facturx_applicable(country_code: Optional[str]) -> bool:
    code = str(country_code or "").strip().upper()
    return code in FACTURX_ELIGIBLE_COUNTRIES

CURRENCY_ALIASES = {
    "FCFA": "XOF",
    "CFA": "XOF",
    "F CFA": "XOF",
    "F": "XOF",
    "€": "EUR",
    "EURO": "EUR",
    "$": "USD",
}

_FONTS_REGISTERED = False


def _ensure_pdf_fonts() -> Tuple[str, str, str]:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return ("StockmanVera", "StockmanVeraBold", "StockmanVeraItalic")
    fonts_dir = os.path.join(os.path.dirname(reportlab.__file__), "fonts")
    vera = os.path.join(fonts_dir, "Vera.ttf")
    vera_bd = os.path.join(fonts_dir, "VeraBd.ttf")
    vera_it = os.path.join(fonts_dir, "VeraIt.ttf")
    if os.path.exists(vera) and os.path.exists(vera_bd):
        pdfmetrics.registerFont(TTFont("StockmanVera", vera))
        pdfmetrics.registerFont(TTFont("StockmanVeraBold", vera_bd))
        if os.path.exists(vera_it):
            pdfmetrics.registerFont(TTFont("StockmanVeraItalic", vera_it))
        else:
            pdfmetrics.registerFont(TTFont("StockmanVeraItalic", vera))
        _FONTS_REGISTERED = True
        return ("StockmanVera", "StockmanVeraBold", "StockmanVeraItalic")
    return ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique")


def _d(value: Any, places: str = "0.01") -> Decimal:
    try:
        return Decimal(str(value or 0)).quantize(Decimal(places), rounding=ROUND_HALF_UP)
    except Exception:
        return Decimal("0").quantize(Decimal(places))


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


def _clean_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _parse_dt(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    raw = str(value or "").strip()
    if raw:
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return datetime.now(timezone.utc)


def _normalize_currency(currency: Any, country_code: str = "") -> str:
    raw = str(currency or "").strip().upper()
    if raw in CURRENCY_ALIASES:
        return CURRENCY_ALIASES[raw]
    if re.fullmatch(r"[A-Z]{3}", raw):
        return raw
    if country_code in {"FR", "BE", "DE", "ES", "IT", "PT", "NL", "LU", "AT", "IE", "FI", "GR", "GP", "MQ", "GF", "RE", "YT"}:
        return "EUR"
    return "XOF"


def _normalize_country_code(value: Any, fallback: str = "") -> str:
    code = str(value or "").strip().upper()
    if re.fullmatch(r"[A-Z]{2}", code):
        return code
    fb = str(fallback or "").strip().upper()
    return fb if re.fullmatch(r"[A-Z]{2}", fb) else ""


def _extract_siren_from_lines(lines: List[str]) -> str:
    for line in lines:
        m = re.search(r"SIREN\s*[:\-]?\s*([0-9\s]{9,14})", str(line), flags=re.IGNORECASE)
        if m:
            digs = _digits(m.group(1))
            if len(digs) == 9:
                return digs
        m2 = re.search(r"SIRET\s*[:\-]?\s*([0-9\s]{14,20})", str(line), flags=re.IGNORECASE)
        if m2:
            digs = _digits(m2.group(1))
            if len(digs) == 14:
                return digs[:9]
    return ""


def _extract_vat_from_lines(lines: List[str]) -> str:
    for line in lines:
        m = re.search(r"TVA(?:\s+intracommunautaire)?\s*[:\-]?\s*([A-Z]{2}[0-9A-Z\s.\-]{8,16})", str(line), flags=re.IGNORECASE)
        if m:
            vat = re.sub(r"[\s.\-]", "", m.group(1)).upper()
            if re.fullmatch(r"[A-Z]{2}[0-9A-Z]{6,14}", vat):
                return vat
    return ""


def _resolve_seller_info(invoice: Mapping[str, Any], profile: Mapping[str, Any]) -> Dict[str, str]:
    legal_lines = [str(x) for x in (invoice.get("business_legal_lines") or []) if x]
    country = _normalize_country_code(invoice.get("country_code") or profile.get("invoice_country_code") or "", fallback="")
    siren = _digits(profile.get("invoice_siren"))
    if len(siren) != 9:
        siret = _digits(profile.get("invoice_siret"))
        siren = siret[:9] if len(siret) == 14 else _extract_siren_from_lines(legal_lines)
    vat = re.sub(r"[\s.\-]", "", str(profile.get("invoice_vat_number") or "")).upper()
    if not vat:
        vat = _extract_vat_from_lines(legal_lines)
    return {
        "name": _clean_text(invoice.get("business_name") or profile.get("invoice_business_name") or profile.get("name") or "Établissement"),
        "address": _clean_text(invoice.get("business_address") or profile.get("invoice_business_address") or profile.get("address") or ""),
        "country": country,
        "siren": siren if len(siren) == 9 else "",
        "vat": vat,
        "ninea": _clean_text(profile.get("invoice_ninea") or ""),
    }


def _resolve_buyer_info(
    invoice: Mapping[str, Any],
    customer: Optional[Mapping[str, Any]] = None,
    seller_country: str = "FR",
) -> Dict[str, str]:
    cust = customer or {}
    legal_lines = [str(x) for x in (invoice.get("customer_legal_lines") or []) if x]
    siren = _digits(cust.get("siren"))
    if len(siren) != 9:
        siren = _extract_siren_from_lines(legal_lines)
    vat = re.sub(r"[\s.\-]", "", str(cust.get("vat_number") or "")).upper()
    if not vat:
        vat = _extract_vat_from_lines(legal_lines)
    address = _clean_text(
        invoice.get("customer_billing_address")
        or invoice.get("customer_address")
        or cust.get("billing_address")
        or cust.get("address")
        or ""
    )
    country = _normalize_country_code(cust.get("country_code") or seller_country)
    return {
        "name": _clean_text(invoice.get("customer_name") or cust.get("name") or "Client comptoir"),
        "address": address,
        "country": country,
        "siren": siren if len(siren) == 9 else "",
        "vat": vat,
        "email": _clean_text(cust.get("email") or ""),
    }


def _is_vat_exempt(invoice: Mapping[str, Any], profile: Mapping[str, Any]) -> Tuple[bool, str]:
    if profile.get("invoice_vat_franchise") or str(profile.get("invoice_tax_regime") or "").lower() == "franchise_tva":
        return True, "TVA non applicable, art. 293 B du CGI"
    mentions = [str(m) for m in (invoice.get("legal_mentions") or [])]
    for mention in mentions:
        if "293 b" in mention.lower() or "exonér" in mention.lower() or "autoliquid" in mention.lower():
            return True, _clean_text(mention)
    exemption = _clean_text(profile.get("invoice_exemption_reference") or "")
    if exemption:
        return True, exemption
    return False, ""


def assess_facturx_readiness(
    invoice: Mapping[str, Any],
    profile: Mapping[str, Any],
    customer: Optional[Mapping[str, Any]] = None,
) -> Dict[str, Any]:
    """Analyse sans rien inventer si la facture possède toutes les mentions recommandées EN 16931."""
    seller = _resolve_seller_info(invoice, profile)
    buyer = _resolve_buyer_info(invoice, customer, seller["country"])
    is_credit = str(invoice.get("document_type") or "invoice") == "credit_note"

    missing_fields: List[str] = []
    warnings: List[str] = []

    if not invoice.get("business_name") and not profile.get("invoice_business_name"):
        missing_fields.append("nom_vendeur")
        warnings.append("Nom commercial du vendeur non configuré dans Réglages → Documents.")
    if not seller["address"]:
        missing_fields.append("adresse_vendeur")
        warnings.append("Adresse du vendeur absente : complétez-la pour un dépôt B2B conforme.")
    is_french = seller["country"] in FRENCH_FISCAL_COUNTRIES
    if is_french and not seller["siren"] and not seller["vat"]:
        missing_fields.append("siren_vendeur")
        warnings.append("SIREN/SIRET ou n° TVA vendeur absent : requis pour la facturation électronique B2B en France et DOM-TOM.")
    if not buyer["address"]:
        warnings.append("Adresse du client absente (recommandée pour les factures B2B).")
    if invoice.get("customer_is_professional") and is_french and not buyer["siren"] and not buyer["vat"]:
        missing_fields.append("siren_client")
        warnings.append("SIREN ou TVA intracommunautaire du client professionnel manquant.")
    if not (invoice.get("items") or []):
        missing_fields.append("lignes")
        warnings.append("Aucune ligne de facturation détectée.")

    return {
        "applicable": is_facturx_applicable(seller["country"]),
        "country_code": seller["country"],
        "ready": len(missing_fields) == 0,
        "profile": "en16931",
        "document_type": "credit_note" if is_credit else "invoice",
        "currency": _normalize_currency(invoice.get("currency"), seller["country"]),
        "missing_fields": missing_fields,
        "warnings": warnings,
    }


def _el(parent: etree._Element, ns: str, tag: str, text: Optional[str] = None, attrib: Optional[Mapping[str, str]] = None) -> etree._Element:
    node = etree.SubElement(parent, f"{{{ns}}}{tag}", attrib=dict(attrib or {}))
    if text is not None:
        node.text = str(text)
    return node


def _split_address_lines(address: str) -> Tuple[str, str, str]:
    """Tente de séparer rue / code postal / ville uniquement si présents, sans rien inventer."""
    cleaned = _clean_text(address)
    if not cleaned:
        return ("", "", "")
    m = re.search(r"(.*?)[,\s]+(\d{4,5})\s+([A-Za-zÀ-ÿ'\- ]{2,})$", cleaned)
    if m:
        return (_clean_text(m.group(1)), m.group(2).strip(), _clean_text(m.group(3)))
    return (cleaned, "", "")


def build_facturx_xml(
    invoice: Mapping[str, Any],
    profile: Mapping[str, Any],
    customer: Optional[Mapping[str, Any]] = None,
) -> bytes:
    """Construit et valide XSD un XML UN/CEFACT CII Factur-X profil EN 16931."""
    seller = dict(_resolve_seller_info(invoice, profile))
    if not seller["country"]:
        seller["country"] = "FR" if _normalize_currency(invoice.get("currency"), "") == "EUR" else "SN"
    buyer = _resolve_buyer_info(invoice, customer, seller["country"])
    currency = _normalize_currency(invoice.get("currency"), seller["country"])
    is_credit = str(invoice.get("document_type") or "invoice") == "credit_note"
    type_code = "381" if is_credit else "380"
    exempt_flag, exempt_reason = _is_vat_exempt(invoice, profile)

    issued_dt = _parse_dt(invoice.get("issued_at"))
    due_dt = _parse_dt(invoice["payment_due_date"]) if invoice.get("payment_due_date") else None
    sale_dt = _parse_dt(invoice["sale_created_at"]) if invoice.get("sale_created_at") else None

    root = etree.Element(f"{{{NS_RSM}}}CrossIndustryInvoice", nsmap=NSMAP)

    # 1. ExchangedDocumentContext
    ctx = _el(root, NS_RSM, "ExchangedDocumentContext")
    guide = _el(ctx, NS_RAM, "GuidelineSpecifiedDocumentContextParameter")
    _el(guide, NS_RAM, "ID", EN16931_GUIDELINE_ID)

    # 2. ExchangedDocument
    ex_doc = _el(root, NS_RSM, "ExchangedDocument")
    _el(ex_doc, NS_RAM, "ID", _clean_text(invoice.get("invoice_number") or "FAC-0001"))
    _el(ex_doc, NS_RAM, "TypeCode", type_code)
    issue_dt_node = _el(ex_doc, NS_RAM, "IssueDateTime")
    _el(issue_dt_node, NS_UDT, "DateTimeString", issued_dt.strftime("%Y%m%d"), {"format": "102"})

    note_texts: List[str] = []
    if is_credit and invoice.get("credit_reason"):
        note_texts.append(f"Motif de l'avoir : {_clean_text(invoice['credit_reason'])}")
    if invoice.get("notes"):
        note_texts.append(_clean_text(invoice["notes"]))
    for mention in (invoice.get("legal_mentions") or []):
        m_txt = _clean_text(mention)
        if m_txt:
            note_texts.append(m_txt)
    if invoice.get("footer"):
        note_texts.append(_clean_text(invoice["footer"]))
    for nt in note_texts[:6]:
        note = _el(ex_doc, NS_RAM, "IncludedNote")
        _el(note, NS_RAM, "Content", nt)

    # 3. SupplyChainTradeTransaction
    tx = _el(root, NS_RSM, "SupplyChainTradeTransaction")

    # Normalisation des lignes (EN 16931 exige des valeurs positives même pour un avoir TypeCode=381)
    raw_items = list(invoice.get("items") or [])
    normalized_lines: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_items, start=1):
        desc = _clean_text(item.get("description") or item.get("product_name") or f"Article {idx}")
        qty = abs(_d(item.get("quantity") or 1, "0.0001"))
        if qty == Decimal("0.0000"):
            qty = Decimal("1.0000")
        raw_line_ht = item.get("line_total_ht")
        if raw_line_ht is None:
            raw_line_ht = float(item.get("line_total") or 0) - float(item.get("tax_amount") or 0)
        line_ht = abs(_d(raw_line_ht, "0.01"))
        tax_rate = abs(_d(item.get("tax_rate") or 0, "0.01"))
        tax_amt = abs(_d(item.get("tax_amount") or 0, "0.01"))
        unit_ht = abs(_d(item.get("unit_price_ht") if item.get("unit_price_ht") is not None else (line_ht / qty), "0.01"))
        if line_ht == Decimal("0.00") and unit_ht > Decimal("0.00"):
            line_ht = (unit_ht * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        # En EN 16931, LineTotalAmount doit correspondre à NetPrice * Quantity (à l'arrondi près)
        # Si une remise a déjà été répartie dans line_total_ht, on exprime le prix net unitaire.
        net_unit_price = (line_ht / qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if tax_rate > Decimal("0.00"):
            cat_code = "S"
        elif exempt_flag:
            cat_code = "E"
        else:
            cat_code = "Z"
        normalized_lines.append({
            "line_id": str(idx),
            "name": desc,
            "qty": qty,
            "net_unit_price": net_unit_price,
            "line_ht": line_ht,
            "tax_rate": tax_rate,
            "tax_amt": tax_amt,
            "cat_code": cat_code,
        })

    # Livraison éventuelle sur commande e-commerce
    delivery_fee = abs(_d(invoice.get("delivery_fee") or 0, "0.01"))
    if delivery_fee > Decimal("0.00"):
        normalized_lines.append({
            "line_id": str(len(normalized_lines) + 1),
            "name": "Frais de livraison",
            "qty": Decimal("1.0000"),
            "net_unit_price": delivery_fee,
            "line_ht": delivery_fee,
            "tax_rate": Decimal("0.00"),
            "tax_amt": Decimal("0.00"),
            "cat_code": "E" if exempt_flag else "Z",
        })

    for line in normalized_lines:
        li = _el(tx, NS_RAM, "IncludedSupplyChainTradeLineItem")
        assoc = _el(li, NS_RAM, "AssociatedDocumentLineDocument")
        _el(assoc, NS_RAM, "LineID", line["line_id"])

        prod = _el(li, NS_RAM, "SpecifiedTradeProduct")
        _el(prod, NS_RAM, "Name", line["name"])

        la = _el(li, NS_RAM, "SpecifiedLineTradeAgreement")
        net_p = _el(la, NS_RAM, "NetPriceProductTradePrice")
        _el(net_p, NS_RAM, "ChargeAmount", f"{line['net_unit_price']:.2f}")

        ld = _el(li, NS_RAM, "SpecifiedLineTradeDelivery")
        _el(ld, NS_RAM, "BilledQuantity", f"{line['qty']:.4f}".rstrip("0").rstrip(".") or "1", {"unitCode": "C62"})

        ls = _el(li, NS_RAM, "SpecifiedLineTradeSettlement")
        ltax = _el(ls, NS_RAM, "ApplicableTradeTax")
        _el(ltax, NS_RAM, "TypeCode", "VAT")
        _el(ltax, NS_RAM, "CategoryCode", line["cat_code"])
        _el(ltax, NS_RAM, "RateApplicablePercent", f"{line['tax_rate']:.2f}")
        l_sum = _el(ls, NS_RAM, "SpecifiedTradeSettlementLineMonetarySummation")
        _el(l_sum, NS_RAM, "LineTotalAmount", f"{line['line_ht']:.2f}")

    # 3B. ApplicableHeaderTradeAgreement
    agreement = _el(tx, NS_RAM, "ApplicableHeaderTradeAgreement")
    if invoice.get("purchase_order_number"):
        bor = _el(agreement, NS_RAM, "BuyerOrderReferencedDocument")
        _el(bor, NS_RAM, "IssuerAssignedID", _clean_text(invoice["purchase_order_number"]))

    seller_node = _el(agreement, NS_RAM, "SellerTradeParty")
    _el(seller_node, NS_RAM, "Name", seller["name"])
    if seller["siren"]:
        s_org = _el(seller_node, NS_RAM, "SpecifiedLegalOrganization")
        _el(s_org, NS_RAM, "ID", seller["siren"], {"schemeID": "0002"})
    s_addr = _el(seller_node, NS_RAM, "PostalTradeAddress")
    s_line1, s_zip, s_city = _split_address_lines(seller["address"])
    if s_zip:
        _el(s_addr, NS_RAM, "PostcodeCode", s_zip)
    if s_line1:
        _el(s_addr, NS_RAM, "LineOne", s_line1)
    if s_city:
        _el(s_addr, NS_RAM, "CityName", s_city)
    _el(s_addr, NS_RAM, "CountryID", seller["country"])
    if seller["vat"]:
        s_tax = _el(seller_node, NS_RAM, "SpecifiedTaxRegistration")
        _el(s_tax, NS_RAM, "ID", seller["vat"], {"schemeID": "VA"})

    buyer_node = _el(agreement, NS_RAM, "BuyerTradeParty")
    _el(buyer_node, NS_RAM, "Name", buyer["name"])
    if buyer["siren"]:
        b_org = _el(buyer_node, NS_RAM, "SpecifiedLegalOrganization")
        _el(b_org, NS_RAM, "ID", buyer["siren"], {"schemeID": "0002"})
    b_addr = _el(buyer_node, NS_RAM, "PostalTradeAddress")
    b_line1, b_zip, b_city = _split_address_lines(buyer["address"])
    if b_zip:
        _el(b_addr, NS_RAM, "PostcodeCode", b_zip)
    if b_line1:
        _el(b_addr, NS_RAM, "LineOne", b_line1)
    if b_city:
        _el(b_addr, NS_RAM, "CityName", b_city)
    _el(b_addr, NS_RAM, "CountryID", buyer["country"])
    if buyer["vat"]:
        b_tax = _el(buyer_node, NS_RAM, "SpecifiedTaxRegistration")
        _el(b_tax, NS_RAM, "ID", buyer["vat"], {"schemeID": "VA"})

    # 3C. ApplicableHeaderTradeDelivery
    delivery = _el(tx, NS_RAM, "ApplicableHeaderTradeDelivery")
    if invoice.get("customer_delivery_address") and invoice.get("customer_delivery_address") != invoice.get("customer_billing_address"):
        ship_to = _el(delivery, NS_RAM, "ShipToTradeParty")
        st_addr = _el(ship_to, NS_RAM, "PostalTradeAddress")
        d_line1, d_zip, d_city = _split_address_lines(str(invoice["customer_delivery_address"]))
        if d_zip:
            _el(st_addr, NS_RAM, "PostcodeCode", d_zip)
        if d_line1:
            _el(st_addr, NS_RAM, "LineOne", d_line1)
        if d_city:
            _el(st_addr, NS_RAM, "CityName", d_city)
        _el(st_addr, NS_RAM, "CountryID", buyer["country"])
    if sale_dt:
        evt = _el(delivery, NS_RAM, "ActualDeliverySupplyChainEvent")
        occ = _el(evt, NS_RAM, "OccurrenceDateTime")
        _el(occ, NS_UDT, "DateTimeString", sale_dt.strftime("%Y%m%d"), {"format": "102"})

    # 3D. ApplicableHeaderTradeSettlement
    settlement = _el(tx, NS_RAM, "ApplicableHeaderTradeSettlement")
    _el(settlement, NS_RAM, "InvoiceCurrencyCode", currency)

    # Agrégation TVA par (cat_code, taux)
    line_total_sum = sum((l["line_ht"] for l in normalized_lines), Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    tax_buckets: Dict[Tuple[str, Decimal], Dict[str, Decimal]] = {}
    for l in normalized_lines:
        key = (l["cat_code"], l["tax_rate"])
        bucket = tax_buckets.setdefault(key, {"base": Decimal("0.00"), "tax": Decimal("0.00")})
        bucket["base"] += l["line_ht"]
        bucket["tax"] += l["tax_amt"]

    # Recalcul cohérent si la somme tax_amt s'écarte de base * taux / 100
    total_tax_sum = Decimal("0.00")
    for (cat_code, rate), bucket in sorted(tax_buckets.items(), key=lambda x: (x[0][0], x[0][1])):
        base_amt = bucket["base"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        tax_amt = (base_amt * rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if rate > Decimal("0.00") else Decimal("0.00")
        bucket["base"] = base_amt
        bucket["tax"] = tax_amt
        total_tax_sum += tax_amt

        htax = _el(settlement, NS_RAM, "ApplicableTradeTax")
        _el(htax, NS_RAM, "CalculatedAmount", f"{tax_amt:.2f}")
        _el(htax, NS_RAM, "TypeCode", "VAT")
        if cat_code == "E" and exempt_reason:
            _el(htax, NS_RAM, "ExemptionReason", exempt_reason)
        _el(htax, NS_RAM, "BasisAmount", f"{base_amt:.2f}")
        _el(htax, NS_RAM, "CategoryCode", cat_code)
        _el(htax, NS_RAM, "RateApplicablePercent", f"{rate:.2f}")

    # Conditions de paiement & échéance
    terms_text = _clean_text(invoice.get("payment_terms") or "")
    if terms_text or due_dt:
        pt = _el(settlement, NS_RAM, "SpecifiedTradePaymentTerms")
        if terms_text:
            _el(pt, NS_RAM, "Description", terms_text)
        if due_dt:
            dd = _el(pt, NS_RAM, "DueDateDateTime")
            _el(dd, NS_UDT, "DateTimeString", due_dt.strftime("%Y%m%d"), {"format": "102"})

    grand_total = (line_total_sum + total_tax_sum).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    amount_paid = abs(_d(invoice.get("amount_paid") or 0, "0.01"))
    if str(invoice.get("status") or "").lower() == "paid" and amount_paid == Decimal("0.00"):
        amount_paid = grand_total
    amount_paid = min(amount_paid, grand_total)
    due_payable = max(Decimal("0.00"), (grand_total - amount_paid).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

    summation = _el(settlement, NS_RAM, "SpecifiedTradeSettlementHeaderMonetarySummation")
    _el(summation, NS_RAM, "LineTotalAmount", f"{line_total_sum:.2f}")
    _el(summation, NS_RAM, "TaxBasisTotalAmount", f"{line_total_sum:.2f}")
    _el(summation, NS_RAM, "TaxTotalAmount", f"{total_tax_sum:.2f}", {"currencyID": currency})
    _el(summation, NS_RAM, "GrandTotalAmount", f"{grand_total:.2f}")
    if amount_paid > Decimal("0.00"):
        _el(summation, NS_RAM, "TotalPrepaidAmount", f"{amount_paid:.2f}")
    _el(summation, NS_RAM, "DuePayableAmount", f"{due_payable:.2f}")

    # Référence à la facture d'origine (après SpecifiedTradeSettlementHeaderMonetarySummation selon XSD CII D16B)
    if is_credit and invoice.get("original_invoice_number"):
        ird = _el(settlement, NS_RAM, "InvoiceReferencedDocument")
        _el(ird, NS_RAM, "IssuerAssignedID", _clean_text(invoice["original_invoice_number"]))
        if invoice.get("original_invoice_issued_at"):
            orig_dt = _parse_dt(invoice["original_invoice_issued_at"])
            f_dt = _el(ird, NS_RAM, "FormattedIssueDateTime")
            _el(f_dt, NS_QDT, "DateTimeString", orig_dt.strftime("%Y%m%d"), {"format": "102"})

    xml_bytes = etree.tostring(root, xml_declaration=True, encoding="UTF-8", pretty_print=True)
    facturx.xml_check_xsd(xml_bytes, flavor="factur-x", level="en16931")
    return xml_bytes


def _fmt_money_pdf(value: Any, currency: str) -> str:
    amount = _d(value, "0.01")
    formatted = f"{amount:,.2f}".replace(",", " ").replace(".", ",")
    if currency == "EUR":
        return f"{formatted} €"
    if currency == "XOF":
        return f"{formatted} F CFA"
    return f"{formatted} {currency}"


def build_visual_invoice_pdf(
    invoice: Mapping[str, Any],
    profile: Mapping[str, Any],
    customer: Optional[Mapping[str, Any]] = None,
) -> bytes:
    """Génère le rendu PDF A4 professionnel avec polices TrueType embarquées."""
    font_reg, font_bold, font_it = _ensure_pdf_fonts()
    seller = _resolve_seller_info(invoice, profile)
    buyer = _resolve_buyer_info(invoice, customer, seller["country"])
    currency = _normalize_currency(invoice.get("currency"), seller["country"])
    is_credit = str(invoice.get("document_type") or "invoice") == "credit_note"
    label = _clean_text(invoice.get("invoice_label") or ("Avoir" if is_credit else "Facture")).upper()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"{label} {invoice.get('invoice_number', '')}".strip(),
        author=seller["name"],
    )

    styles = getSampleStyleSheet()
    s_small = ParagraphStyle("sv_small", parent=styles["Normal"], fontName=font_reg, fontSize=8.5, leading=11.5, textColor=colors.HexColor("#475569"))
    s_small_right = ParagraphStyle("sv_small_r", parent=s_small, alignment=2)
    s_bold = ParagraphStyle("sv_bold", parent=styles["Normal"], fontName=font_bold, fontSize=10, leading=13, textColor=colors.HexColor("#0F172A"))
    s_title = ParagraphStyle("sv_title", parent=styles["Normal"], fontName=font_bold, fontSize=20, leading=24, textColor=colors.HexColor("#0F172A"))
    s_badge = ParagraphStyle("sv_badge", parent=styles["Normal"], fontName=font_bold, fontSize=9, leading=12, alignment=2, textColor=colors.HexColor("#047857"))
    s_ref = ParagraphStyle("sv_ref", parent=styles["Normal"], fontName=font_bold, fontSize=13, leading=16, alignment=2, textColor=colors.HexColor("#0F172A"))
    s_tbl_h = ParagraphStyle("sv_th", parent=styles["Normal"], fontName=font_bold, fontSize=8.5, leading=11, textColor=colors.white)
    s_tbl_hr = ParagraphStyle("sv_thr", parent=s_tbl_h, alignment=2)
    s_tbl_c = ParagraphStyle("sv_tc", parent=styles["Normal"], fontName=font_reg, fontSize=8.8, leading=12, textColor=colors.HexColor("#0F172A"))
    s_tbl_cr = ParagraphStyle("sv_tcr", parent=s_tbl_c, alignment=2)
    s_italic = ParagraphStyle("sv_it", parent=styles["Normal"], fontName=font_it, fontSize=7.5, leading=10, textColor=colors.HexColor("#64748B"))

    story: List[Any] = []

    # En-tête vendeur / référence
    seller_lines = [f"<b>{seller['name']}</b>"]
    if seller["address"]:
        seller_lines.append(seller["address"])
    for ll in (invoice.get("business_legal_lines") or []):
        seller_lines.append(_clean_text(ll))

    issued_str = _parse_dt(invoice.get("issued_at")).strftime("%d/%m/%Y")
    right_lines = [
        f"Date d'émission : {issued_str}",
    ]
    if invoice.get("sale_created_at"):
        right_lines.append(f"Date de vente : {_parse_dt(invoice['sale_created_at']).strftime('%d/%m/%Y')}")
    if invoice.get("payment_due_date"):
        right_lines.append(f"Échéance : {_parse_dt(invoice['payment_due_date']).strftime('%d/%m/%Y')}")
    if invoice.get("purchase_order_number"):
        right_lines.append(f"Bon de commande : {_clean_text(invoice['purchase_order_number'])}")
    if is_credit and invoice.get("original_invoice_number"):
        right_lines.append(f"Facture d'origine : {_clean_text(invoice['original_invoice_number'])}")

    header_tbl = Table(
        [
            [
                Paragraph(label, s_title),
                Paragraph(f"{'AVOIR' if is_credit else 'FACTUR-X EN 16931'}", s_badge),
            ],
            [
                Paragraph("<br/>".join(seller_lines), s_small),
                Paragraph(f"<b>N° {_clean_text(invoice.get('invoice_number') or '')}</b>", s_ref),
            ],
            [
                Paragraph("", s_small),
                Paragraph("<br/>".join(right_lines), s_small_right),
            ],
        ],
        colWidths=[108 * mm, 70 * mm],
    )
    header_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ("LINEBELOW", (0, 2), (-1, 2), 1, colors.HexColor("#E2E8F0")),
    ]))
    story.append(header_tbl)
    story.append(Spacer(1, 7 * mm))

    # Bloc client
    buyer_lines = [f"<b>{buyer['name']}</b>"]
    if buyer["address"]:
        buyer_lines.append(buyer["address"])
    if invoice.get("customer_delivery_address") and invoice.get("customer_delivery_address") != invoice.get("customer_billing_address"):
        buyer_lines.append(f"Livraison : {_clean_text(invoice['customer_delivery_address'])}")
    for cl in (invoice.get("customer_legal_lines") or []):
        buyer_lines.append(_clean_text(cl))
    buyer_box = Table(
        [[Paragraph("DESTINATAIRE", ParagraphStyle("lbl", parent=s_small, fontName=font_bold, fontSize=7.5, textColor=colors.HexColor("#64748B")))],
         [Paragraph("<br/>".join(buyer_lines), s_small)]],
        colWidths=[178 * mm],
    )
    buyer_box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#E2E8F0")),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (0, 0), 7),
        ("BOTTOMPADDING", (0, 1), (0, 1), 8),
    ]))
    story.append(buyer_box)
    story.append(Spacer(1, 7 * mm))

    # Tableau des lignes
    table_rows: List[List[Any]] = [[
        Paragraph("Description", s_tbl_h),
        Paragraph("Qté", s_tbl_hr),
        Paragraph("PU HT", s_tbl_hr),
        Paragraph("TVA", s_tbl_hr),
        Paragraph("Total HT", s_tbl_hr),
    ]]
    for item in (invoice.get("items") or []):
        desc = _clean_text(item.get("description") or item.get("product_name") or "-")
        if item.get("discount_amount"):
            desc += f" (remise {_fmt_money_pdf(abs(float(item['discount_amount'])), currency)})"
        qty = _d(item.get("quantity") or 0, "0.001")
        qty_txt = f"{qty}".rstrip("0").rstrip(".") or "0"
        pu_ht = item.get("unit_price_ht") if item.get("unit_price_ht") is not None else item.get("unit_price", 0)
        line_ht = item.get("line_total_ht") if item.get("line_total_ht") is not None else (float(item.get("line_total") or 0) - float(item.get("tax_amount") or 0))
        rate = _d(item.get("tax_rate") or 0, "0.01")
        rate_txt = f"{rate.normalize():f} %" if rate == rate.to_integral_value() else f"{rate:.2f} %"
        table_rows.append([
            Paragraph(desc, s_tbl_c),
            Paragraph(qty_txt, s_tbl_cr),
            Paragraph(_fmt_money_pdf(pu_ht, currency), s_tbl_cr),
            Paragraph(rate_txt, s_tbl_cr),
            Paragraph(_fmt_money_pdf(line_ht, currency), s_tbl_cr),
        ])

    if abs(_d(invoice.get("delivery_fee") or 0)) > Decimal("0.00"):
        table_rows.append([
            Paragraph("Frais de livraison", s_tbl_c),
            Paragraph("1", s_tbl_cr),
            Paragraph(_fmt_money_pdf(invoice.get("delivery_fee"), currency), s_tbl_cr),
            Paragraph("0 %", s_tbl_cr),
            Paragraph(_fmt_money_pdf(invoice.get("delivery_fee"), currency), s_tbl_cr),
        ])

    items_tbl = Table(table_rows, colWidths=[80 * mm, 16 * mm, 30 * mm, 20 * mm, 32 * mm], repeatRows=1)
    items_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ("LINEBELOW", (0, 1), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 7),
        ("TOPPADDING", (0, 1), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 6),
    ]))
    story.append(items_tbl)
    story.append(Spacer(1, 6 * mm))

    # Totaux
    total_rows: List[List[Any]] = [
        [Paragraph("Sous-total HT", s_small), Paragraph(_fmt_money_pdf(invoice.get("subtotal_ht") or 0, currency), s_tbl_cr)],
    ]
    tax_breakdown = invoice.get("tax_breakdown") or []
    if tax_breakdown:
        for tb in tax_breakdown:
            r_val = _d(tb.get("tax_rate") or 0, "0.01")
            r_txt = f"{r_val.normalize():f} %" if r_val == r_val.to_integral_value() else f"{r_val:.2f} %"
            total_rows.append([
                Paragraph(f"TVA {r_txt} (base {_fmt_money_pdf(tb.get('base_ht') or 0, currency)})", s_small),
                Paragraph(_fmt_money_pdf(tb.get("tax_amount") or 0, currency), s_tbl_cr),
            ])
    else:
        total_rows.append([
            Paragraph("TVA", s_small),
            Paragraph(_fmt_money_pdf(invoice.get("tax_total") or 0, currency), s_tbl_cr),
        ])
    if abs(_d(invoice.get("discount_amount") or 0)) > Decimal("0.00"):
        total_rows.append([
            Paragraph("Remise déjà déduite", s_small),
            Paragraph(_fmt_money_pdf(abs(float(invoice.get("discount_amount") or 0)), currency), s_tbl_cr),
        ])
    total_rows.append([
        Paragraph("TOTAL TTC", s_bold),
        Paragraph(f"<b>{_fmt_money_pdf(invoice.get('total_amount') or 0, currency)}</b>", ParagraphStyle("tot_v", parent=s_bold, alignment=2, textColor=colors.HexColor("#047857"))),
    ])
    if _d(invoice.get("amount_paid") or 0) > Decimal("0.00"):
        total_rows.append([
            Paragraph("Déjà réglé", s_small),
            Paragraph(_fmt_money_pdf(invoice.get("amount_paid"), currency), s_tbl_cr),
        ])

    totals_box = Table(total_rows, colWidths=[56 * mm, 36 * mm])
    totals_box.setStyle(TableStyle([
        ("LINEABOVE", (0, -1 if _d(invoice.get("amount_paid") or 0) == 0 else -2), (-1, -1 if _d(invoice.get("amount_paid") or 0) == 0 else -2), 1, colors.HexColor("#0F172A")),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]))
    totals_wrapper = Table([[Paragraph("", s_small), totals_box]], colWidths=[86 * mm, 92 * mm])
    totals_wrapper.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))
    story.append(totals_wrapper)
    story.append(Spacer(1, 10 * mm))

    # Mentions légales et pied de page
    footer_notes: List[str] = []
    if is_credit and invoice.get("credit_reason"):
        footer_notes.append(f"<b>Motif :</b> {_clean_text(invoice['credit_reason'])}")
    if invoice.get("payment_terms"):
        footer_notes.append(f"<b>Conditions de paiement :</b> {_clean_text(invoice['payment_terms'])}")
    if invoice.get("notes"):
        footer_notes.append(f"<b>Notes :</b> {_clean_text(invoice['notes'])}")
    for lm in (invoice.get("legal_mentions") or []):
        footer_notes.append(_clean_text(lm))
    if invoice.get("footer"):
        footer_notes.append(_clean_text(invoice["footer"]))
    if footer_notes:
        story.append(Paragraph("<br/>".join(footer_notes), s_small))
        story.append(Spacer(1, 5 * mm))

    story.append(Paragraph(
        "Document hybride Factur-X (profil EN 16931) — le fichier structuré factur-x.xml est intégré en pièce jointe PDF/A-3.",
        s_italic,
    ))

    doc.build(story)
    return buf.getvalue()


def generate_facturx_pdf(
    invoice: Mapping[str, Any],
    profile: Mapping[str, Any],
    customer: Optional[Mapping[str, Any]] = None,
) -> Tuple[bytes, bytes, Dict[str, Any]]:
    """Assemble le PDF/A-3 Factur-X complet + XML CII validé XSD + bilan de conformité."""
    readiness = assess_facturx_readiness(invoice, profile, customer)
    xml_bytes = build_facturx_xml(invoice, profile, customer)
    visual_pdf = build_visual_invoice_pdf(invoice, profile, customer)

    seller = _resolve_seller_info(invoice, profile)
    inv_num = _clean_text(invoice.get("invoice_number") or "facture")
    is_credit = str(invoice.get("document_type") or "invoice") == "credit_note"
    doc_label = "Avoir" if is_credit else "Facture"

    facturx_pdf = facturx.generate_from_binary(
        visual_pdf,
        xml_bytes,
        flavor="factur-x",
        level="en16931",
        check_xsd=True,
        afrelationship="data",
        pdf_metadata={
            "author": seller["name"],
            "keywords": f"{doc_label}, Factur-X, EN 16931, Stockman",
            "title": f"{doc_label} {inv_num}",
            "subject": f"{doc_label} électronique Factur-X {inv_num}",
        },
        lang="fr-FR",
    )
    return facturx_pdf, xml_bytes, readiness
