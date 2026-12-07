# -*- coding: utf-8 -*-
"""Tests unitaires et d'intégration de l'intégration Orange Money Sénégal (3 flux)."""

import asyncio
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_payment  # noqa: E402
from ecommerce_payment import EcommercePaymentService, PaymentError  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from routes.orange_money import create_orange_money_routers  # noqa: E402
from services import orange_money_service  # noqa: E402
from services.orange_money_service import OrangeMoneyError  # noqa: E402


def _make_user(
    user_id="merchant_1",
    role="shopkeeper",
    is_demo=False,
    account_roles=None,
    active_store_id="store_1",
):
    return SimpleNamespace(
        user_id=user_id,
        parent_user_id=None,
        role=role,
        is_demo=is_demo,
        account_roles=account_roles or [],
        active_store_id=active_store_id,
        email=f"{user_id}@boutique.sn",
        name="Boutique Test",
        currency="XOF",
        country_code="SN",
    )


def _build_test_app(
    db,
    *,
    current_user=None,
    activate_subscription_cb=None,
    confirm_ecommerce_order_cb=None,
):
    ep_service = EcommercePaymentService(db)
    app = FastAPI()

    async def _get_current_user():
        return current_user

    async def _require_auth():
        return current_user

    async def _ensure_account(owner_doc):
        acc = await db.business_accounts.find_one({"owner_user_id": owner_doc["user_id"]})
        if acc:
            return acc
        acc = {"account_id": "acc_1", "owner_user_id": owner_doc["user_id"], "currency": "XOF", "country_code": "SN"}
        await db.business_accounts.insert_one(acc)
        return acc

    async def _noop_log(**_kwargs):
        return None

    async def _default_sub_cb(_doc):
        return None

    async def _default_ecom_cb(_doc):
        return None

    om_router, admin_om_router = create_orange_money_routers(
        db=db,
        require_auth=_require_auth,
        get_current_user=_get_current_user,
        get_owner_id=lambda u: getattr(u, "parent_user_id", None) or u.user_id,
        is_billable_owner_doc=lambda u: u.get("role") != "supplier",
        ensure_business_account_for_user_doc=_ensure_account,
        merge_billing_user_payload=lambda u, a: {**u, **a},
        log_subscription_event=_noop_log,
        ecommerce_payment_service=ep_service,
        activate_subscription_cb=activate_subscription_cb or _default_sub_cb,
        confirm_ecommerce_order_cb=confirm_ecommerce_order_cb or _default_ecom_cb,
    )
    app.include_router(om_router)
    app.include_router(admin_om_router)
    return app, ep_service


def test_merchant_code_validation_and_public_options():
    assert ecommerce_payment.merchant_code("159415") == "159415"
    assert ecommerce_payment.merchant_code("15 94 15") == "159415"
    assert ecommerce_payment.merchant_code("  ") is None

    for bad in ("12345", "1234567", "15a415", "abcdef"):
        with pytest.raises(PaymentError) as exc:
            ecommerce_payment.merchant_code(bad)
        assert exc.value.code == "orange_money_merchant_code_invalid"

        with pytest.raises(OrangeMoneyError):
            orange_money_service.validate_merchant_code(bad)

    updates = ecommerce_payment.settings_updates({"orange_money_merchant_code": "159415"})
    assert updates == {"ecommerce_orange_money_merchant_code": "159415"}
    assert "orange_money_merchant_code" in ecommerce_payment.SETTINGS_FIELDS

    with pytest.raises(PaymentError) as non_sn:
        ecommerce_payment.settings_updates(
            {"orange_money_merchant_code": "159415"},
            account={"country_code": "FR", "currency": "EUR"},
        )
    assert non_sn.value.code == "mobile_money_unavailable"

    account = {
        "country_code": "SN",
        "currency": "XOF",
        "ecommerce_orange_money_merchant_code": "159415",
    }
    opts = ecommerce_payment.public_options(account)
    assert opts is not None
    assert len(opts["wallets"]) == 1
    assert opts["wallets"][0]["id"] == "orange_money"
    assert opts["wallets"][0]["has_qr_api"] is True
    assert opts["wallets"][0]["phone"] is None
    assert ecommerce_payment.settings_view(account)["orange_money_merchant_code"] == "159415"


