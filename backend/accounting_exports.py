"""Exports comptables normés : FEC (DGFiP France, art. A.47 A-1 du LPF) et SYSCOHADA Révisé (UEMOA / OHADA).

Principes de rigueur :
- Toutes les écritures sont générées en partie double avec contrôle strict Débit == Crédit
  pour chaque numéro d'écriture (EcritureNum) et pour l'ensemble du fichier.
- Les ventes en mode formation (is_training=True), les commandes rejetées et les règlements
  de dettes annulés (status="cancelled") sont exclus.
- Aucun identifiant ni montant fictif n'est inventé : si le SIREN ou le NINEA manque,
  un avertissement explicite est remonté dans l'aperçu.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

FEC_COLUMNS: Tuple[str, ...] = (
    "JournalCode",
    "JournalLib",
    "EcritureNum",
    "EcritureDate",
    "CompteNum",
    "CompteLib",
    "CompAuxNum",
    "CompAuxLib",
    "PieceRef",
    "PieceDate",
    "EcritureLib",
    "Debit",
    "Credit",
    "EcritureLet",
    "DateLet",
    "ValidDate",
    "Montantdevise",
    "Idevise",
)

JOURNAL_LABELS: Dict[str, str] = {
    "VT": "Journal des ventes",
    "CA": "Journal de caisse",
    "BQ": "Journal de banque et mobile money",
    "AC": "Journal des achats et charges",
}

FRENCH_FEC_COUNTRIES = frozenset({
    "FR", "GP", "MQ", "GF", "RE", "YT", "PM", "BL", "MF",
})

OHADA_COUNTRIES = frozenset({
    "SN", "CI", "ML", "BF", "BJ", "TG", "NE", "GW",
    "CM", "GA", "CG", "TD", "CF", "GQ", "GN", "KM", "CD",
})

DEFAULT_PCG_ACCOUNTS: Dict[str, str] = {
    "customer": "411000",
    "sales_goods": "707000",
    "sales_services": "706000",
    "vat_collected": "445710",
    "cash": "530000",
    "bank": "512000",
    "mobile_money": "512100",
    "expenses_default": "606000",
    "merchandise_purchase": "607000",
    "supplier": "401000",
}

DEFAULT_SYSCOHADA_ACCOUNTS: Dict[str, str] = {
    "customer": "411100",
    "sales_goods": "701000",
    "sales_services": "706000",
    "vat_collected": "443100",
    "cash": "571000",
    "bank": "521000",
    "mobile_money": "521200",
    "expenses_default": "605000",
    "merchandise_purchase": "601000",
    "supplier": "401100",
}

ACCOUNT_LABELS_PCG: Dict[str, str] = {
    "customer": "Clients",
    "sales_goods": "Ventes de marchandises",
    "sales_services": "Prestations de services",
    "vat_collected": "TVA collectée",
    "cash": "Caisse",
    "bank": "Banque",
    "mobile_money": "Banque — Paiements électroniques",
    "expenses_default": "Achats non stockés et fournitures",
    "merchandise_purchase": "Achats de marchandises",
    "supplier": "Fournisseurs",
}

ACCOUNT_LABELS_SYSCOHADA: Dict[str, str] = {
    "customer": "Clients",
    "sales_goods": "Ventes de marchandises",
    "sales_services": "Services vendus",
    "vat_collected": "État, TVA facturée",
    "cash": "Caisse",
    "bank": "Banques locales",
    "mobile_money": "Monnaie électronique (Mobile Money)",
    "expenses_default": "Autres achats",
    "merchandise_purchase": "Achats de marchandises",
    "supplier": "Fournisseurs d'exploitation",
}

EXPENSE_CATEGORY_MAP_PCG: Tuple[Tuple[Tuple[str, ...], str, str], ...] = (
    (("loyer", "rent", "bail", "locat"), "613200", "Locations immobilières"),
    (("salaire", "personnel", "salary", "paie", "employe", "employé"), "641000", "Rémunérations du personnel"),
    (("eau", "electric", "électric", "senelec", "sde", "energie", "énergie", "utilit"), "606100", "Fournitures non stockables (eau, énergie)"),
    (("transport", "livraison", "delivery", "carburant", "essence", "fuel"), "624000", "Transports et livraisons"),
    (("market", "pub", "ads", "publicit", "promo"), "623000", "Publicité et communication"),
    (("telecom", "télécom", "internet", "telephone", "téléphone", "orange", "free", "sonatel"), "626000", "Frais postaux et télécommunications"),
    (("assur", "insurance"), "616000", "Primes d'assurance"),
    (("entretien", "repar", "répar", "maintenance"), "615000", "Entretien et réparations"),
    (("taxe", "impot", "impôt", "patente", "fiscal"), "635000", "Autres impôts et taxes"),
    (("merchandise", "marchandise", "stock", "achat"), "607000", "Achats de marchandises"),
)

EXPENSE_CATEGORY_MAP_SYSCOHADA: Tuple[Tuple[Tuple[str, ...], str, str], ...] = (
    (("loyer", "rent", "bail", "locat"), "622200", "Locations de bâtiments"),
    (("salaire", "personnel", "salary", "paie", "employe", "employé"), "661000", "Rémunérations directes du personnel"),
    (("eau", "electric", "électric", "senelec", "sde", "energie", "énergie", "utilit"), "605100", "Fournitures non stockables — Eau et électricité"),
    (("transport", "livraison", "delivery", "carburant", "essence", "fuel"), "618000", "Autres frais de transport"),
    (("market", "pub", "ads", "publicit", "promo"), "627000", "Publicité, publications, relations publiques"),
    (("telecom", "télécom", "internet", "telephone", "téléphone", "orange", "free", "sonatel"), "628000", "Frais de télécommunications"),
    (("assur", "insurance"), "625000", "Primes d'assurance"),
    (("entretien", "repar", "répar", "maintenance"), "624000", "Entretien, réparations et maintenance"),
    (("taxe", "impot", "impôt", "patente", "fiscal"), "641000", "Impôts et taxes directs"),
    (("merchandise", "marchandise", "stock", "achat"), "601000", "Achats de marchandises"),
)


def _d(value: Any) -> Decimal:
    try:
        return Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except Exception:
        return Decimal("0.00")


def _clean_text(value: Any, max_len: int = 120) -> str:
    text = re.sub(r"[\t\r\n]+", " ", str(value or "")).strip()
    text = re.sub(r"\s{2,}", " ", text)
    return text[:max_len]


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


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


def _fmt_date_fec(dt: datetime) -> str:
    return dt.strftime("%Y%m%d")


def _fmt_date_fr(dt: datetime) -> str:
    return dt.strftime("%d/%m/%Y")


def _fmt_amount_fr(amount: Decimal) -> str:
    return f"{amount.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP):.2f}".replace(".", ",")


def recommended_standard_for_country(country_code: Optional[str]) -> str:
    code = str(country_code or "").strip().upper()
    if code in FRENCH_FEC_COUNTRIES:
        return "fec"
    if code in OHADA_COUNTRIES:
        return "syscohada"
    return "standard"


def standard_display_label(standard: str) -> str:
    if standard == "fec":
        return "FEC — France (DGFiP)"
    if standard == "syscohada":
        return "SYSCOHADA Révisé (OHADA)"
    return "Journal comptable standard"


def normalize_standard(standard: Optional[str], country_code: Optional[str] = None) -> str:
    raw = str(standard or "").strip().lower()
    if raw in {"fec", "pcg"}:
        return "fec"
    if raw in {"syscohada", "ohada"}:
        return "syscohada"
    if raw in {"standard", "generic", "international"}:
        return "standard"
    return recommended_standard_for_country(country_code)


def _clean_account_code(value: Any, fallback: str) -> str:
    code = re.sub(r"[^A-Za-z0-9]", "", str(value or "").strip()).upper()
    if 3 <= len(code) <= 12:
        return code
    return fallback


def normalize_accounting_export_config(raw: Optional[Mapping[str, Any]]) -> Dict[str, Any]:
    """Valide et normalise les surcharges de plan comptable (PCG & SYSCOHADA)."""
    pcg = dict(DEFAULT_PCG_ACCOUNTS)
    syscohada = dict(DEFAULT_SYSCOHADA_ACCOUNTS)
    if isinstance(raw, Mapping):
        raw_pcg = raw.get("pcg")
        if isinstance(raw_pcg, Mapping):
            for key, default_val in DEFAULT_PCG_ACCOUNTS.items():
                if key in raw_pcg:
                    pcg[key] = _clean_account_code(raw_pcg.get(key), default_val)
        raw_sys = raw.get("syscohada")
        if isinstance(raw_sys, Mapping):
            for key, default_val in DEFAULT_SYSCOHADA_ACCOUNTS.items():
                if key in raw_sys:
                    syscohada[key] = _clean_account_code(raw_sys.get(key), default_val)
    return {
        "pcg": pcg,
        "syscohada": syscohada,
    }


def resolve_accounts(standard: str, config: Optional[Mapping[str, Any]] = None) -> Dict[str, str]:
    normalized = normalize_accounting_export_config(config)
    return normalized["syscohada"] if standard == "syscohada" else normalized["pcg"]


def _account_label(key: str, standard: str) -> str:
    labels = ACCOUNT_LABELS_SYSCOHADA if standard == "syscohada" else ACCOUNT_LABELS_PCG
    return labels.get(key, key)


def _expense_account(category: Any, standard: str, accounts: Mapping[str, str]) -> Tuple[str, str]:
    cat_lower = str(category or "").strip().lower()
    if cat_lower == "merchandise":
        return accounts["merchandise_purchase"], _account_label("merchandise_purchase", standard)
    mapping = EXPENSE_CATEGORY_MAP_SYSCOHADA if standard == "syscohada" else EXPENSE_CATEGORY_MAP_PCG
    for keywords, code, label in mapping:
        if any(kw in cat_lower for kw in keywords):
            return code, label
    return accounts["expenses_default"], _account_label("expenses_default", standard)


def _treasury_for_payment(method: Any, standard: str, accounts: Mapping[str, str]) -> Tuple[str, str, str]:
    m = str(method or "cash").strip().lower()
    if m in {"cash", "especes", "espèces"}:
        return "CA", accounts["cash"], _account_label("cash", standard)
    if m in {"mobile_money", "wave", "orange_money", "free_money", "momo", "om"}:
        return "BQ", accounts["mobile_money"], _account_label("mobile_money", standard)
    return "BQ", accounts["bank"], _account_label("bank", standard)


def _extract_sale_vat_buckets(sale: Mapping[str, Any]) -> Tuple[Decimal, List[Tuple[Decimal, Decimal]]]:
    """Retourne (total_ht, [(taux, montant_tva), ...]) pour une vente."""
    total_ttc = _d(sale.get("total_amount"))
    by_rate: Dict[Decimal, Decimal] = {}
    items = sale.get("items") or []
    for item in items:
        if not isinstance(item, Mapping) or item.get("voided") is True:
            continue
        tax_amt = _d(item.get("tax_amount"))
        if tax_amt > Decimal("0.00"):
            rate = _d(item.get("tax_rate"))
            by_rate[rate] = by_rate.get(rate, Decimal("0.00")) + tax_amt

    if not by_rate:
        header_tax = _d(sale.get("tax_total"))
        if header_tax > Decimal("0.00"):
            rate = _d(sale.get("tax_rate"))
            by_rate[rate] = header_tax

    total_tax = sum(by_rate.values(), Decimal("0.00"))
    if total_tax > total_ttc:
        total_tax = total_ttc
        if len(by_rate) == 1:
            sole_rate = next(iter(by_rate))
            by_rate[sole_rate] = total_tax
        else:
            by_rate = {}
            total_tax = Decimal("0.00")

    ht = (total_ttc - total_tax).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    buckets = sorted(((rate, amt.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)) for rate, amt in by_rate.items() if amt > Decimal("0.00")), key=lambda x: x[0])
    return ht, buckets


def _sale_payments(sale: Mapping[str, Any]) -> List[Tuple[str, Decimal]]:
    total_ttc = _d(sale.get("total_amount"))
    raw_payments = sale.get("payments")
    result: List[Tuple[str, Decimal]] = []
    if isinstance(raw_payments, list) and raw_payments:
        for p in raw_payments:
            if not isinstance(p, Mapping):
                continue
            method = str(p.get("method") or sale.get("payment_method") or "cash").strip().lower()
            amount = _d(p.get("amount"))
            if method != "credit" and amount > Decimal("0.00"):
                result.append((method, amount))
    else:
        method = str(sale.get("payment_method") or "cash").strip().lower()
        credit_part = _d(sale.get("credit_debt_applied"))
        paid_amount = max(Decimal("0.00"), total_ttc - credit_part)
        if method != "credit" and paid_amount > Decimal("0.00"):
            result.append((method, paid_amount))
    # Éviter de dépasser le total TTC en cas de saisie de monnaie rendue
    running = Decimal("0.00")
    capped: List[Tuple[str, Decimal]] = []
    for method, amount in result:
        if running >= total_ttc:
            break
        take = min(amount, total_ttc - running)
        if take > Decimal("0.00"):
            capped.append((method, take))
            running += take
    return capped


def build_journal_entries(
    *,
    standard: str,
    currency: str,
    sales: Sequence[Mapping[str, Any]] = (),
    customer_payments: Sequence[Mapping[str, Any]] = (),
    expenses: Sequence[Mapping[str, Any]] = (),
    supplier_payments: Sequence[Mapping[str, Any]] = (),
    export_config: Optional[Mapping[str, Any]] = None,
    customer_names: Optional[Mapping[str, str]] = None,
) -> List[Dict[str, Any]]:
    """Construit la liste chronologique de lignes d'écritures équilibrées en partie double."""
    norm_std = normalize_standard(standard)
    accounts = resolve_accounts(norm_std, export_config)
    cust_map = customer_names or {}
    idevise = str(currency or "XOF").strip().upper() or "XOF"

    events: List[Tuple[datetime, str, List[Dict[str, Any]]]] = []

    def make_line(
        journal: str,
        dt: datetime,
        compte_num: str,
        compte_lib: str,
        piece_ref: str,
        libelle: str,
        debit: Decimal = Decimal("0.00"),
        credit: Decimal = Decimal("0.00"),
        aux_num: str = "",
        aux_lib: str = "",
    ) -> Dict[str, Any]:
        return {
            "JournalCode": journal,
            "JournalLib": JOURNAL_LABELS.get(journal, journal),
            "EcritureDate": _parse_dt(dt),
            "CompteNum": compte_num,
            "CompteLib": _clean_text(compte_lib, 60),
            "CompAuxNum": _clean_text(aux_num, 20),
            "CompAuxLib": _clean_text(aux_lib, 60),
            "PieceRef": _clean_text(piece_ref, 30),
            "PieceDate": _parse_dt(dt),
            "EcritureLib": _clean_text(libelle, 100),
            "Debit": _d(debit),
            "Credit": _d(credit),
            "EcritureLet": "",
            "DateLet": "",
            "ValidDate": _parse_dt(dt),
            "Montantdevise": Decimal("0.00"),
            "Idevise": idevise,
        }

    # 1. Ventes (et annulations / retours)
    for sale in sales:
        if not isinstance(sale, Mapping):
            continue
        if sale.get("is_training") is True:
            continue
        status = str(sale.get("status") or "completed").strip().lower()
        if status == "rejected":
            continue
        total_ttc = _d(sale.get("total_amount"))
        if total_ttc <= Decimal("0.00"):
            continue

        dt = _parse_dt(sale.get("created_at"))
        sale_id = str(sale.get("sale_id") or "")
        ref = ("VNT-" + sale_id[-8:].upper()) if sale_id else "VNT"
        cust_id = str(sale.get("customer_id") or "")
        cust_name = _clean_text(sale.get("customer_name") or cust_map.get(cust_id) or "Client comptoir", 60)
        aux_num = cust_id[-8:].upper() if cust_id else ""
        sale_label = f"Vente {ref}" + (f" — {cust_name}" if cust_id else "")

        ht_amount, vat_buckets = _extract_sale_vat_buckets(sale)
        sales_account = accounts["sales_goods"]
        sales_label = _account_label("sales_goods", norm_std)
        vat_account = accounts["vat_collected"]
        vat_label = _account_label("vat_collected", norm_std)

        # Écriture de vente (VT)
        vt_lines: List[Dict[str, Any]] = [
            make_line("VT", dt, accounts["customer"], _account_label("customer", norm_std), ref, sale_label, debit=total_ttc, aux_num=aux_num, aux_lib=cust_name),
        ]
        credit_sum = Decimal("0.00")
        if ht_amount > Decimal("0.00"):
            vt_lines.append(make_line("VT", dt, sales_account, sales_label, ref, sale_label, credit=ht_amount))
            credit_sum += ht_amount
        for rate, tax_amt in vat_buckets:
            rate_str = f"{rate.normalize():f}" if rate == rate.to_integral_value() else f"{rate:.2f}"
            vt_lines.append(
                make_line("VT", dt, vat_account, f"{vat_label} {rate_str} %", ref, f"TVA {rate_str} % — {ref}", credit=tax_amt)
            )
            credit_sum += tax_amt
        diff = total_ttc - credit_sum
        if diff != Decimal("0.00"):
            # Ajustement technique d'arrondi de 0,01 sur la ligne HT (ou création si vente 100 % taxe absente)
            if len(vt_lines) >= 2:
                vt_lines[1]["Credit"] = max(Decimal("0.00"), vt_lines[1]["Credit"] + diff)
            else:
                vt_lines.append(make_line("VT", dt, sales_account, sales_label, ref, sale_label, credit=diff))
        events.append((dt, f"10_{ref}", vt_lines))

        # Règlement(s) de la vente
        payments = _sale_payments(sale)
        for p_idx, (method, amount) in enumerate(payments, start=1):
            journal_code, t_acc, t_lib = _treasury_for_payment(method, norm_std, accounts)
            pay_ref = f"{ref}-R{p_idx}" if len(payments) > 1 else ref
            pay_lib = f"Règlement {ref} ({method})"
            events.append((dt, f"11_{ref}_{p_idx}", [
                make_line(journal_code, dt, t_acc, t_lib, pay_ref, pay_lib, debit=amount),
                make_line(journal_code, dt, accounts["customer"], _account_label("customer", norm_std), pay_ref, pay_lib, credit=amount, aux_num=aux_num, aux_lib=cust_name),
            ]))

        # Extourne complète si la vente est annulée
        if status == "cancelled":
            cancel_dt = _parse_dt(sale.get("cancelled_at") or sale.get("updated_at") or dt)
            cancel_ref = f"ANN-{sale_id[-8:].upper()}" if sale_id else "ANN"
            cancel_lines: List[Dict[str, Any]] = [
                make_line("VT", cancel_dt, accounts["customer"], _account_label("customer", norm_std), cancel_ref, f"Annulation {ref}", credit=total_ttc, aux_num=aux_num, aux_lib=cust_name),
            ]
            d_sum = Decimal("0.00")
            if ht_amount > Decimal("0.00"):
                cancel_lines.append(make_line("VT", cancel_dt, sales_account, sales_label, cancel_ref, f"Annulation {ref}", debit=ht_amount))
                d_sum += ht_amount
            for rate, tax_amt in vat_buckets:
                rate_str = f"{rate.normalize():f}" if rate == rate.to_integral_value() else f"{rate:.2f}"
                cancel_lines.append(make_line("VT", cancel_dt, vat_account, f"{vat_label} {rate_str} %", cancel_ref, f"Annulation TVA {rate_str} % — {ref}", debit=tax_amt))
                d_sum += tax_amt
            diff_c = total_ttc - d_sum
            if diff_c != Decimal("0.00") and len(cancel_lines) >= 2:
                cancel_lines[1]["Debit"] = max(Decimal("0.00"), cancel_lines[1]["Debit"] + diff_c)
            events.append((cancel_dt, f"12_{cancel_ref}", cancel_lines))
            for p_idx, (method, amount) in enumerate(payments, start=1):
                journal_code, t_acc, t_lib = _treasury_for_payment(method, norm_std, accounts)
                events.append((cancel_dt, f"13_{cancel_ref}_{p_idx}", [
                    make_line(journal_code, cancel_dt, accounts["customer"], _account_label("customer", norm_std), cancel_ref, f"Remboursement {ref}", debit=amount, aux_num=aux_num, aux_lib=cust_name),
                    make_line(journal_code, cancel_dt, t_acc, t_lib, cancel_ref, f"Remboursement {ref}", credit=amount),
                ]))
        else:
            # Retours partiels éventuels enregistrés sur la vente
            returns = sale.get("returns")
            if isinstance(returns, list):
                for r_idx, ret in enumerate(returns, start=1):
                    if not isinstance(ret, Mapping):
                        continue
                    ret_amt = _d(ret.get("refund_amount") or ret.get("total_amount"))
                    if ret_amt <= Decimal("0.00"):
                        continue
                    ret_dt = _parse_dt(ret.get("created_at") or sale.get("updated_at") or dt)
                    ret_ref = f"RET-{sale_id[-6:].upper()}-{r_idx}" if sale_id else f"RET-{r_idx}"
                    ret_method = str(ret.get("payment_method") or sale.get("payment_method") or "cash").strip().lower()
                    j_code, t_acc, t_lib = _treasury_for_payment(ret_method, norm_std, accounts)
                    # Prorata HT / TVA sur le retour
                    ratio = ret_amt / total_ttc if total_ttc > Decimal("0.00") else Decimal("1")
                    ret_ht = (ht_amount * ratio).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                    ret_tax = ret_amt - ret_ht
                    ret_lines = [
                        make_line("VT", ret_dt, accounts["customer"], _account_label("customer", norm_std), ret_ref, f"Avoir / retour {ref}", credit=ret_amt, aux_num=aux_num, aux_lib=cust_name),
                        make_line("VT", ret_dt, sales_account, sales_label, ret_ref, f"Avoir / retour {ref}", debit=ret_ht),
                    ]
                    if ret_tax > Decimal("0.00"):
                        ret_lines.append(make_line("VT", ret_dt, vat_account, vat_label, ret_ref, f"TVA retour {ref}", debit=ret_tax))
                    events.append((ret_dt, f"14_{ret_ref}", ret_lines))
                    if ret_method != "credit":
                        events.append((ret_dt, f"15_{ret_ref}", [
                            make_line(j_code, ret_dt, accounts["customer"], _account_label("customer", norm_std), ret_ref, f"Remboursement retour {ref}", debit=ret_amt, aux_num=aux_num, aux_lib=cust_name),
                            make_line(j_code, ret_dt, t_acc, t_lib, ret_ref, f"Remboursement retour {ref}", credit=ret_amt),
                        ]))

    # 2. Remboursements de dettes clients (hors annulés)
    for pay in customer_payments:
        if not isinstance(pay, Mapping):
            continue
        if str(pay.get("status") or "").strip().lower() == "cancelled":
            continue
        amount = _d(pay.get("amount"))
        if amount <= Decimal("0.00"):
            continue
        dt = _parse_dt(pay.get("created_at") or pay.get("payment_date"))
        pid = str(pay.get("payment_id") or "")
        ref = ("REG-" + pid[-8:].upper()) if pid else "REG"
        cust_id = str(pay.get("customer_id") or "")
        cust_name = _clean_text(pay.get("customer_name") or cust_map.get(cust_id) or "Client", 60)
        aux_num = cust_id[-8:].upper() if cust_id else ""
        method = str(pay.get("payment_method") or "cash").strip().lower()
        j_code, t_acc, t_lib = _treasury_for_payment(method, norm_std, accounts)
        lib = f"Règlement dette client — {cust_name}"
        events.append((dt, f"20_{ref}", [
            make_line(j_code, dt, t_acc, t_lib, ref, lib, debit=amount),
            make_line(j_code, dt, accounts["customer"], _account_label("customer", norm_std), ref, lib, credit=amount, aux_num=aux_num, aux_lib=cust_name),
        ]))

    # 3. Dépenses / charges
    for exp in expenses:
        if not isinstance(exp, Mapping):
            continue
        amount = _d(exp.get("amount"))
        if amount <= Decimal("0.00"):
            continue
        dt = _parse_dt(exp.get("created_at") or exp.get("expense_date"))
        eid = str(exp.get("expense_id") or "")
        ref = ("DEP-" + eid[-8:].upper()) if eid else "DEP"
        category = str(exp.get("category") or "autre").strip()
        desc = _clean_text(exp.get("description") or category, 80)
        exp_acc, exp_lib = _expense_account(category, norm_std, accounts)
        lib = f"Charge {category} — {desc}" if desc and desc.lower() != category.lower() else f"Charge {category}"
        events.append((dt, f"30_{ref}", [
            make_line("AC", dt, exp_acc, exp_lib, ref, lib, debit=amount),
            make_line("AC", dt, accounts["supplier"], _account_label("supplier", norm_std), ref, lib, credit=amount),
        ]))
        method = str(exp.get("payment_method") or "cash").strip().lower()
        j_code, t_acc, t_lib = _treasury_for_payment(method, norm_std, accounts)
        events.append((dt, f"31_{ref}", [
            make_line(j_code, dt, accounts["supplier"], _account_label("supplier", norm_std), ref, f"Paiement {ref}", debit=amount),
            make_line(j_code, dt, t_acc, t_lib, ref, f"Paiement {ref}", credit=amount),
        ]))

    # 4. Paiements fournisseurs réels (commandes livrées/payées)
    for sp in supplier_payments:
        if not isinstance(sp, Mapping):
            continue
        if sp.get("kind") and str(sp.get("kind")).strip().lower() != "payment":
            continue
        amount = _d(sp.get("amount"))
        if amount <= Decimal("0.00"):
            continue
        dt = _parse_dt(sp.get("paid_at") or sp.get("created_at"))
        oid = str(sp.get("order_id") or "")
        pid = str(sp.get("payment_id") or "")
        ref = ("FRN-" + (pid or oid)[-8:].upper()) if (pid or oid) else "FRN"
        supplier_name = _clean_text(sp.get("supplier_name") or "Fournisseur", 60)
        lib = f"Achat fournisseur — {supplier_name}"
        events.append((dt, f"40_{ref}", [
            make_line("AC", dt, accounts["merchandise_purchase"], _account_label("merchandise_purchase", norm_std), ref, lib, debit=amount),
            make_line("AC", dt, accounts["supplier"], _account_label("supplier", norm_std), ref, lib, credit=amount, aux_lib=supplier_name),
        ]))
        method = str(sp.get("payment_method") or sp.get("method") or "bank").strip().lower()
        j_code, t_acc, t_lib = _treasury_for_payment(method, norm_std, accounts)
        events.append((dt, f"41_{ref}", [
            make_line(j_code, dt, accounts["supplier"], _account_label("supplier", norm_std), ref, f"Règlement fournisseur — {supplier_name}", debit=amount, aux_lib=supplier_name),
            make_line(j_code, dt, t_acc, t_lib, ref, f"Règlement fournisseur — {supplier_name}", credit=amount),
        ]))

    events.sort(key=lambda item: (item[0], item[1]))

    entries: List[Dict[str, Any]] = []
    seq_by_journal: Dict[str, int] = {}
    for _dt, _sort_key, group_lines in events:
        if not group_lines:
            continue
        journal_code = group_lines[0]["JournalCode"]
        seq_by_journal[journal_code] = seq_by_journal.get(journal_code, 0) + 1
        ecriture_num = f"{journal_code}{seq_by_journal[journal_code]:06d}"
        for line in group_lines:
            line["EcritureNum"] = ecriture_num
            entries.append(line)

    return entries


