import sys
from pathlib import Path
import asyncio
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.stripe_connect_service import StripeConnectError
from services.tap_to_pay_service import (
    TapToPayService,
    extract_store_terminal_address,
)


class _FakeStores:
    def __init__(self, doc=None):
        self.doc = dict(doc or {})
        self.updates = []

    async def update_one(self, query, update):
        self.updates.append((query, update))
        if "$set" in update:
            for key, value in update["$set"].items():
                if "." in key:
                    head, tail = key.split(".", 1)
                    self.doc.setdefault(head, {})
                    self.doc[head][tail] = value
                else:
                    self.doc[key] = value
        if "$unset" in update:
            for key in update["$unset"]:
                self.doc.pop(key, None)


class _FakeDB:
    def __init__(self, store_doc=None):
        self.stores = _FakeStores(store_doc)


class _FakeGateway:
    def __init__(self, *, pi_override=None, locations=None):
        self.locations = list(locations or [])
        self.create_location_calls = 0
        self.create_token_calls = 0
        self.create_pi_calls = []
        self.cancel_calls = []
        self.pi_override = pi_override or {}

    async def list_terminal_locations(self, *, stripe_account_id, limit=20):
        return {"data": list(self.locations)}

    async def create_terminal_location(self, params, *, stripe_account_id):
        self.create_location_calls += 1
        loc = {"id": f"tml_created_{self.create_location_calls}", **params}
        self.locations.append(loc)
        return loc

    async def create_terminal_connection_token(self, *, stripe_account_id, location=None):
        self.create_token_calls += 1
        return {"secret": f"pst_test_{self.create_token_calls}_{location}"}

    async def create_terminal_payment_intent(self, params, *, stripe_account_id, idempotency_key):
        self.create_pi_calls.append((params, stripe_account_id, idempotency_key))
        return {
            "id": "pi_test_123456",
            "client_secret": "pi_test_123456_secret_abc",
            "amount": params["amount"],
            "currency": params["currency"],
        }

    async def retrieve_payment_intent(self, payment_intent_id, *, stripe_account_id):
        base = {
            "id": payment_intent_id,
            "status": "succeeded",
            "currency": "eur",
            "amount_received": 2450,
            "metadata": {"account_id": "acc_fr_1"},
            "latest_charge": {
                "payment_method_details": {
                    "card_present": {
                        "brand": "cartes_bancaires",
                        "last4": "4242",
                        "receipt": {"application_preferred_name": "CB"},
                    }
                }
            },
        }
        base.update(self.pi_override)
        return base

    async def cancel_payment_intent(self, payment_intent_id, *, stripe_account_id):
        self.cancel_calls.append((payment_intent_id, stripe_account_id))
        return {"id": payment_intent_id, "status": "canceled"}


class _FakeStripeConnect:
    def __init__(self, *, connect_doc=None, status_payload=None, gateway=None):
        self.connect_doc = connect_doc
        self.status_payload = status_payload or {}
        self.gateway = gateway or _FakeGateway()

    async def get_connect_doc(self, account_doc):
        return self.connect_doc

    def status_view(self, account_doc, connect_doc=None):
        return dict(self.status_payload)

    async def status(self, account_doc, refresh=False):
        return dict(self.status_payload)

    def _gateway_for(self, account_doc, connect_doc=None):
        return self.gateway


def _ready_service(store_doc, *, livemode=True, test_pilot=False, gateway=None):
    gw = gateway or _FakeGateway()
    sc = _FakeStripeConnect(
        connect_doc={"stripe_account_id": "acct_123", "livemode": livemode, "enabled": True},
        status_payload={
            "platform_enabled": True if not test_pilot else False,
            "test_pilot": test_pilot,
            "connected": True,
            "charges_enabled": True,
            "enabled": True,
            "stripe_available": True,
            "livemode": livemode,
        },
        gateway=gw,
    )
    db = _FakeDB(store_doc)
    return TapToPayService(db, sc), db, gw


