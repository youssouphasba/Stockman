"""Mentions obligatoires des factures Stockman, par pays de l'établissement.

Aucun numéro n'est jamais inventé : seuls les identifiants saisis par le
commerçant dans ses réglages sont repris. Les mentions de droit commun
(pénalités, indemnité forfaitaire, franchise de TVA...) ne sont ajoutées
que lorsque le régime correspondant est déclaré ou que la loi les impose
entre professionnels.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

# Pays de la zone euro (21, Bulgarie incluse depuis le 1er janvier 2026).
EUROZONE_COUNTRIES = {
    "AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR",
    "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
}

# Champs de réglages établissement (boutique ou profil fournisseur).
INVOICE_LEGAL_FIELDS = (
    "invoice_country_code",
    "invoice_legal_form",
    "invoice_capital",
    "invoice_siren",
    "invoice_siret",
    "invoice_vat_number",
    "invoice_ninea",
    "invoice_rccm_number",
    "invoice_rccm_place",
    "invoice_entreprenant_declaration",
    "invoice_entreprenant_exempt",
    "invoice_registry_label",
    "invoice_registry_id",
    "invoice_tax_regime",
    "invoice_vat_franchise",
    "invoice_vat_on_debits",
    "invoice_operation_nature",
    "invoice_late_penalty_terms",
    "invoice_early_discount_terms",
    "invoice_payment_due_days",
    "invoice_exemption_reference",
    "invoice_specific_tax_mention",
)

CUSTOMER_LEGAL_FIELDS = (
    "address",
    "billing_address",
    "delivery_address",
    "siren",
    "vat_number",
    "ninea",
    "is_professional",
)

_OPERATION_NATURES = {
    "biens": "livraison de biens",
    "services": "prestation de services",
    "mixte": "livraison de biens et prestation de services",
}


def _clean(value: Any) -> str:
    return str(value or "").strip()


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", _clean(value))


def normalize_country(value: Any, fallback: Optional[str] = None) -> str:
    code = _clean(value).upper()
    if len(code) == 2 and code.isalpha():
        return code
    code = _clean(fallback).upper()
    return code if len(code) == 2 and code.isalpha() else "SN"


def validate_invoice_legal_fields(data: Dict[str, Any]) -> List[str]:
    """Erreurs de format des identifiants saisis (vide = valide)."""
    errors: List[str] = []
    siren = _digits(data.get("invoice_siren"))
    if _clean(data.get("invoice_siren")) and len(siren) != 9:
        errors.append("Le SIREN doit contenir 9 chiffres.")
    siret = _digits(data.get("invoice_siret"))
    if _clean(data.get("invoice_siret")) and len(siret) != 14:
        errors.append("Le SIRET doit contenir 14 chiffres.")
    if siren and siret and len(siren) == 9 and len(siret) == 14 and not siret.startswith(siren):
        errors.append("Le SIRET doit commencer par le SIREN de l'entreprise.")
    vat = re.sub(r"[\s.-]", "", _clean(data.get("invoice_vat_number"))).upper()
    country = normalize_country(data.get("invoice_country_code"), None) if data.get("invoice_country_code") else ""
    if vat and country == "FR" and not re.fullmatch(r"FR[0-9A-Z]{2}\d{9}", vat):
        errors.append("Le numéro de TVA intracommunautaire français doit être au format FR + clé + SIREN (9 chiffres).")
    if vat and country in EUROZONE_COUNTRIES and country != "FR" and not vat.startswith(country):
        errors.append(f"Le numéro de TVA intracommunautaire doit commencer par {country}.")
    due_days = data.get("invoice_payment_due_days")
    if due_days not in (None, ""):
        try:
            if int(due_days) < 0 or int(due_days) > 365:
                errors.append("Le délai de paiement doit être entre 0 et 365 jours.")
        except (TypeError, ValueError):
            errors.append("Le délai de paiement doit être un nombre de jours.")
    nature = _clean(data.get("invoice_operation_nature")).lower()
    if nature and nature not in _OPERATION_NATURES:
        errors.append("La nature des opérations doit être : biens, services ou mixte.")
    return errors


def legal_identity_lines(profile: Dict[str, Any], country: str) -> List[str]:
    """Lignes d'identité du vendeur à placer sous son nom et son adresse."""
    lines: List[str] = []
    form = _clean(profile.get("invoice_legal_form"))
    capital = _clean(profile.get("invoice_capital"))
    if form and capital:
        lines.append(f"{form} au capital de {capital}")
    elif form:
        lines.append(form)
    elif capital:
        lines.append(f"Capital : {capital}")

    if country == "FR":
        if _clean(profile.get("invoice_siren")):
            lines.append(f"SIREN : {_clean(profile.get('invoice_siren'))}")
        if _clean(profile.get("invoice_siret")):
            lines.append(f"SIRET : {_clean(profile.get('invoice_siret'))}")
        if _clean(profile.get("invoice_vat_number")):
            lines.append(f"TVA intracommunautaire : {_clean(profile.get('invoice_vat_number'))}")
    elif country == "SN":
        if _clean(profile.get("invoice_ninea")):
            lines.append(f"NINEA : {_clean(profile.get('invoice_ninea'))}")
        rccm = _clean(profile.get("invoice_rccm_number"))
        place = _clean(profile.get("invoice_rccm_place"))
        if rccm:
            lines.append(f"RCCM : {rccm}" + (f" ({place})" if place else ""))
        if _clean(profile.get("invoice_entreprenant_declaration")):
            lines.append(f"Déclaration d'activité entreprenant n° {_clean(profile.get('invoice_entreprenant_declaration'))}")
        if profile.get("invoice_entreprenant_exempt"):
            lines.append("Entreprenant dispensé d'immatriculation au RCCM")
    else:
        if _clean(profile.get("invoice_vat_number")):
            lines.append(f"TVA intracommunautaire : {_clean(profile.get('invoice_vat_number'))}")
        registry_id = _clean(profile.get("invoice_registry_id"))
        if registry_id:
            label = _clean(profile.get("invoice_registry_label")) or "Registre"
            lines.append(f"{label} : {registry_id}")
        # Identifiants d'un autre pays déjà saisis : ne pas les perdre.
        if _clean(profile.get("invoice_siret")):
            lines.append(f"SIRET : {_clean(profile.get('invoice_siret'))}")
        if _clean(profile.get("invoice_ninea")):
            lines.append(f"NINEA : {_clean(profile.get('invoice_ninea'))}")
    return lines