def validate_entries_balance(entries: Sequence[Mapping[str, Any]]) -> Dict[str, Any]:
    """Vérifie l'équilibre Débit == Crédit par écriture et sur le total global."""
    by_num: Dict[str, Tuple[Decimal, Decimal]] = {}
    total_debit = Decimal("0.00")
    total_credit = Decimal("0.00")
    journal_totals: Dict[str, Dict[str, Any]] = {}
    negative_count = 0

    for line in entries:
        num = str(line.get("EcritureNum") or "")
        debit = _d(line.get("Debit"))
        credit = _d(line.get("Credit"))
        if debit < Decimal("0.00") or credit < Decimal("0.00"):
            negative_count += 1
        prev_d, prev_c = by_num.get(num, (Decimal("0.00"), Decimal("0.00")))
        by_num[num] = (prev_d + debit, prev_c + credit)
        total_debit += debit
        total_credit += credit

        j_code = str(line.get("JournalCode") or "")
        jt = journal_totals.setdefault(j_code, {
            "journal_code": j_code,
            "journal_label": JOURNAL_LABELS.get(j_code, j_code),
            "entries": set(),
            "lines": 0,
            "debit": Decimal("0.00"),
            "credit": Decimal("0.00"),
        })
        jt["entries"].add(num)
        jt["lines"] += 1
        jt["debit"] += debit
        jt["credit"] += credit

    unbalanced = [num for num, (d, c) in by_num.items() if d != c]
    balanced = len(unbalanced) == 0 and total_debit == total_credit and negative_count == 0

    journal_summary = [
        {
            "journal_code": code,
            "journal_label": info["journal_label"],
            "entries_count": len(info["entries"]),
            "lines_count": info["lines"],
            "total_debit": float(info["debit"].quantize(Decimal("0.01"))),
            "total_credit": float(info["credit"].quantize(Decimal("0.01"))),
        }
        for code, info in sorted(journal_totals.items())
    ]

    return {
        "entries_count": len(by_num),
        "lines_count": len(entries),
        "total_debit": float(total_debit.quantize(Decimal("0.01"))),
        "total_credit": float(total_credit.quantize(Decimal("0.01"))),
        "balanced": balanced,
        "unbalanced_entries": unbalanced,
        "negative_count": negative_count,
        "journal_summary": journal_summary,
    }


