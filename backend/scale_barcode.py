"""Décodage et normalisation des codes-barres balances poids-prix (EAN-13 préfixes 20 à 29).

Aucun code ni produit fictif n'est injecté : seules les règles de décodage configurées
par le commerçant (ou les préréglages standards Europe / UEMOA) sont appliquées.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Iterable, List, Mapping, Optional

ZERO_DECIMAL_CURRENCIES = frozenset({
    "XOF", "XAF", "GNF", "MGA", "RWF", "BIF", "DJF", "KMF", "JPY", "KRW",
})

VALID_PREFIXES = tuple(str(p) for p in range(20, 30))
VALID_MODES = frozenset({"weight", "price", "disabled"})
VALID_UNITS = frozenset({"kg", "g", "currency"})


def is_zero_decimal_currency(currency: Optional[str]) -> bool:
    code = str(currency or "").strip().upper()
    return code in ZERO_DECIMAL_CURRENCIES


def validate_ean13_check_digit(code: str) -> bool:
    """Vérifie le chiffre de contrôle GS1 modulo 10 d'un code EAN-13."""
    if not isinstance(code, str) or len(code) != 13 or not code.isdigit():
        return False
    total = 0
    for idx, ch in enumerate(code[:12]):
        digit = int(ch)
        total += digit if idx % 2 == 0 else digit * 3
    expected = (10 - (total % 10)) % 10
    return expected == int(code[12])


def default_scale_barcode_config(currency: Optional[str] = None) -> Dict[str, Any]:
    """Configuration par défaut : 20-25 poids (kg, 3 décimales), 26-29 prix."""
    price_decimals = 0 if is_zero_decimal_currency(currency) else 2
    presets: List[Dict[str, Any]] = []
    for prefix in VALID_PREFIXES:
        if int(prefix) <= 25:
            presets.append({
                "prefix": prefix,
                "mode": "weight",
                "plu_digits": 5,
                "value_digits": 5,
                "decimals": 3,
                "unit": "kg",
                "has_value_check_digit": False,
            })
        else:
            presets.append({
                "prefix": prefix,
                "mode": "price",
                "plu_digits": 5,
                "value_digits": 5,
                "decimals": price_decimals,
                "unit": "currency",
                "has_value_check_digit": False,
            })
    return {
        "enabled": True,
        "verify_check_digit": True,
        "default_scanner_gun": False,
        "presets": presets,
    }