@pytest.mark.parametrize(
    "account_doc,expected",
    [
        ({"account_id": "a1", "country_code": "FR", "currency": "EUR"}, True),
        ({"account_id": "a2", "country_code": "BE", "currency": "EUR"}, True),
        ({"account_id": "a3", "country_code": "ES", "currency": "EUR"}, True),
        ({"account_id": "a4", "country_code": "SN", "currency": "XOF"}, False),
        ({"account_id": "a5", "country_code": "CI", "currency": "XOF"}, False),
        ({"account_id": "a6", "country_code": "MA", "currency": "MAD"}, False),
        ({"account_id": "a7", "country_code": "US", "currency": "USD"}, False),
        ({"account_id": "a8", "country_code": "FR", "currency": "XOF"}, False),
    ],
)
def test_region_eligibility(account_doc, expected):
    svc, _db, _gw = _ready_service({"store_id": "st_1", "name": "Boutique"})
    eligible, _country, _currency = svc.is_eligible(account_doc)
    assert eligible is expected
    if not expected:
        res = asyncio.run(svc.status(account_doc, {"store_id": "st_1", "name": "Boutique"}))
        assert res["eligible"] is False
        assert res["ready"] is False
        assert res["reason_code"] == "country_not_eligible"


def test_extract_address_never_invents():
    assert extract_store_terminal_address({"store_id": "st_1", "name": "Sans adresse"}, "FR") is None
    assert extract_store_terminal_address({"store_id": "st_1", "address": "Rue sans code postal"}, "FR") is None
    parsed = extract_store_terminal_address(
        {"store_id": "st_1", "name": "Boulangerie Test", "address": "12 rue de Rivoli, 75001 Paris"},
        "FR",
    )
    assert parsed == {
        "line1": "12 rue de Rivoli",
        "postal_code": "75001",
        "city": "Paris",
        "country": "FR",
        "display_name": "Boulangerie Test",
    }


def test_save_address_invalidates_cached_location():
    store = {
        "store_id": "st_1",
        "name": "Boutique",
        "stripe_terminal_location_ids": {"acct_123:live": "tml_old"},
    }
    svc, db, _gw = _ready_service(store)
    updated = asyncio.run(
        svc.save_store_location_address(
            store,
            display_name="Boutique Rivoli",
            line1="12 rue de Rivoli",
            postal_code="75001",
            city="Paris",
            country_code="FR",
        )
    )
    assert "stripe_terminal_location_ids" not in updated
    assert updated["tap_to_pay_address"]["postal_code"] == "75001"
    assert db.stores.updates[-1][1]["$unset"] == {"stripe_terminal_location_ids": ""}


def test_location_cached_and_token_created():
    store = {
        "store_id": "st_1",
        "name": "Epicerie",
        "address": "10 avenue Jean Jaurès, 69007 Lyon",
    }
    account = {"account_id": "acc_fr_1", "country_code": "FR", "currency": "EUR"}
    svc, db, gw = _ready_service(store)

    tok1 = asyncio.run(svc.create_connection_token(account, store))
    assert gw.create_location_calls == 1
    assert tok1["location_id"] == "tml_created_1"
    assert tok1["secret"].startswith("pst_test_1_")
    assert db.stores.doc["stripe_terminal_location_ids"]["acct_123:live"] == "tml_created_1"

    # Deuxième appel avec le cache enregistré : aucune recréation de location.
    tok2 = asyncio.run(svc.create_connection_token(account, db.stores.doc))
    assert gw.create_location_calls == 1
    assert tok2["location_id"] == "tml_created_1"


def test_payment_intent_min_amount_and_card_present():
    store = {"store_id": "st_1", "name": "Epicerie", "address": "10 avenue Jean Jaurès, 69007 Lyon"}
    account = {"account_id": "acc_fr_1", "country_code": "FR", "currency": "EUR"}
    svc, _db, gw = _ready_service(store)

    with pytest.raises(StripeConnectError) as exc_info:
        asyncio.run(svc.create_payment_intent(account, store, amount=0.30, currency="EUR"))
    assert exc_info.value.code == "amount_below_minimum"

    pi = asyncio.run(svc.create_payment_intent(account, store, amount=24.50, currency="EUR", reference="ref1"))
    assert pi["amount_minor"] == 2450
    assert pi["payment_intent_id"] == "pi_test_123456"
    sent_params, sent_acct, _idem = gw.create_pi_calls[0]
    assert sent_acct == "acct_123"
    assert sent_params["payment_method_types"] == ["card_present"]
    assert sent_params["capture_method"] == "automatic"


