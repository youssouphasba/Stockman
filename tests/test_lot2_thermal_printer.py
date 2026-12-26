from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import enterprise_access
import fiscal_ledger
import thermal_printer


def test_thermal_printer_defaults_have_no_fake_addresses():
    cfg = thermal_printer.default_thermal_printer_config()
    assert cfg["enabled"] is False
    assert cfg["paper_width"] == 80
    assert cfg["chars_per_line"] == 48
    assert cfg["connection_type"] == "system"
    assert cfg["encoding"] == "cp1252"
    assert cfg["lan_host"] == ""
    assert cfg["lan_port"] == 9100
    assert cfg["bluetooth_address"] == ""
    assert cfg["bridge_url"] == ""
    assert cfg["cash_drawer_enabled"] is False
    assert cfg["cash_drawer_pin"] == 0


def test_thermal_printer_normalization_and_validation():
    cfg = thermal_printer.normalize_thermal_printer_config({
        "enabled": True,
        "paper_width": 58,
        "connection_type": "LAN",
        "encoding": "CP858",
        "lan_host": "printer.local",
        "lan_port": 99999,
        "bluetooth_address": "aa-bb-cc-dd-ee-ff",
        "bridge_url": "javascript:alert(1)",
        "cash_drawer_enabled": True,
        "cash_drawer_pin": 1,
    })
    assert cfg["enabled"] is True
    assert cfg["paper_width"] == 58
    assert cfg["chars_per_line"] == 32
    assert cfg["connection_type"] == "lan"
    assert cfg["encoding"] == "cp858"
    assert cfg["lan_host"] == "printer.local"
    assert cfg["lan_port"] == 9100  # invalide ramené à 9100
    assert cfg["bluetooth_address"] == "AA:BB:CC:DD:EE:FF"
    assert cfg["bridge_url"] == ""  # schéma non HTTP rejeté
    assert cfg["cash_drawer_enabled"] is True
    assert cfg["cash_drawer_pin"] == 1

    bad_host = thermal_printer.normalize_thermal_printer_config({"lan_host": "http://not-a-host/x"})
    assert bad_host["lan_host"] == ""

    assert thermal_printer.normalize_cash_drawer_reason("change") == "change"
    assert thermal_printer.normalize_cash_drawer_reason("unknown_reason") == "manual"


def test_thermal_printer_settings_and_jet_event_wired():
    assert "thermal_printer_config" in enterprise_access.STORE_SCOPED_SETTING_FIELDS
    assert fiscal_ledger.EVENT_CASH_DRAWER_OPENED == "CASH_DRAWER_OPENED"
    server_src = (BACKEND_DIR / "server.py").read_text(encoding="utf-8")
    assert '@api_router.post("/fiscal/cash-drawer-open")' in server_src
    assert "thermal_printer.normalize_thermal_printer_config" in server_src