def legal_footer_mentions(
    profile: Dict[str, Any],
    country: str,
    customer_is_professional: Optional[bool] = None,
) -> List[str]:
    """Mentions de bas de facture selon le pays et le régime déclaré."""
    lines: List[str] = []
    regime = _clean(profile.get("invoice_tax_regime")).lower()

    if country == "FR":
        if profile.get("invoice_vat_franchise") or regime == "franchise_tva":
            lines.append("TVA non applicable, art. 293 B du CGI")
        if profile.get("invoice_vat_on_debits"):
            lines.append("Option pour le paiement de la TVA d'après les débits")
        nature = _OPERATION_NATURES.get(_clean(profile.get("invoice_operation_nature")).lower())
        if nature:
            lines.append(f"Nature des opérations : {nature}")
        early = _clean(profile.get("invoice_early_discount_terms"))
        lines.append(f"Escompte pour paiement anticipé : {early}" if early else "Escompte pour paiement anticipé : néant")
        penalty = _clean(profile.get("invoice_late_penalty_terms"))
        if penalty:
            lines.append(f"Pénalités de retard : {penalty}")
        elif customer_is_professional:
            lines.append(
                "Pénalités de retard : trois fois le taux d'intérêt légal, "
                "exigibles dès le lendemain de la date d'échéance."
            )
        if customer_is_professional:
            lines.append(
                "Indemnité forfaitaire pour frais de recouvrement en cas de retard "
                "de paiement : 40 € (art. L441-10 du Code de commerce)."
            )
    elif country == "SN":
        if regime == "cgu":
            lines.append("Régime de la Contribution globale unique (CGU) : TVA non facturée, prix TTC.")
        if _clean(profile.get("invoice_specific_tax_mention")):
            lines.append(_clean(profile.get("invoice_specific_tax_mention")))
    else:
        penalty = _clean(profile.get("invoice_late_penalty_terms"))
        if penalty:
            lines.append(f"Pénalités de retard : {penalty}")
        early = _clean(profile.get("invoice_early_discount_terms"))
        if early:
            lines.append(f"Escompte pour paiement anticipé : {early}")

    exemption = _clean(profile.get("invoice_exemption_reference"))
    if exemption:
        lines.append(exemption)
    return lines


def customer_legal_lines(customer: Dict[str, Any], country: str) -> List[str]:
    """Identifiants du client professionnel, selon le pays de la facture."""
    lines: List[str] = []
    if country == "FR":
        if _clean(customer.get("siren")):
            lines.append(f"SIREN : {_clean(customer.get('siren'))}")
        if _clean(customer.get("vat_number")):
            lines.append(f"TVA intracommunautaire : {_clean(customer.get('vat_number'))}")
    elif country == "SN":
        if _clean(customer.get("ninea")):
            lines.append(f"NINEA : {_clean(customer.get('ninea'))}")
    else:
        if _clean(customer.get("vat_number")):
            lines.append(f"TVA intracommunautaire : {_clean(customer.get('vat_number'))}")
        if _clean(customer.get("siren")):
            lines.append(f"SIREN : {_clean(customer.get('siren'))}")
        if _clean(customer.get("ninea")):
            lines.append(f"NINEA : {_clean(customer.get('ninea'))}")
    return lines


def tax_breakdown(items: List[Dict[str, Any]]) -> List[Dict[str, float]]:
    """TVA regroupée par taux, à partir des lignes de facture."""
    by_rate: Dict[float, Dict[str, float]] = {}
    for item in items or []:
        rate = float(item.get("tax_rate") or 0)
        bucket = by_rate.setdefault(rate, {"tax_rate": rate, "base_ht": 0.0, "tax_amount": 0.0})
        line_ht = item.get("line_total_ht")
        if line_ht is None:
            line_ht = float(item.get("line_total") or 0) - float(item.get("tax_amount") or 0)
        bucket["base_ht"] = round(bucket["base_ht"] + float(line_ht or 0), 2)
        bucket["tax_amount"] = round(bucket["tax_amount"] + float(item.get("tax_amount") or 0), 2)
    return [by_rate[rate] for rate in sorted(by_rate)]
