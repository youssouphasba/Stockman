import asyncio
import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_payment  # noqa: E402
from ecommerce_payment import EcommercePaymentService  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from routes.stripe_connect import create_stripe_connect_router  # noqa: E402
from services.stripe_connect_service import StripeConnectError, StripeConnectService, amount_to_minor  # noqa: E402

NOW = datetime(2026, 12, 17, 20, 0, tzinfo=timezone.utc)
ENV = {
    "STRIPE_CONNECT_ENABLED": "true",
    "STRIPE_SECRET_KEY": "sk_test_stockman",
    "STRIPE_CONNECT_WEBHOOK_SECRET": "whsec_connected",
    "STRIPE_CONNECT_PLATFORM_WEBHOOK_SECRET": "whsec_platform",
    "WEB_APP_BASE_URL": "https://app.stockman.pro",
}


def run(coro):
    return asyncio.run(coro)


class FakeGateway:
    def __init__(self):
        self.account_status = "pending"
        self.create_account_calls = []
        self.account_link_calls = []
        self.checkout_calls = []
        self.expire_calls = []
        self.refund_calls = []
        self.refund_status = "succeeded"
        self.session_counter = 0
        self.refund_counter = 0

    def account_payload(self):
        entries = []
        if self.account_status != "active":
            entries = [{"minimum_deadline": {"status": "currently_due"}}]
        return {
            "id": "acct_test_stockman",
            "livemode": False,
            "dashboard": "express",
            "defaults": {
                "currency": "eur",
                "responsibilities": {"fees_collector": "stripe", "losses_collector": "stripe"},
            },
            "configuration": {
                "merchant": {
                    "capabilities": {
                        "card_payments": {"requested": True, "status": self.account_status, "status_details": []},
                        "payouts": {"requested": True, "status": self.account_status},
                    }
                }
            },
            "requirements": {
                "entries": entries,
                "summary": {"minimum_deadline": {"status": "currently_due"} if entries else None},
            },
        }

    async def create_account(self, params, *, idempotency_key):
        self.create_account_calls.append((params, idempotency_key))
        return self.account_payload()

    async def retrieve_account(self, stripe_account_id):
        assert stripe_account_id == "acct_test_stockman"
        return self.account_payload()

    async def create_account_link(self, params):
        self.account_link_calls.append(params)
        return {"url": "https://connect.stripe.com/setup/test", "expires_at": "2026-12-17T20:10:00Z"}

    async def create_checkout_session(self, params, *, stripe_account_id, idempotency_key):
        self.session_counter += 1
        self.checkout_calls.append((params, stripe_account_id, idempotency_key))
        session_id = f"cs_test_{self.session_counter}"
        return {
            "id": session_id,
            "url": f"https://checkout.stripe.com/c/pay/{session_id}",
            "payment_intent": f"pi_test_{self.session_counter}",
            "expires_at": int((NOW + timedelta(minutes=30)).timestamp()),
            "livemode": False,
        }

    async def expire_checkout_session(self, session_id, *, stripe_account_id):
        self.expire_calls.append((session_id, stripe_account_id))
        return {"id": session_id, "status": "expired"}

    async def create_refund(self, params, *, stripe_account_id, idempotency_key):
        self.refund_counter += 1
        self.refund_calls.append((params, stripe_account_id, idempotency_key))
        return {
            "id": f"re_test_{self.refund_counter}",
            "charge": "ch_test_1",
            "status": self.refund_status,
            "amount": params["amount"],
        }

    def construct_event(self, payload, signature, secret):
        if signature != f"valid-{secret}":
            raise StripeConnectError("Signature webhook Stripe invalide.", 400, "webhook_signature_invalid")
        return json.loads(payload.decode("utf-8"))