def _normalize_int_choice(value: Any, allowed: Iterable[int], fallback: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return fallback
    return parsed if parsed in allowed else fallback


def normalize_scale_barcode_config(
    raw: Optional[Mapping[str, Any]],
    currency: Optional[str] = None,
) -> Dict[str, Any]:
    """Valide et normalise une configuration de codes-barres balances."""
    defaults = default_scale_barcode_config(currency)
    if not isinstance(raw, Mapping):
        return defaults

    default_by_prefix = {rule["prefix"]: dict(rule) for rule in defaults["presets"]}
    raw_presets = raw.get("presets")
    if isinstance(raw_presets, list):
        for item in raw_presets:
            if not isinstance(item, Mapping):
                continue
            prefix = str(item.get("prefix") or "").strip()
            if prefix not in default_by_prefix:
                continue
            base = default_by_prefix[prefix]
            mode = str(item.get("mode") or base["mode"]).strip().lower()
            if mode not in VALID_MODES:
                mode = base["mode"]
            plu_digits = _normalize_int_choice(item.get("plu_digits"), (4, 5), base["plu_digits"])
            has_value_check_digit = bool(item.get("has_value_check_digit", plu_digits == 4))
            # EAN-13 = 2 (préfixe) + plu_digits + (1 check interne si présent) + value_digits + 1 (clé EAN-13)
            # Soit plu_digits + value_digits + (1 if has_value_check_digit else 0) == 10.
            computed_value_digits = 10 - plu_digits - (1 if has_value_check_digit else 0)
            if computed_value_digits not in (4, 5):
                has_value_check_digit = False
                computed_value_digits = 10 - plu_digits
            value_digits = computed_value_digits

            default_unit = "currency" if mode == "price" else ("kg" if base["unit"] == "currency" else base["unit"])
            unit = str(item.get("unit") or default_unit).strip().lower()
            if mode == "price":
                unit = "currency"
            elif unit not in {"kg", "g"}:
                unit = "kg"

            default_dec = (
                (0 if is_zero_decimal_currency(currency) else 2)
                if mode == "price"
                else (3 if unit == "kg" else 0)
            )
            decimals = _normalize_int_choice(item.get("decimals"), (0, 1, 2, 3), default_dec)

            default_by_prefix[prefix] = {
                "prefix": prefix,
                "mode": mode,
                "plu_digits": plu_digits,
                "value_digits": value_digits,
                "decimals": decimals,
                "unit": unit,
                "has_value_check_digit": has_value_check_digit,
            }

    return {
        "enabled": bool(raw.get("enabled", defaults["enabled"])),
        "verify_check_digit": bool(raw.get("verify_check_digit", defaults["verify_check_digit"])),
        "default_scanner_gun": bool(raw.get("default_scanner_gun", defaults["default_scanner_gun"])),
        "presets": [default_by_prefix[prefix] for prefix in VALID_PREFIXES],
    }


def parse_scale_barcode(
    barcode: str,
    config: Optional[Mapping[str, Any]] = None,
    currency: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Décode un code-barres EAN-13 balance (préfixes 20-29). Retourne None sinon."""
    code = re.sub(r"\s+", "", str(barcode or "").strip())
    if len(code) != 13 or not code.isdigit():
        return None
    prefix = code[:2]
    if prefix not in VALID_PREFIXES:
        return None

    cfg = normalize_scale_barcode_config(config, currency=currency)
    if not cfg["enabled"]:
        return None
    if cfg["verify_check_digit"] and not validate_ean13_check_digit(code):
        return None

    rule = next((r for r in cfg["presets"] if r["prefix"] == prefix), None)
    if not rule or rule["mode"] == "disabled":
        return None

    plu_digits = int(rule["plu_digits"])
    value_digits = int(rule["value_digits"])
    has_vcd = bool(rule.get("has_value_check_digit"))
    decimals = int(rule["decimals"])

    plu_start = 2
    plu_end = plu_start + plu_digits
    value_start = plu_end + (1 if has_vcd else 0)
    value_end = value_start + value_digits

    if value_end != 12:
        return None

    plu_raw = code[plu_start:plu_end]
    plu_normalized = plu_raw.lstrip("0") or "0"
    value_raw = code[value_start:value_end]
    numeric_value = round(int(value_raw) / (10 ** decimals), decimals)

    if numeric_value <= 0:
        return None

    return {
        "barcode": code,
        "prefix": prefix,
        "mode": rule["mode"],
        "plu": plu_raw,
        "plu_normalized": plu_normalized,
        "value_raw": value_raw,
        "value": numeric_value,
        "unit": rule["unit"],
        "decimals": decimals,
    }


def _candidate_codes(item: Mapping[str, Any]) -> List[str]:
    codes: List[str] = []
    for field in ("sku", "barcode"):
        val = str(item.get(field) or "").strip()
        if val:
            codes.append(val)
    return codes


def _code_matches_plu(code: str, prefix: str, plu: str, plu_normalized: str) -> bool:
    clean = re.sub(r"\s+", "", str(code or "").strip())
    if not clean:
        return False
    if clean == plu or clean == plu_normalized:
        return True
    if clean.isdigit() and clean.lstrip("0") == plu_normalized and len(clean) <= max(len(plu), 6):
        return True
    if clean == f"{prefix}{plu}":
        return True
    if len(clean) == 13 and clean.isdigit() and clean.startswith(f"{prefix}{plu}"):
        return True
    return False


def match_product_by_plu(
    products: Iterable[Mapping[str, Any]],
    parsed: Mapping[str, Any],
) -> Optional[Dict[str, Any]]:
    """Trouve un produit (ou une variante active) correspondant au PLU extrait."""
    prefix = str(parsed.get("prefix") or "")
    plu = str(parsed.get("plu") or "")
    plu_normalized = str(parsed.get("plu_normalized") or "")
    if not plu and not plu_normalized:
        return None

    exact_hits: List[Dict[str, Any]] = []
    prefix_hits: List[Dict[str, Any]] = []

    for product in products:
        if not isinstance(product, Mapping) or product.get("is_active") is False:
            continue
        variants = [
            v for v in (product.get("variants") or [])
            if isinstance(v, Mapping) and v.get("is_active") is not False
        ]
        for variant in variants:
            for code in _candidate_codes(variant):
                clean = re.sub(r"\s+", "", code)
                if clean == plu or clean == plu_normalized:
                    exact_hits.append({"product": dict(product), "variant": dict(variant)})
                    break
                if _code_matches_plu(clean, prefix, plu, plu_normalized):
                    prefix_hits.append({"product": dict(product), "variant": dict(variant)})
                    break
        for code in _candidate_codes(product):
            clean = re.sub(r"\s+", "", code)
            if clean == plu or clean == plu_normalized:
                exact_hits.append({"product": dict(product), "variant": None})
                break
            if _code_matches_plu(clean, prefix, plu, plu_normalized):
                prefix_hits.append({"product": dict(product), "variant": None})
                break

    if len(exact_hits) == 1:
        return exact_hits[0]
    if len(exact_hits) == 0 and len(prefix_hits) == 1:
        return prefix_hits[0]
    return None