def test_subscription_flow_and_idempotence(monkeypatch):
    monkeypatch.setenv("ORANGE_MONEY_ENV", "sandbox")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_ID", "cid")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_SECRET", "csec")
    monkeypatch.setenv("ORANGE_MONEY_MERCHANT_CODE", "159415")
    monkeypatch.setenv("ORANGE_MONEY_WEBHOOK_SECRET", "hook_secret_123")

    db = FakeDatabase()
    user = _make_user(user_id="owner_sub_1")
    asyncio.run(db.users.insert_one({"user_id": "owner_sub_1", "email": "owner@boutique.sn", "role": "shopkeeper", "currency": "XOF", "country_code": "SN"}))
    asyncio.run(db.business_accounts.insert_one({"account_id": "acc_sub_1", "owner_user_id": "owner_sub_1", "currency": "XOF", "country_code": "SN", "plan": "starter", "subscription_status": "trial"}))

    captured_qr_args = []

    async def fake_create_qr(**kwargs):
        captured_qr_args.append(kwargs)
        return {
            "qrId": "QR_SUB_001",
            "qrCode": "FAKEBASE64QR",
            "deepLink": "https://maxit.sn/pay/sub",
            "deepLinks": {"MAXIT": "https://maxit.sn/pay/sub", "OM": "https://om.sn/pay/sub"},
            "validFor": {"startDateTime": "2026-12-07T10:00:00Z", "endDateTime": "2026-12-07T10:05:00Z"},
        }

    monkeypatch.setattr(orange_money_service, "create_qr_payment", fake_create_qr)

    activations = []

    async def activate_sub(doc):
        activations.append(doc["payment_ref"])
        await db.business_accounts.update_one(
            {"owner_user_id": doc["owner_user_id"]},
            {"$set": {"plan": "pro", "subscription_status": "active", "subscription_provider": "orange_money"}},
        )

    app, _ = _build_test_app(db, current_user=user, activate_subscription_cb=activate_sub)
    client = TestClient(app)

    resp = client.post("/api/billing/orange-money/checkout", json={"plan": "pro"})
    assert resp.status_code == 200
    intent = resp.json()
    assert intent["flow_type"] == "subscription"
    assert intent["merchant_code"] == "159415"
    assert intent["amount"] == 4900
    assert intent["status"] == "pending"
    assert captured_qr_args[0]["merchant_code"] == "159415"

    # Premier webhook : active l'abonnement
    hook_payload = {
        "status": "SUCCESS",
        "transactionId": "OMTX_SUB_1",
        "qrId": "QR_SUB_001",
        "metadata": {"payment_ref": intent["payment_ref"]},
    }
    w1 = client.post("/api/webhooks/orange-money", json=hook_payload, headers={"X-Api-Key": "hook_secret_123"})
    assert w1.status_code == 200
    assert w1.json()["idempotent"] is False
    assert w1.json()["payment"]["status"] == "paid"
    assert len(activations) == 1

    acc = asyncio.run(db.business_accounts.find_one({"owner_user_id": "owner_sub_1"}))
    assert acc["subscription_status"] == "active"
    assert acc["plan"] == "pro"

    # Second webhook identique : idempotent, pas de double activation
    w2 = client.post("/api/webhooks/orange-money", json=hook_payload, headers={"X-Api-Key": "hook_secret_123"})
    assert w2.status_code == 200
    assert w2.json()["idempotent"] is True
    assert len(activations) == 1