class StripeConnectTest(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, ENV)
        self.env.start()
        self.db = FakeDatabase()
        self.gateway = FakeGateway()
        self.service = StripeConnectService(
            self.db,
            gateway_factory=lambda _secret: self.gateway,
            clock=lambda: NOW,
        )
        self.account = {
            "account_id": "acct_stockman_1",
            "owner_user_id": "owner_1",
            "country_code": "FR",
            "currency": "EUR",
            "ecommerce_slug": "boutique-test",
            "ecommerce_site_name": "Boutique Test",
            "ecommerce_contact_email": "contact@example.fr",
            "ecommerce_enabled": True,
            "plan": "starter",
        }
        self.owner = {"user_id": "owner_1", "email": "owner@example.fr", "name": "Propriétaire", "role": "shopkeeper"}
        run(self.db.business_accounts.insert_one(dict(self.account)))
        run(self.db.users.insert_one(dict(self.owner)))
        run(self.service.ensure_indexes())
        created = ecommerce_payment.new_payment("stripe")
        self.order_token = created["token"]
        self.order = {
            "order_id": "eord_123456789abc",
            "order_number": "WEB-TEST-1",
            "site_slug": "boutique-test",
            "user_id": "owner_1",
            "account_id": "acct_stockman_1",
            "store_id": "store_1",
            "status": "pending",
            "total_amount": 42.50,
            "delivery_fee": 0,
            "amount_due": 42.50,
            "currency": "EUR",
            "customer_email": "client@example.fr",
            "payment": created["payment"],
            "created_at": NOW,
            "updated_at": NOW,
        }
        run(self.db.ecommerce_orders.insert_one(dict(self.order)))

    def tearDown(self):
        self.env.stop()

    def stored_account(self):
        return run(self.db.business_accounts.find_one({"account_id": "acct_stockman_1"}, {"_id": 0}))

    def stored_order(self):
        return run(self.db.ecommerce_orders.find_one({"order_id": self.order["order_id"]}, {"_id": 0}))

    def connect_active(self):
        self.gateway.account_status = "active"
        return run(self.service.create_or_resume_account(self.account, self.owner))

    def checkout(self):
        self.connect_active()
        account = self.stored_account()
        order = self.stored_order()
        return run(self.service.create_checkout(slug="boutique-test", order=order, account_doc=account))

    def paid_event(self, event_id="evt_paid_1", amount=4250, session_id="cs_test_1", payment_intent="pi_test_1"):
        attempt = run(self.db.stripe_connect_payments.find_one({"checkout_session_id": session_id}, {"_id": 0}))
        return {
            "id": event_id,
            "type": "checkout.session.completed",
            "livemode": False,
            "account": "acct_test_stockman",
            "data": {
                "object": {
                    "id": session_id,
                    "mode": "payment",
                    "payment_status": "paid",
                    "amount_total": amount,
                    "currency": "eur",
                    "payment_intent": payment_intent,
                    "livemode": False,
                    "metadata": {
                        "stockman_order_id": self.order["order_id"],
                        "stockman_account_id": "acct_stockman_1",
                        "stockman_attempt_id": attempt["attempt_id"],
                    },
                }
            },
        }

    def send_event(self, event, *, scope="connected", confirm=None, notify=None):
        secret = ENV["STRIPE_CONNECT_WEBHOOK_SECRET"] if scope == "connected" else ENV["STRIPE_CONNECT_PLATFORM_WEBHOOK_SECRET"]
        return run(
            self.service.handle_webhook(
                scope=scope,
                payload=json.dumps(event).encode("utf-8"),
                signature=f"valid-{secret}",
                confirm_paid_cb=confirm,
                notify_cb=notify,
            )
        )

    def test_amount_conversion_uses_decimal(self):
        self.assertEqual(amount_to_minor("42.505"), 4251)
        self.assertEqual(amount_to_minor(0.01), 1)
        for invalid in (0, -1, "abc", None):
            with self.assertRaises(StripeConnectError):
                amount_to_minor(invalid)

    def test_account_creation_is_express_stripe_fees_and_idempotent(self):
        doc = run(self.service.create_or_resume_account(self.account, self.owner))
        self.assertEqual(doc["stripe_account_id"], "acct_test_stockman")
        self.assertEqual(doc["card_payments_status"], "pending")
        params, key = self.gateway.create_account_calls[0]
        self.assertEqual(params["dashboard"], "express")
        self.assertEqual(params["identity"], {"country": "fr"})
        self.assertEqual(params["configuration"]["merchant"]["capabilities"]["card_payments"], {"requested": True})
        self.assertEqual(params["defaults"]["responsibilities"], {"fees_collector": "stripe", "losses_collector": "stripe"})
        self.assertTrue(key.startswith("stockman-connect-"))
        run(self.service.create_or_resume_account(self.account, self.owner))
        self.assertEqual(len(self.gateway.create_account_calls), 1)
        status = run(self.service.status(self.account))
        self.assertEqual(status["reason_code"], "onboarding_incomplete")
        self.assertFalse(status["card_available"])
        self.assertNotIn("acct_test_stockman", str(status))

        self.gateway.account_status = "active"
        status = run(self.service.status(self.account, refresh=True))
        self.assertEqual(status["reason_code"], "active")
        self.assertTrue(status["card_available"])
        self.assertTrue(self.stored_account()["ecommerce_stripe_charges_enabled"])
        self.assertTrue(self.stored_account()["ecommerce_stripe_enabled"])

    def test_onboarding_and_dashboard_links(self):
        onboarding = run(self.service.onboarding_link(self.account, self.owner))
        self.assertTrue(onboarding["url"].startswith("https://connect.stripe.com/"))
        params = self.gateway.account_link_calls[-1]
        self.assertEqual(params["use_case"]["type"], "account_onboarding")
        self.assertEqual(params["use_case"]["account_onboarding"]["collection_options"]["fields"], "eventually_due")
        dashboard = run(self.service.dashboard_link(self.account))
        self.assertTrue(dashboard["url"].startswith("https://"))
        self.assertEqual(self.gateway.account_link_calls[-1]["use_case"]["type"], "account_dashboard")

    def test_eligibility_and_platform_switch(self):
        senegal = {**self.account, "country_code": "SN", "currency": "XOF"}
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.create_or_resume_account(senegal, self.owner))
        self.assertEqual(refused.exception.code, "country_currency_not_eligible")
        with patch.dict(os.environ, {"STRIPE_CONNECT_ENABLED": "false"}):
            self.assertEqual(run(self.service.status(self.account))["reason_code"], "platform_disabled")
            with self.assertRaises(StripeConnectError):
                run(self.service.create_or_resume_account(self.account, self.owner))
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": ""}):
            self.assertEqual(run(self.service.status(self.account))["reason_code"], "not_configured")

    def test_checkout_is_direct_card_only_without_commission_and_reused(self):
        first = self.checkout()
        second = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()
            )
        )
        self.assertEqual(first["session_id"], second["session_id"])
        self.assertTrue(second["reused"])
        self.assertEqual(len(self.gateway.checkout_calls), 1)
        params, stripe_account_id, _key = self.gateway.checkout_calls[0]
        self.assertEqual(stripe_account_id, "acct_test_stockman")
        self.assertEqual(params["allowed_payment_method_types"], ["card"])
        self.assertEqual(params["line_items"][0]["price_data"]["unit_amount"], 4250)
        serialized = json.dumps(params)
        for forbidden in ("application_fee_amount", "transfer_data", "on_behalf_of"):
            self.assertNotIn(forbidden, serialized)
        self.assertNotIn("payment_method_types", params)
        self.assertNotIn(self.order_token, serialized)

    def test_expired_checkout_is_replaced(self):
        first = self.checkout()
        run(
            self.db.stripe_connect_payments.update_one(
                {"checkout_session_id": first["session_id"]},
                {"$set": {"expires_at": NOW - timedelta(minutes=1)}},
            )
        )
        second = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()
            )
        )
        self.assertNotEqual(first["session_id"], second["session_id"])
        self.assertEqual(self.gateway.expire_calls[0][0], first["session_id"])

    def test_paid_webhook_confirms_once_and_replay_is_idempotent(self):
        self.checkout()
        confirmations = []

        async def confirm(order):
            confirmations.append(order["order_id"])
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")
            await self.db.ecommerce_orders.update_one(
                {"order_id": order["order_id"]}, {"$set": {"status": "confirmed"}}
            )

        event = self.paid_event()
        result = self.send_event(event, confirm=confirm)
        self.assertTrue(result["paid"])
        self.assertEqual(self.stored_order()["payment"]["status"], "paid")
        self.assertEqual(self.stored_order()["status"], "confirmed")
        replay = self.send_event(event, confirm=confirm)
        self.assertTrue(replay["idempotent"])
        self.assertEqual(len(confirmations), 1)

    def test_failed_confirmation_can_be_retried_by_same_event(self):
        self.checkout()
        attempts = {"count": 0}

        async def confirm(order):
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise RuntimeError("stock temporairement indisponible")
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        event = self.paid_event()
        with self.assertRaises(RuntimeError):
            self.send_event(event, confirm=confirm)
        stored_event = run(self.db.stripe_webhook_events.find_one({"event_id": event["id"]}, {"_id": 0}))
        self.assertEqual(stored_event["status"], "failed")
        result = self.send_event(event, confirm=confirm)
        self.assertTrue(result["paid"])
        self.assertEqual(attempts["count"], 2)
        self.assertEqual(self.stored_order()["payment"]["status"], "paid")

    def test_paid_webhook_rejects_amount_mismatch(self):
        self.checkout()
        with self.assertRaises(StripeConnectError) as refused:
            self.send_event(self.paid_event(amount=4200))
        self.assertEqual(refused.exception.code, "stripe_payment_mismatch")
        self.assertEqual(self.stored_order()["payment"]["status"], "awaiting")

    def test_duplicate_distinct_payment_is_refunded_automatically(self):
        self.checkout()

        async def confirm(order):
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        self.send_event(self.paid_event(), confirm=confirm)
        # Deuxième session distincte, comme si deux onglets avaient contourné la réservation.
        run(
            self.db.stripe_connect_payments.insert_one(
                {
                    "attempt_id": "scpay_duplicate",
                    "order_id": self.order["order_id"],
                    "account_id": "acct_stockman_1",
                    "owner_user_id": "owner_1",
                    "stripe_account_id": "acct_test_stockman",
                    "amount_minor": 4250,
                    "currency": "EUR",
                    "status": "open",
                    "checkout_session_id": "cs_test_duplicate",
                    "created_at": NOW,
                    "updated_at": NOW,
                }
            )
        )
        result = self.send_event(
            self.paid_event(
                event_id="evt_duplicate",
                session_id="cs_test_duplicate",
                payment_intent="pi_test_duplicate",
            ),
            confirm=confirm,
        )
        self.assertTrue(result["unexpected_payment_refunded"])
        self.assertEqual(self.gateway.refund_calls[-1][0]["payment_intent"], "pi_test_duplicate")
        self.assertEqual(self.gateway.refund_calls[-1][0]["reason"], "duplicate")

    def paid_order_for_refund(self):
        self.checkout()

        async def confirm(order):
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        self.send_event(self.paid_event(), confirm=confirm)
        return self.stored_order()

    def test_partial_then_remaining_refund_and_idempotency(self):
        order = self.paid_order_for_refund()
        first = run(
            self.service.refund_order(
                order=order,
                account_doc=self.stored_account(),
                amount_minor=1250,
                idempotency_key="refund-key-1",
                actor_id="owner_1",
            )
        )
        self.assertEqual(first["order"]["payment"]["refund_status"], "partial")
        self.assertEqual(first["order"]["payment"]["status"], "paid")
        replay = run(
            self.service.refund_order(
                order=self.stored_order(),
                account_doc=self.stored_account(),
                amount_minor=1250,
                idempotency_key="refund-key-1",
                actor_id="owner_1",
            )
        )
        self.assertTrue(replay["idempotent"])
        self.assertEqual(len(self.gateway.refund_calls), 1)
        second = run(
            self.service.refund_order(
                order=self.stored_order(),
                account_doc=self.stored_account(),
                amount_minor=None,
                idempotency_key="refund-key-2",
                actor_id="owner_1",
            )
        )
        self.assertEqual(second["refund"]["amount_minor"], 3000)
        self.assertEqual(second["order"]["payment"]["refund_status"], "full")
        with self.assertRaises(StripeConnectError):
            run(
                self.service.refund_order(
                    order=self.stored_order(),
                    account_doc=self.stored_account(),
                    amount_minor=1,
                    idempotency_key="refund-key-3",
                    actor_id="owner_1",
                )
            )

    def test_stale_refund_reservation_is_refused(self):
        order = self.paid_order_for_refund()
        stale_order = json.loads(json.dumps(order, default=str))
        run(
            self.service.refund_order(
                order=order,
                account_doc=self.stored_account(),
                amount_minor=1000,
                idempotency_key="refund-first",
                actor_id="owner_1",
            )
        )
        with self.assertRaises(StripeConnectError) as refused:
            run(
                self.service.refund_order(
                    order=stale_order,
                    account_doc=self.stored_account(),
                    amount_minor=1000,
                    idempotency_key="refund-stale",
                    actor_id="owner_1",
                )
            )
        self.assertEqual(refused.exception.code, "refund_changed")

    def test_failed_refund_rolls_back_reservation(self):
        order = self.paid_order_for_refund()
        self.gateway.refund_status = "failed"
        with self.assertRaises(StripeConnectError):
            run(
                self.service.refund_order(
                    order=order,
                    account_doc=self.stored_account(),
                    amount_minor=1000,
                    idempotency_key="refund-failed",
                    actor_id="owner_1",
                )
            )
        stored = self.stored_order()
        self.assertEqual(stored["payment"]["refunded_amount_minor"], 0)
        self.assertEqual(stored["payment"]["refund_status"], "none")

    def test_charge_refunded_dispute_and_payout_events(self):
        self.paid_order_for_refund()
        result = self.send_event(
            {
                "id": "evt_charge_refunded",
                "type": "charge.refunded",
                "livemode": False,
                "account": "acct_test_stockman",
                "data": {"object": {"id": "ch_test_1", "payment_intent": "pi_test_1", "amount_refunded": 2000}},
            }
        )
        self.assertEqual(result["refund_status"], "partial")
        result = self.send_event(
            {
                "id": "evt_dispute",
                "type": "charge.dispute.created",
                "livemode": False,
                "account": "acct_test_stockman",
                "data": {
                    "object": {
                        "id": "dp_test_1",
                        "payment_intent": "pi_test_1",
                        "charge": "ch_test_1",
                        "amount": 4250,
                        "status": "needs_response",
                        "reason": "fraudulent",
                    }
                },
            }
        )
        self.assertEqual(result["dispute_status"], "needs_response")
        self.assertEqual(self.stored_order()["payment"]["dispute_status"], "needs_response")
        result = self.send_event(
            {
                "id": "evt_payout_failed",
                "type": "payout.failed",
                "livemode": False,
                "account": "acct_test_stockman",
                "data": {"object": {"id": "po_test_1", "failure_code": "account_closed"}},
            }
        )
        self.assertTrue(result["payout_failed"])

    def test_platform_account_event_resynchronizes(self):
        run(self.service.create_or_resume_account(self.account, self.owner))
        self.gateway.account_status = "active"
        result = self.send_event(
            {
                "id": "evt_account_updated",
                "type": "v2.core.account[configuration.merchant].capability_status_updated",
                "related_object": {"id": "acct_test_stockman", "type": "v2.core.account"},
                "data": {},
            },
            scope="platform",
        )
        self.assertTrue(result["account_synced"])
        self.assertEqual(result["card_payments_status"], "active")
        self.assertTrue(self.stored_account()["ecommerce_stripe_charges_enabled"])

    def test_webhook_fails_closed_without_secret_or_signature(self):
        with patch.dict(os.environ, {"STRIPE_CONNECT_WEBHOOK_SECRET": ""}):
            with self.assertRaises(StripeConnectError) as refused:
                run(
                    self.service.handle_webhook(
                        scope="connected", payload=b"{}", signature="valid-whsec_connected"
                    )
                )
            self.assertEqual(refused.exception.code, "webhook_secret_missing")
        with self.assertRaises(StripeConnectError):
            run(self.service.handle_webhook(scope="connected", payload=b"{}", signature="wrong"))