def build_fec_filename(profile: Mapping[str, Any], end_date: datetime) -> str:
    siren = _digits(profile.get("invoice_siren"))
    if len(siren) != 9:
        siret = _digits(profile.get("invoice_siret"))
        siren = siret[:9] if len(siret) == 14 else "000000000"
    return f"{siren}FEC{end_date.strftime('%Y%m%d')}.txt"


def render_fec_tsv(entries: Sequence[Mapping[str, Any]]) -> bytes:
    """Produit un fichier FEC conforme (18 colonnes, tabulation, UTF-8 sans BOM, virgule décimale)."""
    lines: List[str] = ["\t".join(FEC_COLUMNS)]
    for entry in entries:
        e_date = _fmt_date_fec(_parse_dt(entry.get("EcritureDate")))
        p_date = _fmt_date_fec(_parse_dt(entry.get("PieceDate")))
        v_date = _fmt_date_fec(_parse_dt(entry.get("ValidDate")))
        row = [
            _clean_text(entry.get("JournalCode"), 10),
            _clean_text(entry.get("JournalLib"), 60),
            _clean_text(entry.get("EcritureNum"), 20),
            e_date,
            _clean_text(entry.get("CompteNum"), 15),
            _clean_text(entry.get("CompteLib"), 60),
            _clean_text(entry.get("CompAuxNum"), 20),
            _clean_text(entry.get("CompAuxLib"), 60),
            _clean_text(entry.get("PieceRef"), 30),
            p_date,
            _clean_text(entry.get("EcritureLib"), 100),
            _fmt_amount_fr(_d(entry.get("Debit"))),
            _fmt_amount_fr(_d(entry.get("Credit"))),
            _clean_text(entry.get("EcritureLet"), 10),
            _clean_text(entry.get("DateLet"), 8),
            v_date,
            "",
            "",
        ]
        if len(row) != 18:
            raise ValueError("Une ligne FEC doit contenir exactement 18 colonnes.")
        lines.append("\t".join(row))
    return ("\n".join(lines) + "\n").encode("utf-8")