def test_ecommerce_flow_and_denkma_confirmation(monkeypatch):
    monkeypatch.setenv("ORANGE_MONEY_ENV", "sandbox")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_ID", "cid")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_SECRET", "csec")
    monkeypatch.setenv("ORANGE_MONEY_MERCHANT_CODE", "159415")
    monkeypatch.setenv("ORANGE_MONEY_WEBHOOK_SECRET", "hook_secret_123")

    db = FakeDatabase()
    asyncio.run(db.business_accounts.insert_one({
        "account_id": "acc_ecom_1",
        "owner_user_id": "merchant_ecom",
        "currency": "XOF",
        "country_code": "SN",
        "ecommerce_site_name": "Chez Fatou",
        "ecommerce_orange_money_merchant_code": "654321",
    }))
    pay_init = ecommerce_payment.new_payment("orange_money")
    order_token = pay_init["token"]
    asyncio.run(db.ecommerce_orders.insert_one({
        "order_id": "eord_1234567890ab",
        "order_number": "CMD-0042",
        "user_id": "merchant_ecom",
        "site_slug": "chez-fatou",
        "status": "pending",
        "amount_due": 17500,
        "total_amount": 17500,
        "currency": "XOF",
        "payment": pay_init["payment"],
        "delivery": {"provider": "denkma", "fee": 1500},
        "created_at": datetime.now(timezone.utc),
    }))

    async def fake_create_qr(**kwargs):
        return {
            "qrId": "QR_ECOM_001",
            "qrCode": "FAKEQR_ECOM",
            "deepLink": "https://maxit.sn/pay/ecom",
            "deepLinks": {"MAXIT": "https://maxit.sn/pay/ecom"},
        }

    monkeypatch.setattr(orange_money_service, "create_qr_payment", fake_create_qr)

    denkma_calls = []
    stock_reserved = []

    async def confirm_ecom_cb(doc):
        order = await db.ecommerce_orders.find_one({"order_id": doc["reference_id"], "user_id": doc["owner_user_id"]})
        ep = EcommercePaymentService(db)
        res = await ep.mark(order, paid=True, actor_id="orange_money", confirmed_by="orange_money")
        assert res["changed"] is True
        await db.ecommerce_orders.find_one_and_update(
            {"order_id": order["order_id"], "status": "pending"},
            {"$set": {"status": "confirmed"}},
        )
        stock_reserved.append(order["order_id"])
        if (order.get("delivery") or {}).get("provider") == "denkma":
            denkma_calls.append(order["order_id"])

    app, _ = _build_test_app(db, current_user=None, confirm_ecommerce_order_cb=confirm_ecom_cb)
    client = TestClient(app)

    res = client.post(
        "/api/public/shop/chez-fatou/orders/eord_1234567890ab/orange-money-qr",
        json={"token": order_token},
    )
    assert res.status_code == 200
    intent = res.json()
    # Utilise bien le code marchand du commerçant et non celui de Stockman
    assert intent["merchant_code"] == "654321"
    assert intent["amount"] == 17500

    hook = client.post(
        "/api/webhooks/orange-money",
        json={"status": "SUCCESS", "transactionId": "OMTX_EC_1", "metadata": {"payment_ref": intent["payment_ref"]}},
        headers={"X-Api-Key": "hook_secret_123"},
    )
    assert hook.status_code == 200
    assert hook.json()["payment"]["status"] == "paid"

    updated_order = asyncio.run(db.ecommerce_orders.find_one({"order_id": "eord_1234567890ab"}))
    assert updated_order["payment"]["status"] == "paid"
    assert updated_order["payment"]["confirmed_by"] == "orange_money"
    assert updated_order["status"] == "confirmed"
    assert stock_reserved == ["eord_1234567890ab"]
    assert denkma_calls == ["eord_1234567890ab"]