class StripeConnectRoutesTest(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, ENV)
        self.env.start()
        self.db = FakeDatabase()
        self.gateway = FakeGateway()
        self.gateway.account_status = "active"
        self.service = StripeConnectService(self.db, gateway_factory=lambda _secret: self.gateway, clock=lambda: NOW)
        self.account = {
            "account_id": "acct_stockman_1",
            "owner_user_id": "owner_1",
            "country_code": "FR",
            "currency": "EUR",
            "ecommerce_slug": "boutique-test",
            "ecommerce_site_name": "Boutique Test",
            "ecommerce_enabled": True,
            "plan": "starter",
        }
        self.owner = {"user_id": "owner_1", "email": "owner@example.fr", "name": "Propriétaire", "role": "shopkeeper"}
        run(self.db.business_accounts.insert_one(dict(self.account)))
        run(self.db.users.insert_one(dict(self.owner)))
        run(self.service.ensure_indexes())
        created = ecommerce_payment.new_payment("stripe")
        self.order_token = created["token"]
        self.order = {
            "order_id": "eord_123456789abc",
            "order_number": "WEB-TEST-1",
            "site_slug": "boutique-test",
            "user_id": "owner_1",
            "account_id": "acct_stockman_1",
            "status": "pending",
            "amount_due": 42.50,
            "currency": "EUR",
            "payment": created["payment"],
        }
        run(self.db.ecommerce_orders.insert_one(dict(self.order)))
        self.users = {
            "owner": SimpleNamespace(user_id="owner_1", parent_user_id=None, role="shopkeeper", account_roles=["org_admin", "billing_admin"], is_demo=False),
            "org": SimpleNamespace(user_id="staff_1", parent_user_id="owner_1", role="staff", account_roles=["org_admin"], is_demo=False),
            "billing": SimpleNamespace(user_id="billing_1", parent_user_id="owner_1", role="staff", account_roles=["billing_admin"], is_demo=False),
            "supplier": SimpleNamespace(user_id="supplier_1", parent_user_id=None, role="supplier", account_roles=[], is_demo=False),
            "demo": SimpleNamespace(user_id="owner_1", parent_user_id=None, role="shopkeeper", account_roles=["org_admin"], is_demo=True),
        }

        from fastapi import Request

        async def require_auth(request: Request):
            return self.users[request.headers.get("x-test-user", "owner")]

        async def ensure_account(owner_doc):
            return await self.db.business_accounts.find_one({"owner_user_id": owner_doc["user_id"]}, {"_id": 0})

        async def confirm(order):
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        app = FastAPI()
        app.include_router(
            create_stripe_connect_router(
                db=self.db,
                require_auth=require_auth,
                get_owner_id=lambda user: user.parent_user_id or user.user_id,
                ensure_business_account_for_user_doc=ensure_account,
                ecommerce_payment_service=EcommercePaymentService(self.db, clock=lambda: NOW),
                confirm_paid_cb=confirm,
                service=self.service,
            )
        )
        self.client = TestClient(app)

    def tearDown(self):
        self.env.stop()

    def test_routes_are_open_to_starter_but_money_access_is_restricted(self):
        headers = {"x-test-user": "org"}
        response = self.client.get("/api/ecommerce/stripe-connect/status", headers=headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store, max-age=0")
        response = self.client.post("/api/ecommerce/stripe-connect/onboarding-link", headers=headers)
        self.assertEqual(response.status_code, 200)
        response = self.client.post("/api/ecommerce/stripe-connect/dashboard-link", headers=headers)
        self.assertEqual(response.status_code, 403)
        response = self.client.post(
            "/api/ecommerce/stripe-connect/dashboard-link", headers={"x-test-user": "billing"}
        )
        self.assertEqual(response.status_code, 200)
        for user in ("supplier", "demo"):
            response = self.client.get(
                "/api/ecommerce/stripe-connect/status", headers={"x-test-user": user}
            )
            self.assertEqual(response.status_code, 403)

    def test_public_checkout_requires_order_token_header(self):
        self.client.post("/api/ecommerce/stripe-connect/onboarding-link", headers={"x-test-user": "owner"})
        url = "/api/public/ecommerce/boutique-test/orders/eord_123456789abc/stripe-checkout"
        response = self.client.post(url, headers={"x-order-token": "wrong"})
        self.assertEqual(response.status_code, 404)
        response = self.client.post(url, headers={"x-order-token": self.order_token})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["url"].startswith("https://checkout.stripe.com/"))


if __name__ == "__main__":
    unittest.main()