def validate_fec_bytes(payload: bytes) -> Dict[str, Any]:
    """Valide un fichier FEC généré (18 colonnes, UTF-8 sans BOM, dates, équilibre)."""
    if payload.startswith(b"\xef\xbb\xbf"):
        raise ValueError("Le fichier FEC ne doit pas contenir de BOM UTF-8.")
    text = payload.decode("utf-8")
    raw_lines = [line for line in text.split("\n") if line]
    if not raw_lines:
        raise ValueError("Le fichier FEC est vide.")
    header = raw_lines[0].split("\t")
    if tuple(header) != FEC_COLUMNS:
        raise ValueError("L'en-tête FEC ne correspond pas aux 18 colonnes réglementaires.")
    by_num: Dict[str, Tuple[Decimal, Decimal]] = {}
    total_d = Decimal("0.00")
    total_c = Decimal("0.00")
    for idx, line in enumerate(raw_lines[1:], start=2):
        cols = line.split("\t")
        if len(cols) != 18:
            raise ValueError(f"Ligne FEC {idx} : {len(cols)} colonnes au lieu de 18.")
        if not re.fullmatch(r"\d{8}", cols[3]) or not re.fullmatch(r"\d{8}", cols[9]) or not re.fullmatch(r"\d{8}", cols[15]):
            raise ValueError(f"Ligne FEC {idx} : date invalide.")
        d_val = Decimal(cols[11].replace(",", "."))
        c_val = Decimal(cols[12].replace(",", "."))
        if d_val < 0 or c_val < 0:
            raise ValueError(f"Ligne FEC {idx} : montant négatif interdit.")
        pd, pc = by_num.get(cols[2], (Decimal("0.00"), Decimal("0.00")))
        by_num[cols[2]] = (pd + d_val, pc + c_val)
        total_d += d_val
        total_c += c_val
    unbalanced = [num for num, (d, c) in by_num.items() if d != c]
    if unbalanced or total_d != total_c:
        raise ValueError(f"Déséquilibre comptable détecté sur les écritures : {unbalanced[:5]}")
    return {"lines_count": len(raw_lines) - 1, "entries_count": len(by_num), "total_debit": float(total_d), "total_credit": float(total_c), "balanced": True}