def test_pos_flow_security_and_sandbox_guard(monkeypatch):
    monkeypatch.setenv("ORANGE_MONEY_ENV", "sandbox")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_ID", "cid")
    monkeypatch.setenv("ORANGE_MONEY_CLIENT_SECRET", "csec")
    monkeypatch.setenv("ORANGE_MONEY_MERCHANT_CODE", "159415")
    monkeypatch.setenv("ORANGE_MONEY_WEBHOOK_SECRET", "strict_secret")

    db = FakeDatabase()
    user = _make_user(user_id="merchant_pos")
    asyncio.run(db.business_accounts.insert_one({
        "account_id": "acc_pos_1",
        "owner_user_id": "merchant_pos",
        "currency": "XOF",
        "country_code": "SN",
        "business_name": "Boutique Plateau",
        "ecommerce_orange_money_merchant_code": "987654",
    }))

    async def fake_create_qr(**_kwargs):
        return {
            "qrId": "QR_POS_001",
            "qrCode": "FAKEQR_POS",
            "deepLink": "https://maxit.sn/pay/pos",
            "deepLinks": {"MAXIT": "https://maxit.sn/pay/pos"},
        }

    monkeypatch.setattr(orange_money_service, "create_qr_payment", fake_create_qr)

    app, _ = _build_test_app(db, current_user=user)
    client = TestClient(app)

    status_resp = client.get("/api/orange-money/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["merchant_code_configured"] is True
    assert status_resp.json()["merchant_code"] == "987654"

    qr_resp = client.post("/api/pos/orange-money/qr", json={"amount": 5500})
    assert qr_resp.status_code == 200
    intent = qr_resp.json()
    assert intent["flow_type"] == "pos"
    assert intent["merchant_code"] == "987654"
    assert intent["amount"] == 5500

    # Clé webhook invalide ou absente -> 401
    bad_hook = client.post(
        "/api/webhooks/orange-money",
        json={"status": "SUCCESS", "metadata": {"payment_ref": intent["payment_ref"]}},
        headers={"X-Api-Key": "wrong_secret"},
    )
    assert bad_hook.status_code == 401

    # En production, le simulateur sandbox doit répondre 403
    monkeypatch.setenv("ORANGE_MONEY_ENV", "production")
    prod_sim = client.post(f"/api/orange-money/sandbox/simulate/{intent['payment_ref']}", json={"status": "SUCCESS"})
    assert prod_sim.status_code == 403

    # En sandbox, le simulateur valide la transaction et le polling voit status == paid
    monkeypatch.setenv("ORANGE_MONEY_ENV", "sandbox")
    sbx_sim = client.post(f"/api/orange-money/sandbox/simulate/{intent['payment_ref']}", json={"status": "SUCCESS"})
    assert sbx_sim.status_code == 200
    assert sbx_sim.json()["payment"]["status"] == "paid"

    poll = client.get(f"/api/orange-money/payments/{intent['payment_ref']}")
    assert poll.status_code == 200
    assert poll.json()["status"] == "paid"


def test_put_merchant_code_route(monkeypatch):
    monkeypatch.setenv("ORANGE_MONEY_ENV", "sandbox")
    db = FakeDatabase()
    user = _make_user(user_id="merchant_cfg_1")
    asyncio.run(db.business_accounts.insert_one({
        "account_id": "acc_cfg_1",
        "owner_user_id": "merchant_cfg_1",
        "currency": "XOF",
        "country_code": "SN",
    }))

    app, _ = _build_test_app(db, current_user=user)
    client = TestClient(app)

    ok = client.put("/api/orange-money/merchant-code", json={"merchant_code": "654321"})
    assert ok.status_code == 200
    assert ok.json() == {"ok": True, "merchant_code": "654321", "merchant_code_configured": True}
    acc = asyncio.run(db.business_accounts.find_one({"owner_user_id": "merchant_cfg_1"}))
    assert acc["ecommerce_orange_money_merchant_code"] == "654321"

    bad = client.put("/api/orange-money/merchant-code", json={"merchant_code": "123"})
    assert bad.status_code == 422

    cleared = client.put("/api/orange-money/merchant-code", json={"merchant_code": ""})
    assert cleared.status_code == 200
    assert cleared.json() == {"ok": True, "merchant_code": None, "merchant_code_configured": False}

    # Boutique hors Sénégal / XOF -> 422
    non_sn_user = _make_user(user_id="merchant_fr_1")
    asyncio.run(db.business_accounts.insert_one({
        "account_id": "acc_fr_1",
        "owner_user_id": "merchant_fr_1",
        "currency": "EUR",
        "country_code": "FR",
    }))
    app_fr, _ = _build_test_app(db, current_user=non_sn_user)
    res_fr = TestClient(app_fr).put("/api/orange-money/merchant-code", json={"merchant_code": "654321"})
    assert res_fr.status_code == 422
