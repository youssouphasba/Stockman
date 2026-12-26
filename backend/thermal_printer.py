"""Validation et normalisation de la configuration d'impression thermique ESC/POS et tiroir-caisse.

Aucune adresse IP, adresse MAC ni URL de pont n'est pré-remplie avec des données fictives.
"""

from __future__ import annotations

import ipaddress
import re
from typing import Any, Dict, Mapping, Optional
from urllib.parse import urlparse

VALID_CONNECTION_TYPES = frozenset({"system", "webusb", "webserial", "bluetooth", "ble", "lan", "bridge"})
VALID_ENCODINGS = frozenset({"cp1252", "cp858", "ascii"})
VALID_PAPER_WIDTHS = frozenset({58, 80})
VALID_DRAWER_REASONS = frozenset({"sale", "change", "float", "count", "test", "manual"})

HOSTNAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$")
MAC_RE = re.compile(r"^([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}$")
UUID_RE = re.compile(r"^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$")


def default_thermal_printer_config() -> Dict[str, Any]:
    return {
        "enabled": False,
        "paper_width": 80,
        "chars_per_line": 48,
        "connection_type": "system",
        "encoding": "cp1252",
        "auto_print_receipt": False,
        "auto_cut": True,
        "print_qr_code": True,
        "cash_drawer_enabled": False,
        "cash_drawer_auto_open": True,
        "cash_drawer_pin": 0,
        "lan_host": "",
        "lan_port": 9100,
        "bluetooth_address": "",
        "bluetooth_name": "",
        "bridge_url": "",
    }


def _clean_lan_host(raw: Any) -> str:
    value = str(raw or "").strip()
    if not value:
        return ""
    try:
        ipaddress.ip_address(value)
        return value
    except ValueError:
        pass
    if len(value) <= 253 and HOSTNAME_RE.fullmatch(value):
        return value
    return ""


def _clean_bridge_url(raw: Any) -> str:
    value = str(raw or "").strip()
    if not value:
        return ""
    parsed = urlparse(value)
    if parsed.scheme in {"http", "https"} and parsed.netloc:
        return value[:240]
    return ""


def _clean_bluetooth_address(raw: Any) -> str:
    value = str(raw or "").strip()
    if not value:
        return ""
    if MAC_RE.fullmatch(value):
        return value.upper().replace("-", ":")
    if UUID_RE.fullmatch(value):
        return value.upper()
    return ""


def normalize_cash_drawer_reason(raw: Any) -> str:
    value = str(raw or "manual").strip().lower()
    return value if value in VALID_DRAWER_REASONS else "manual"


def normalize_thermal_printer_config(raw: Optional[Mapping[str, Any]]) -> Dict[str, Any]:
    defaults = default_thermal_printer_config()
    if not isinstance(raw, Mapping):
        return defaults

    try:
        paper_width = int(raw.get("paper_width", defaults["paper_width"]))
    except (TypeError, ValueError):
        paper_width = defaults["paper_width"]
    if paper_width not in VALID_PAPER_WIDTHS:
        paper_width = 80

    default_chars = 32 if paper_width == 58 else 48
    try:
        chars_per_line = int(raw.get("chars_per_line", default_chars))
    except (TypeError, ValueError):
        chars_per_line = default_chars
    if chars_per_line < 28 or chars_per_line > 64:
        chars_per_line = default_chars

    connection_type = str(raw.get("connection_type", defaults["connection_type"]) or "system").strip().lower()
    if connection_type not in VALID_CONNECTION_TYPES:
        connection_type = "system"

    encoding = str(raw.get("encoding", defaults["encoding"]) or "cp1252").strip().lower()
    if encoding not in VALID_ENCODINGS:
        encoding = "cp1252"

    try:
        cash_drawer_pin = int(raw.get("cash_drawer_pin", 0))
    except (TypeError, ValueError):
        cash_drawer_pin = 0
    if cash_drawer_pin not in {0, 1}:
        cash_drawer_pin = 0

    try:
        lan_port = int(raw.get("lan_port", 9100))
    except (TypeError, ValueError):
        lan_port = 9100
    if lan_port < 1 or lan_port > 65535:
        lan_port = 9100

    return {
        "enabled": bool(raw.get("enabled", defaults["enabled"])),
        "paper_width": paper_width,
        "chars_per_line": chars_per_line,
        "connection_type": connection_type,
        "encoding": encoding,
        "auto_print_receipt": bool(raw.get("auto_print_receipt", defaults["auto_print_receipt"])),
        "auto_cut": bool(raw.get("auto_cut", defaults["auto_cut"])),
        "print_qr_code": bool(raw.get("print_qr_code", defaults["print_qr_code"])),
        "cash_drawer_enabled": bool(raw.get("cash_drawer_enabled", defaults["cash_drawer_enabled"])),
        "cash_drawer_auto_open": bool(raw.get("cash_drawer_auto_open", defaults["cash_drawer_auto_open"])),
        "cash_drawer_pin": cash_drawer_pin,
        "lan_host": _clean_lan_host(raw.get("lan_host")),
        "lan_port": lan_port,
        "bluetooth_address": _clean_bluetooth_address(raw.get("bluetooth_address")),
        "bluetooth_name": str(raw.get("bluetooth_name") or "").strip()[:80],
        "bridge_url": _clean_bridge_url(raw.get("bridge_url")),
    }