def render_syscohada_csv(entries: Sequence[Mapping[str, Any]]) -> bytes:
    """Export CSV SYSCOHADA UTF-8 avec BOM, séparateur ';', virgule décimale (compatible Excel)."""
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\n")
    writer.writerow([
        "Journal",
        "Libellé journal",
        "N° Écriture",
        "Date",
        "Compte",
        "Intitulé du compte",
        "Auxiliaire",
        "Tiers",
        "Référence pièce",
        "Libellé écriture",
        "Débit",
        "Crédit",
        "Devise",
    ])
    for entry in entries:
        writer.writerow([
            _clean_text(entry.get("JournalCode"), 10),
            _clean_text(entry.get("JournalLib"), 60),
            _clean_text(entry.get("EcritureNum"), 20),
            _fmt_date_fr(_parse_dt(entry.get("EcritureDate"))),
            _clean_text(entry.get("CompteNum"), 15),
            _clean_text(entry.get("CompteLib"), 60),
            _clean_text(entry.get("CompAuxNum"), 20),
            _clean_text(entry.get("CompAuxLib"), 60),
            _clean_text(entry.get("PieceRef"), 30),
            _clean_text(entry.get("EcritureLib"), 100),
            _fmt_amount_fr(_d(entry.get("Debit"))),
            _fmt_amount_fr(_d(entry.get("Credit"))),
            _clean_text(entry.get("Idevise"), 10),
        ])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def render_syscohada_xlsx(
    entries: Sequence[Mapping[str, Any]],
    *,
    profile: Mapping[str, Any],
    currency: str,
    period_start: datetime,
    period_end: datetime,
    standard: str = "syscohada",
) -> bytes:
    """Génère un classeur Excel .xlsx SYSCOHADA avec 3 onglets formatés."""
    wb = Workbook()

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    total_fill = PatternFill(start_color="E2E8F0", end_color="E2E8F0", fill_type="solid")
    total_font = Font(name="Calibri", size=10, bold=True, color="0F172A")
    title_font = Font(name="Calibri", size=14, bold=True, color="0F172A")
    subtitle_font = Font(name="Calibri", size=10, color="475569")
    thin_side = Side(style="thin", color="CBD5E1")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    money_fmt = "#,##0.00"

    def style_header(ws, row_idx: int, col_count: int) -> None:
        for col in range(1, col_count + 1):
            cell = ws.cell(row=row_idx, column=col)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = cell_border
        ws.row_dimensions[row_idx].height = 24

    def auto_width(ws, min_w: int = 12, max_w: int = 44) -> None:
        for col_idx in range(1, ws.max_column + 1):
            longest = 0
            for row_idx in range(1, min(ws.max_row + 1, 200)):
                val = ws.cell(row=row_idx, column=col_idx).value
                if val is not None:
                    longest = max(longest, len(str(val)))
            ws.column_dimensions[get_column_letter(col_idx)].width = max(min_w, min(max_w, longest + 3))

    # Onglet 1 : Journal
    ws_j = wb.active
    ws_j.title = "Journal SYSCOHADA" if standard == "syscohada" else "Journal Comptable"
    headers_j = [
        "Journal", "N° Écriture", "Date", "Compte", "Intitulé du compte",
        "Tiers", "Pièce", "Libellé", "Débit", "Crédit", "Devise",
    ]
    ws_j.append(headers_j)
    style_header(ws_j, 1, len(headers_j))
    ws_j.freeze_panes = "A2"

    total_debit = Decimal("0.00")
    total_credit = Decimal("0.00")
    balance_map: Dict[str, Dict[str, Any]] = {}

    for entry in entries:
        d_val = _d(entry.get("Debit"))
        c_val = _d(entry.get("Credit"))
        total_debit += d_val
        total_credit += c_val
        acct = _clean_text(entry.get("CompteNum"), 15)
        acct_lib = _clean_text(entry.get("CompteLib"), 60)
        b_row = balance_map.setdefault(acct, {"label": acct_lib, "debit": Decimal("0.00"), "credit": Decimal("0.00")})
        b_row["debit"] += d_val
        b_row["credit"] += c_val

        ws_j.append([
            _clean_text(entry.get("JournalCode"), 10),
            _clean_text(entry.get("EcritureNum"), 20),
            _fmt_date_fr(_parse_dt(entry.get("EcritureDate"))),
            acct,
            acct_lib,
            _clean_text(entry.get("CompAuxLib"), 60),
            _clean_text(entry.get("PieceRef"), 30),
            _clean_text(entry.get("EcritureLib"), 100),
            float(d_val),
            float(c_val),
            _clean_text(entry.get("Idevise") or currency, 10),
        ])
        r = ws_j.max_row
        for c in range(1, len(headers_j) + 1):
            ws_j.cell(row=r, column=c).border = cell_border
        ws_j.cell(row=r, column=9).number_format = money_fmt
        ws_j.cell(row=r, column=10).number_format = money_fmt

    ws_j.append(["", "", "", "", "", "", "", "TOTAL", float(total_debit), float(total_credit), currency])
    r_tot = ws_j.max_row
    for c in range(1, len(headers_j) + 1):
        cell = ws_j.cell(row=r_tot, column=c)
        cell.fill = total_fill
        cell.font = total_font
        cell.border = cell_border
    ws_j.cell(row=r_tot, column=9).number_format = money_fmt
    ws_j.cell(row=r_tot, column=10).number_format = money_fmt
    auto_width(ws_j)

    # Onglet 2 : Balance Générale
    ws_b = wb.create_sheet(title="Balance Générale")
    headers_b = ["Compte", "Intitulé", "Total Débit", "Total Crédit", "Solde Débiteur", "Solde Créditeur"]
    ws_b.append(headers_b)
    style_header(ws_b, 1, len(headers_b))
    ws_b.freeze_panes = "A2"

    sum_sd = Decimal("0.00")
    sum_sc = Decimal("0.00")
    for acct in sorted(balance_map):
        info = balance_map[acct]
        diff = info["debit"] - info["credit"]
        sd = diff if diff > Decimal("0.00") else Decimal("0.00")
        sc = -diff if diff < Decimal("0.00") else Decimal("0.00")
        sum_sd += sd
        sum_sc += sc
        ws_b.append([acct, info["label"], float(info["debit"]), float(info["credit"]), float(sd), float(sc)])
        r = ws_b.max_row
        for c in range(1, len(headers_b) + 1):
            ws_b.cell(row=r, column=c).border = cell_border
        for col in (3, 4, 5, 6):
            ws_b.cell(row=r, column=col).number_format = money_fmt

    ws_b.append(["", "TOTAUX BALANCE", float(total_debit), float(total_credit), float(sum_sd), float(sum_sc)])
    rb_tot = ws_b.max_row
    for c in range(1, len(headers_b) + 1):
        cell = ws_b.cell(row=rb_tot, column=c)
        cell.fill = total_fill
        cell.font = total_font
        cell.border = cell_border
    for col in (3, 4, 5, 6):
        ws_b.cell(row=rb_tot, column=col).number_format = money_fmt
    auto_width(ws_b)

    # Onglet 3 : Synthèse & TVA
    ws_s = wb.create_sheet(title="Synthèse & TVA")
    synth_label = (
        "SYSCOHADA Révisé"
        if standard == "syscohada"
        else ("PCG / FEC (France)" if standard == "fec" else "Journal général")
    )
    ws_s["A1"] = f"Synthèse comptable — {synth_label}"
    ws_s["A1"].font = title_font
    ws_s["A2"] = f"Période du {_fmt_date_fr(period_start)} au {_fmt_date_fr(period_end)}"
    ws_s["A2"].font = subtitle_font

    check = validate_entries_balance(entries)
    business_name = _clean_text(profile.get("invoice_business_name") or profile.get("name") or "Établissement", 80)
    legal_id = ""
    if profile.get("invoice_ninea"):
        legal_id = f"NINEA : {profile.get('invoice_ninea')}"
        if profile.get("invoice_rccm_number"):
            legal_id += f" · RCCM : {profile.get('invoice_rccm_number')}"
    elif profile.get("invoice_siret"):
        legal_id = f"SIRET : {profile.get('invoice_siret')}"
    elif profile.get("invoice_siren"):
        legal_id = f"SIREN : {profile.get('invoice_siren')}"

    ws_s.append([])
    info_rows = [
        ("Établissement", business_name),
        ("Identifiant fiscal", legal_id or "Non renseigné dans les réglages"),
        ("Devise", currency),
        ("Nombre d'écritures", check["entries_count"]),
        ("Nombre de lignes", check["lines_count"]),
        ("Total Débit", check["total_debit"]),
        ("Total Crédit", check["total_credit"]),
        ("Contrôle d'équilibre", "Équilibré (Débit = Crédit)" if check["balanced"] else "Déséquilibré"),
    ]
    start_row = ws_s.max_row + 1
    ws_s.append(["Indicateur", "Valeur"])
    style_header(ws_s, start_row, 2)
    for label, value in info_rows:
        ws_s.append([label, value])
        rr = ws_s.max_row
        ws_s.cell(row=rr, column=1).border = cell_border
        ws_s.cell(row=rr, column=2).border = cell_border
        if label in {"Total Débit", "Total Crédit"}:
            ws_s.cell(row=rr, column=2).number_format = money_fmt

    ws_s.append([])
    j_header_row = ws_s.max_row + 1
    ws_s.append(["Journal", "Libellé", "Écritures", "Lignes", "Total Débit", "Total Crédit"])
    style_header(ws_s, j_header_row, 6)
    for jt in check["journal_summary"]:
        ws_s.append([
            jt["journal_code"], jt["journal_label"], jt["entries_count"], jt["lines_count"], jt["total_debit"], jt["total_credit"],
        ])
        rr = ws_s.max_row
        for c in range(1, 7):
            ws_s.cell(row=rr, column=c).border = cell_border
        ws_s.cell(row=rr, column=5).number_format = money_fmt
        ws_s.cell(row=rr, column=6).number_format = money_fmt

    auto_width(ws_s, min_w=16, max_w=52)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