def test_verify_payment_intent_guards():
    store = {"store_id": "st_1", "name": "Epicerie", "address": "10 avenue Jean Jaurès, 69007 Lyon"}
    account = {"account_id": "acc_fr_1", "country_code": "FR", "currency": "EUR"}

    svc, _db, _gw = _ready_service(store)
    verified = asyncio.run(svc.verify_payment_intent(account, "pi_ok", expected_amount=24.50))
    assert verified["verified"] is True
    assert verified["card_brand"] == "cartes_bancaires"
    assert verified["card_last4"] == "4242"

    svc_pending, _db2, _gw2 = _ready_service(
        store, gateway=_FakeGateway(pi_override={"status": "requires_payment_method"})
    )
    with pytest.raises(StripeConnectError) as exc_pending:
        asyncio.run(svc_pending.verify_payment_intent(account, "pi_wait", expected_amount=24.50))
    assert exc_pending.value.code == "payment_not_succeeded"

    svc_short, _db3, _gw3 = _ready_service(
        store, gateway=_FakeGateway(pi_override={"amount_received": 1000})
    )
    with pytest.raises(StripeConnectError) as exc_short:
        asyncio.run(svc_short.verify_payment_intent(account, "pi_short", expected_amount=24.50))
    assert exc_short.value.code == "payment_amount_mismatch"

    svc_other, _db4, _gw4 = _ready_service(
        store, gateway=_FakeGateway(pi_override={"metadata": {"account_id": "acc_other"}})
    )
    with pytest.raises(StripeConnectError) as exc_other:
        asyncio.run(svc_other.verify_payment_intent(account, "pi_other", expected_amount=24.50))
    assert exc_other.value.code == "payment_intent_account_mismatch"


def test_cancel_idempotence_and_test_pilot():
    store = {"store_id": "st_1", "name": "Epicerie", "address": "10 avenue Jean Jaurès, 69007 Lyon"}
    account = {"account_id": "acc_fr_1", "country_code": "FR", "currency": "EUR"}

    svc_pilot, _db, gw_pilot = _ready_service(
        store,
        livemode=False,
        test_pilot=True,
        gateway=_FakeGateway(pi_override={"status": "requires_payment_method"}),
    )
    st = asyncio.run(svc_pilot.status(account, store))
    assert st["ready"] is True
    assert st["livemode"] is False
    assert st["test_pilot"] is True

    res_cancel = asyncio.run(svc_pilot.cancel_payment_intent(account, "pi_cancel_1"))
    assert res_cancel["cancelled"] is True
    assert len(gw_pilot.cancel_calls) == 1

    svc_already, _db2, gw_already = _ready_service(
        store, gateway=_FakeGateway(pi_override={"status": "canceled"})
    )
    res_already = asyncio.run(svc_already.cancel_payment_intent(account, "pi_cancel_2"))
    assert res_already["already_canceled"] is True
    assert len(gw_already.cancel_calls) == 0


def test_tap_to_pay_router_compatible_with_slowapi():
    from slowapi import Limiter
    from slowapi.util import get_remote_address
    from routes.tap_to_pay import create_tap_to_pay_router

    svc, db, _gw = _ready_service({"store_id": "st_1", "name": "Boutique"})
    limiter = Limiter(key_func=get_remote_address)

    async def _noop_dep():
        return None

    async def _noop_acc(_doc):
        return {}

    router = create_tap_to_pay_router(
        db=db,
        service=svc,
        require_auth=_noop_dep,
        require_permission=lambda _m, _a: _noop_dep,
        get_owner_id=lambda _u: "owner_1",
        ensure_business_account_for_user_doc=_noop_acc,
        limiter=limiter,
    )
    paths = {route.path for route in router.routes}
    assert {
        "/api/pos/tap-to-pay/status",
        "/api/pos/tap-to-pay/location",
        "/api/pos/tap-to-pay/enabled",
        "/api/pos/tap-to-pay/connection-token",
        "/api/pos/tap-to-pay/payment-intent",
        "/api/pos/tap-to-pay/verify",
        "/api/pos/tap-to-pay/cancel",
    }.issubset(paths)