render_accounting_xlsx = render_syscohada_xlsx


def build_export_warnings(
    *,
    standard: str,
    profile: Mapping[str, Any],
    check: Mapping[str, Any],
    country_code: str = "",
) -> List[str]:
    warnings: List[str] = []
    if check.get("lines_count", 0) == 0:
        warnings.append("Aucune écriture comptable sur la période sélectionnée.")
    if not check.get("balanced"):
        warnings.append("Anomalie d'équilibre détectée : vérifiez les écritures signalées avant transmission.")
    code = str(country_code or profile.get("invoice_country_code") or "").strip().upper()
    if standard == "fec":
        siren = _digits(profile.get("invoice_siren"))
        siret = _digits(profile.get("invoice_siret"))
        if len(siren) != 9 and len(siret) != 14:
            warnings.append("SIREN non renseigné : le nom du fichier FEC utilisera 000000000 par défaut. Renseignez votre SIREN dans Réglages → Documents.")
    elif standard == "syscohada":
        has_ninea = bool(str(profile.get("invoice_ninea") or "").strip())
        has_rccm = bool(str(profile.get("invoice_rccm_number") or "").strip())
        has_reg = bool(str(profile.get("invoice_registry_id") or "").strip())
        if code == "SN" and not has_ninea:
            warnings.append("NINEA non renseigné : pensez à le compléter dans Réglages → Documents pour un dossier complet.")
        elif code != "SN" and not (has_ninea or has_rccm or has_reg):
            warnings.append("Identifiant fiscal ou RCCM non renseigné : pensez à le compléter dans Réglages → Documents pour un dossier complet.")
    return warnings