def test_merchant_toggle_and_platform_kill_switch_and_pilot():
    class _FakePlatformSettings:
        def __init__(self):
            self.doc = {"key": "tap_to_pay_policy", "enabled": True}

        async def find_one(self, query, projection=None):
            return dict(self.doc) if self.doc else None

        async def update_one(self, query, update, upsert=False):
            self.doc = dict(update.get("$set") or {})

    class _FakeCountColl:
        def __init__(self, count_value=0, agg_rows=None, find_rows=None):
            self.count_value = count_value
            self.agg_rows = agg_rows or []
            self.find_rows = find_rows or []

        async def count_documents(self, query):
            return self.count_value

        def aggregate(self, pipeline):
            rows = self.agg_rows

            class _Cursor:
                async def to_list(self, n):
                    return rows

            return _Cursor()

        def find(self, query, projection=None):
            rows = self.find_rows

            class _FindCursor:
                def sort(self, *args, **kwargs):
                    return self

                def limit(self, *args, **kwargs):
                    return self

                async def to_list(self, n):
                    return rows

            return _FindCursor()

    store = {"store_id": "st_1", "name": "Boutique", "address": "10 avenue Jean Jaurès, 69007 Lyon"}
    svc, db, _gw = _ready_service(store)
    db.platform_settings = _FakePlatformSettings()
    account = {"account_id": "acc_fr_1", "country_code": "FR", "currency": "EUR"}

    # Commerçant désactive Tap to Pay uniquement pour sa boutique
    updated_store = asyncio.run(svc.set_merchant_enabled(store, False))
    st_off = asyncio.run(svc.status(account, updated_store))
    assert st_off["ready"] is False
    assert st_off["merchant_enabled"] is False
    assert st_off["reason_code"] == "disabled_by_merchant"
    assert st_off["stripe_enabled"] is True

    # Commerçant réactive
    updated_store = asyncio.run(svc.set_merchant_enabled(updated_store, True))
    st_on = asyncio.run(svc.status(account, updated_store))
    assert st_on["ready"] is True

    # Admin coupe le kill-switch global : bloque une boutique standard
    asyncio.run(svc.set_platform_policy(False, "admin_1"))
    st_blocked = asyncio.run(svc.status(account, updated_store))
    assert st_blocked["ready"] is False
    assert st_blocked["tap_to_pay_platform_enabled"] is False
    assert st_blocked["reason_code"] == "tap_to_pay_platform_disabled"

    # Pilote autorisé par l'admin : passe malgré la coupure globale
    pilot_account = {**account, "tap_to_pay_pilot_allowed": True}
    st_pilot = asyncio.run(svc.status(pilot_account, updated_store))
    assert st_pilot["ready"] is True
    assert st_pilot["tap_to_pay_pilot_allowed"] is True

    # Vue admin_overview agrège les KPI
    db.business_accounts = _FakeCountColl(count_value=4)
    db.stores.count_documents = _FakeCountColl(count_value=2).count_documents
    db.stores.find = _FakeCountColl(find_rows=[{"store_id": "st_1", "name": "Boutique"}]).find
    db.sales = _FakeCountColl(
        count_value=3,
        agg_rows=[{"_id": None, "count": 2, "volume": 49.0}],
        find_rows=[{"sale_id": "s1", "store_id": "st_1", "total_amount": 24.5, "card_brand": "visa", "card_last4": "4242"}],
    )
    overview = asyncio.run(svc.admin_overview())
    assert overview["policy"]["enabled"] is False
    assert overview["eligible_accounts_count"] == 4
    assert overview["locations_configured_count"] == 2
    assert overview["sales_count_total"] == 3
    assert overview["sales_count_30d"] == 2
    assert overview["volume_eur_30d"] == 49.0
    assert overview["recent_sales"][0]["store_name"] == "Boutique"


def test_platform_modules_and_scale_default_scanner_gun():
    import platform_modules
    import scale_barcode

    for key in ("tap_to_pay_nfc", "thermal_printer", "scale_barcodes", "accounting_exports"):
        assert key in platform_modules.MODULES
        assert platform_modules.MODULES[key]["default"] is True

    norm = scale_barcode.normalize_scale_barcode_config({"default_scanner_gun": True}, currency="EUR")
    assert norm["default_scanner_gun"] is True
    norm_default = scale_barcode.normalize_scale_barcode_config({}, currency="EUR")
    assert norm_default["default_scanner_gun"] is False
