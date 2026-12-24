import asyncio
import copy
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

import admin_access  # noqa: E402
import admin_ops  # noqa: E402
import ecommerce_payment  # noqa: E402
from ecommerce_payment import EcommercePaymentService  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from routes.stripe_connect import create_stripe_connect_admin_router, create_stripe_connect_router  # noqa: E402
from services.stripe_connect_service import (  # noqa: E402
    PAYMENT_METHOD_LABELS,
    StripeConnectError,
    StripeConnectService,
    amount_to_minor,
    payment_method_group,
)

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
        self.account_country = "fr"
        self.livemode = False
        self.pm_config_list_calls = []
        self.pm_config_update_calls = []
        self.payment_method_configurations = self._pm_configurations()

    @staticmethod
    def _pm_entry(*, available, value, overridable=True, preference="none"):
        return {
            "available": available,
            "display_preference": {"overridable": overridable, "preference": preference, "value": value},
        }

    @classmethod
    def _pm_configurations(cls):
        entry = cls._pm_entry
        return [
            # Configuration inactive et par défaut : ne doit jamais être choisie.
            {"id": "pmc_inactive", "object": "payment_method_configuration", "active": False,
             "is_default": True, "card": entry(available=False, value="off")},
            # Configuration active mais pas par défaut.
            {"id": "pmc_secondary", "object": "payment_method_configuration", "active": True,
             "is_default": False, "card": entry(available=True, value="on")},
            # Configuration enfant par défaut du compte connecté.
            {
                "id": "pmc_default", "object": "payment_method_configuration", "active": True,
                "is_default": True, "parent": "pmc_parent", "livemode": False,
                "card": entry(available=True, value="on"),
                "cartes_bancaires": entry(available=True, value="on"),
                "apple_pay": entry(available=True, value="on"),
                "revolut_pay": entry(available=True, value="on"),
                "bancontact": entry(available=True, value="on"),
                "ideal": entry(available=True, value="on"),
                # Réglé par la plateforme : le commerçant ne peut pas le couper.
                "link": entry(available=True, value="on", overridable=False),
                "sepa_debit": entry(available=False, value="off"),
                "klarna": entry(available=False, value="off"),
                # Moyen inconnu de Stockman, activé par défaut : doit rester visible et coupable.
                "xyz_pay": entry(available=True, value="on"),
                "paypal": None,
            },
        ]

    async def list_payment_method_configurations(self, *, stripe_account_id):
        self.pm_config_list_calls.append(stripe_account_id)
        return {"object": "list", "data": copy.deepcopy(self.payment_method_configurations)}

    async def update_payment_method_configuration(self, configuration_id, params, *, stripe_account_id):
        self.pm_config_update_calls.append((configuration_id, copy.deepcopy(params), stripe_account_id))
        for configuration in self.payment_method_configurations:
            if configuration["id"] == configuration_id:
                for method, change in params.items():
                    preference = change["display_preference"]["preference"]
                    current = configuration[method]["display_preference"]
                    current["preference"] = preference
                    current["value"] = preference
                    # Klarna reste indisponible dans ce faux compte (capacité non active).
                    configuration[method]["available"] = preference == "on" and method != "klarna"
                return copy.deepcopy(configuration)
        raise AssertionError(configuration_id)

    def account_payload(self):
        entries = []
        if self.account_status != "active":
            entries = [{"minimum_deadline": {"status": "currently_due"}}]
        return {
            "id": "acct_test_stockman",
            "livemode": self.livemode,
            "dashboard": "express",
            "identity": {"country": self.account_country},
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
        self.account_country = params["identity"]["country"]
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
            "livemode": self.livemode,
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
        # Plateforme française : ces champs exigeraient un account token côté
        # client ; l'inscription hébergée Stripe les collecte directement.
        for field in ("contact_email", "display_name", "contact_phone", "account_token"):
            self.assertNotIn(field, params)
        self.assertTrue(key.startswith("stockman-connect-"))
        run(self.service.create_or_resume_account(self.account, self.owner))
        self.assertEqual(len(self.gateway.create_account_calls), 1)
        status = run(self.service.status(self.account))
        self.assertEqual(status["reason_code"], "onboarding_incomplete")
        self.assertFalse(status["stripe_available"])
        self.assertEqual(status["card_available"], status["stripe_available"])
        self.assertEqual(status["country"], "FR")
        # Le compte existe : l'écran des moyens est déjà utilisable.
        self.assertTrue(status["payment_methods_available"])
        self.assertNotIn("acct_test_stockman", str(status))

        self.gateway.account_status = "active"
        status = run(self.service.status(self.account, refresh=True))
        self.assertEqual(status["reason_code"], "active")
        self.assertTrue(status["stripe_available"])
        self.assertTrue(status["card_available"])
        self.assertTrue(self.stored_account()["ecommerce_stripe_charges_enabled"])
        self.assertTrue(self.stored_account()["ecommerce_stripe_enabled"])

    def test_creation_retry_after_account_token_refusal_rotates_idempotency_key(self):
        # Boutique dont la première tentative a été refusée par Stripe
        # (account_token_required) : la reprise repart sans les champs
        # d'identité et avec une nouvelle clé d'idempotence.
        run(self.db.stripe_connect_accounts.insert_one({
            "account_id": "acct_stockman_1",
            "owner_user_id": "owner_1",
            "stripe_account_id": None,
            "country": "FR",
            "currency": "EUR",
            "livemode": False,
            "test_pilot": False,
            "enabled": True,
            "charges_enabled": False,
            "payouts_enabled": False,
            "card_payments_status": "not_connected",
            "onboarding_status": "creation_failed",
            "creation_error_code": "stripe_account_token_required",
            "requirements_action_required": True,
            "requirements_summary": {},
            "creation_idempotency_key": "stockman-connect-ancienne-cle",
            "created_at": NOW,
            "updated_at": NOW,
        }))
        doc = run(self.service.create_or_resume_account(self.account, self.owner))
        self.assertEqual(doc["stripe_account_id"], "acct_test_stockman")
        params, key = self.gateway.create_account_calls[0]
        self.assertNotEqual(key, "stockman-connect-ancienne-cle")
        self.assertNotIn("contact_email", params)
        self.assertNotIn("display_name", params)

    def test_onboarding_and_dashboard_links(self):
        # Départ web : retour à la racine réelle de l'application connectée,
        # jamais /settings (aucune route web, 404 constaté le 19 déc. 2026).
        onboarding = run(self.service.onboarding_link(self.account, self.owner))
        self.assertTrue(onboarding["url"].startswith("https://connect.stripe.com/"))
        params = self.gateway.account_link_calls[-1]
        self.assertEqual(params["use_case"]["type"], "account_onboarding")
        self.assertEqual(params["use_case"]["account_onboarding"]["collection_options"]["fields"], "eventually_due")
        self.assertEqual(
            params["use_case"]["account_onboarding"]["return_url"],
            "https://app.stockman.pro/?stripe_connect=return",
        )
        self.assertEqual(
            params["use_case"]["account_onboarding"]["refresh_url"],
            "https://app.stockman.pro/?stripe_connect=refresh",
        )
        dashboard = run(self.service.dashboard_link(self.account, origin="web"))
        self.assertTrue(dashboard["url"].startswith("https://"))
        # Lien demandé pour le compte connecté de la boutique, jamais la plateforme.
        self.assertEqual(self.gateway.account_link_calls[-1]["account"], "acct_test_stockman")
        self.assertEqual(dashboard["status"]["shop_name"], "Boutique Test")
        self.assertEqual(self.gateway.account_link_calls[-1]["use_case"]["type"], "account_dashboard")
        self.assertEqual(
            self.gateway.account_link_calls[-1]["use_case"]["account_dashboard"]["refresh_url"],
            "https://app.stockman.pro/?stripe_connect=dashboard_refresh",
        )

        # Départ mobile : retour dans l'application par le lien profond signé,
        # sur Réglages → Boutique en ligne, pour les trois retours Stripe.
        signed = []
        self.service.signed_link_builder = lambda deeplink, purpose: (
            signed.append((deeplink, purpose))
            or f"https://app.stockman.pro/api/open-app?t=signed-{purpose}"
        )
        run(self.service.onboarding_link(self.account, self.owner, origin="mobile"))
        params = self.gateway.account_link_calls[-1]["use_case"]["account_onboarding"]
        self.assertEqual(params["return_url"], "https://app.stockman.pro/api/open-app?t=signed-stripe_connect_return")
        self.assertEqual(params["refresh_url"], "https://app.stockman.pro/api/open-app?t=signed-stripe_connect_refresh")
        run(self.service.dashboard_link(self.account, origin="mobile"))
        self.assertEqual(
            self.gateway.account_link_calls[-1]["use_case"]["account_dashboard"]["refresh_url"],
            "https://app.stockman.pro/api/open-app?t=signed-stripe_connect_dashboard_refresh",
        )
        self.assertEqual(signed, [
            ("stockman:///settings?section=storeEcommerce&stripe_connect=return", "stripe_connect_return"),
            ("stockman:///settings?section=storeEcommerce&stripe_connect=refresh", "stripe_connect_refresh"),
            ("stockman:///settings?section=storeEcommerce&stripe_connect=dashboard_refresh", "stripe_connect_dashboard_refresh"),
        ])
        for call in self.gateway.account_link_calls:
            self.assertNotIn("/settings?", str(call))

        # Origine fermée : jamais d'URL libre fournie par le client.
        with self.assertRaises(StripeConnectError):
            run(self.service.dashboard_link(self.account, origin="https://example.com"))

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

    def test_checkout_is_direct_dynamic_methods_without_commission_and_reused(self):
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
        # Moyens dynamiques : aucune liste figée, ce sont les réglages du commerçant qui décident.
        self.assertNotIn("allowed_payment_method_types", params)
        self.assertNotIn("payment_method_types", params)
        self.assertNotIn("payment_method_configuration", params)
        # Politique plateforme par défaut : rien n'est exclu du Checkout.
        self.assertNotIn("excluded_payment_method_types", params)
        self.assertNotIn("wallet_options", params)
        self.assertEqual(params["locale"], "auto")
        self.assertEqual(params["line_items"][0]["price_data"]["unit_amount"], 4250)
        serialized = json.dumps(params)
        for forbidden in ("application_fee_amount", "transfer_data", "on_behalf_of"):
            self.assertNotIn(forbidden, serialized)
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
                "data": {"object": {"id": "ch_test_1", "payment_intent": "pi_test_1", "amount_refunded": 2000,
                                    "payment_method_details": {"type": "ideal"}}},
            }
        )
        self.assertEqual(result["refund_status"], "partial")
        self.assertEqual(self.stored_order()["payment"]["method_type"], "ideal")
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

    def test_eurozone_account_uses_shop_country_and_locale(self):
        for country, locale in (
            ("BE", "fr-FR"), ("LU", "fr-FR"), ("NL", "nl-NL"), ("DE", "de-DE"),
            ("AT", "de-AT"), ("ES", "es-ES"), ("IT", "it-IT"), ("PT", "pt-PT"),
            ("IE", "en-IE"), ("GR", "en"), ("BG", "en"),
        ):
            db = FakeDatabase()
            gateway = FakeGateway()
            service = StripeConnectService(db, gateway_factory=lambda _secret: gateway, clock=lambda: NOW)
            account = {**self.account, "country_code": country}
            run(db.business_accounts.insert_one(dict(account)))
            doc = run(service.create_or_resume_account(account, self.owner))
            params, _key = gateway.create_account_calls[0]
            self.assertEqual(params["identity"], {"country": country.lower()}, country)
            self.assertEqual(params["defaults"]["locales"], [locale], country)
            self.assertEqual(params["defaults"]["currency"], "eur")
            self.assertEqual(doc["country"], country)
            self.assertEqual(service.status_view(account, doc)["country"], country)

    def test_payment_methods_come_from_the_default_child_configuration(self):
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.payment_methods(self.account))
        self.assertEqual(refused.exception.code, "not_connected")
        self.connect_active()
        view = run(self.service.payment_methods(self.stored_account()))
        self.assertEqual(self.gateway.pm_config_list_calls, ["acct_test_stockman"])
        self.assertEqual(view["configuration_id"], "pmc_default")
        self.assertTrue(view["is_default"])
        self.assertEqual(
            [method["id"] for method in view["methods"]],
            ["card", "cartes_bancaires", "apple_pay", "link", "revolut_pay",
             "bancontact", "ideal", "sepa_debit", "klarna", "xyz_pay"],
        )
        by_id = {method["id"]: method for method in view["methods"]}
        self.assertEqual(by_id["card"]["label"], "Carte bancaire (Visa, Mastercard…)")
        self.assertEqual(by_id["cartes_bancaires"]["label"], "Cartes Bancaires (réseau CB français)")
        self.assertEqual(by_id["ideal"]["label"], "iDEAL | Wero")
        # Regroupement commerçant, boutique en France : essentiels visibles,
        # moyens locaux des autres pays repliés avec leur pays.
        self.assertEqual(by_id["card"]["group"], "essentials")
        self.assertEqual(by_id["cartes_bancaires"]["group"], "essentials")
        self.assertEqual(by_id["cartes_bancaires"]["country"], "FR")
        self.assertEqual(by_id["apple_pay"]["group"], "essentials")
        self.assertEqual(by_id["klarna"]["group"], "deferred")
        self.assertEqual(by_id["sepa_debit"]["group"], "bank")
        self.assertEqual((by_id["bancontact"]["group"], by_id["bancontact"]["country"]), ("local", "BE"))
        self.assertEqual((by_id["ideal"]["group"], by_id["ideal"]["country"]), ("local", "NL"))
        self.assertEqual(by_id["xyz_pay"]["group"], "other")
        # Le moyen local du pays de la boutique rejoint les essentiels.
        self.assertEqual(payment_method_group("bancontact", "BE"), "essentials")
        self.assertEqual(payment_method_group("cartes_bancaires", "BE"), "local")
        self.assertEqual(by_id["xyz_pay"]["label"], "xyz_pay")
        self.assertTrue(by_id["bancontact"]["enabled"])
        self.assertTrue(by_id["bancontact"]["available"])
        self.assertTrue(by_id["card"]["platform_enabled"])
        # Moyen inconnu de Stockman : non géré par la politique plateforme.
        self.assertTrue(by_id["xyz_pay"]["platform_enabled"])
        self.assertFalse(by_id["link"]["overridable"])
        self.assertFalse(by_id["sepa_debit"]["enabled"])
        self.assertIn("différée", by_id["sepa_debit"]["warning"])
        self.assertIn("plus cher", by_id["klarna"]["warning"])
        self.assertIsNone(by_id["card"]["warning"])

    def test_merchant_can_toggle_payment_methods(self):
        self.connect_active()
        account = self.stored_account()
        view = run(self.service.set_payment_method(account, "bancontact", False))
        self.assertEqual(
            self.gateway.pm_config_update_calls[-1],
            ("pmc_default", {"bancontact": {"display_preference": {"preference": "off"}}}, "acct_test_stockman"),
        )
        bancontact = next(m for m in view["methods"] if m["id"] == "bancontact")
        self.assertFalse(bancontact["enabled"])
        self.assertEqual(bancontact["preference"], "off")
        # Même choix répété : aucun nouvel appel Stripe.
        calls = len(self.gateway.pm_config_update_calls)
        run(self.service.set_payment_method(account, "bancontact", False))
        self.assertEqual(len(self.gateway.pm_config_update_calls), calls)
        view = run(self.service.set_payment_method(account, "sepa_debit", True))
        sepa = next(m for m in view["methods"] if m["id"] == "sepa_debit")
        self.assertTrue(sepa["enabled"])
        self.assertTrue(sepa["available"])
        view = run(self.service.set_payment_method(account, "klarna", True))
        klarna = next(m for m in view["methods"] if m["id"] == "klarna")
        self.assertTrue(klarna["enabled"])
        # Activé par le commerçant, mais capacité Stripe pas encore active.
        self.assertFalse(klarna["available"])
        view = run(self.service.set_payment_method(account, "xyz_pay", False))
        self.assertFalse(next(m for m in view["methods"] if m["id"] == "xyz_pay")["enabled"])

    def test_payment_method_refusals(self):
        self.connect_active()
        account = self.stored_account()
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_payment_method(account, "link", False))
        self.assertEqual((refused.exception.status_code, refused.exception.code), (409, "payment_method_not_overridable"))
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_payment_method(account, "paypal", True))
        self.assertEqual(refused.exception.status_code, 404)
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_payment_method(account, "Card!", True))
        self.assertEqual(refused.exception.status_code, 422)
        self.assertEqual(self.gateway.pm_config_update_calls, [])
        # Dernier moyen activé : impossible de le couper.
        self.gateway.payment_method_configurations = [{
            "id": "pmc_only_card", "active": True, "is_default": True,
            "card": FakeGateway._pm_entry(available=True, value="on"),
        }]
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_payment_method(account, "card", False))
        self.assertEqual(refused.exception.code, "last_payment_method")
        # Aucune configuration active chez Stripe.
        self.gateway.payment_method_configurations = [
            {"id": "pmc_off", "active": False, "is_default": True,
             "card": FakeGateway._pm_entry(available=False, value="off")}
        ]
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.payment_methods(account))
        self.assertEqual(refused.exception.code, "payment_method_configuration_missing")
        with patch.dict(os.environ, {"STRIPE_CONNECT_ENABLED": "false"}):
            with self.assertRaises(StripeConnectError) as refused:
                run(self.service.payment_methods(account))
            self.assertEqual(refused.exception.code, "platform_disabled")

    def test_platform_methods_default_to_all_enabled(self):
        view = run(self.service.platform_methods_admin_view())
        self.assertEqual([method["id"] for method in view["methods"]], list(PAYMENT_METHOD_LABELS))
        self.assertTrue(all(method["enabled"] for method in view["methods"]))
        self.assertEqual(view["platform_methods"], {method: True for method in PAYMENT_METHOD_LABELS})
        self.assertIsNone(view["updated_at"])
        self.assertIsNone(view["updated_by"])
        by_id = {method["id"]: method for method in view["methods"]}
        self.assertEqual(by_id["card"]["label"], "Carte bancaire (Visa, Mastercard…)")
        self.assertIn("différée", by_id["sepa_debit"]["warning"])
        # La lecture ne crée aucun réglage : le défaut vaut « tout activé ».
        self.assertIsNone(run(self.db.app_settings.find_one({"key": "global"}, {"_id": 0})))
        self.assertEqual(
            run(self.service.platform_methods_policy()),
            {method: True for method in PAYMENT_METHOD_LABELS},
        )

    def test_admin_can_toggle_platform_method(self):
        view = run(self.service.set_platform_method("bancontact", False, "superadmin_1"))
        by_id = {method["id"]: method for method in view["methods"]}
        self.assertFalse(by_id["bancontact"]["enabled"])
        self.assertFalse(view["platform_methods"]["bancontact"])
        self.assertTrue(view["platform_methods"]["card"])
        self.assertEqual(view["updated_by"], "superadmin_1")
        self.assertEqual(view["updated_at"], NOW.isoformat())
        stored = run(self.db.app_settings.find_one({"key": "global"}, {"_id": 0}))
        self.assertEqual(stored["stripe_connect"]["platform_methods"], {"bancontact": False})
        self.assertEqual(stored["stripe_connect"]["updated_by"], "superadmin_1")
        # Même choix répété : idempotent, l'auteur du réglage ne change pas.
        view = run(self.service.set_platform_method("bancontact", False, "superadmin_2"))
        self.assertEqual(view["updated_by"], "superadmin_1")
        # Réactivation, auteur passé en objet utilisateur.
        view = run(
            self.service.set_platform_method(
                "bancontact", True, SimpleNamespace(user_id="superadmin_2")
            )
        )
        self.assertTrue(view["platform_methods"]["bancontact"])
        self.assertEqual(view["updated_by"], "superadmin_2")
        for unknown in ("xyz_pay", "wave", "Card!"):
            with self.assertRaises(StripeConnectError) as refused:
                run(self.service.set_platform_method(unknown, False, "superadmin_1"))
            self.assertEqual(
                (refused.exception.status_code, refused.exception.code),
                (422, "payment_method_unknown"),
            )

    def test_admin_cannot_disable_last_platform_method(self):
        for method in PAYMENT_METHOD_LABELS:
            if method != "card":
                run(self.service.set_platform_method(method, False, "superadmin_1"))
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_platform_method("card", False, "superadmin_1"))
        self.assertEqual(
            (refused.exception.status_code, refused.exception.code),
            (409, "last_platform_payment_method"),
        )
        policy = run(self.service.platform_methods_policy())
        self.assertTrue(policy["card"])
        self.assertEqual(sum(policy.values()), 1)
        # Un autre moyen rouvert, la carte peut être coupée.
        run(self.service.set_platform_method("bancontact", True, "superadmin_1"))
        view = run(self.service.set_platform_method("card", False, "superadmin_1"))
        self.assertFalse(view["platform_methods"]["card"])

    def test_platform_disabled_method_is_locked_for_merchant(self):
        self.connect_active()
        account = self.stored_account()
        run(self.service.set_platform_method("bancontact", False, "superadmin_1"))
        run(self.service.set_platform_method("link", False, "superadmin_1"))
        view = run(self.service.payment_methods(account))
        by_id = {method["id"]: method for method in view["methods"]}
        for method in ("bancontact", "link"):
            self.assertFalse(by_id[method]["platform_enabled"], method)
            self.assertFalse(by_id[method]["enabled"], method)
            self.assertFalse(by_id[method]["available"], method)
            self.assertFalse(by_id[method]["overridable"], method)
        self.assertTrue(by_id["card"]["platform_enabled"])
        self.assertTrue(by_id["xyz_pay"]["platform_enabled"])
        self.assertTrue(by_id["xyz_pay"]["enabled"])
        # La préférence Stripe du commerçant n'est pas touchée par la coupure plateforme.
        default = next(
            item for item in self.gateway.payment_method_configurations if item["id"] == "pmc_default"
        )
        self.assertEqual(default["bancontact"]["display_preference"]["value"], "on")
        # Réactiver un moyen coupé par la plateforme est refusé, même Link (non modifiable
        # chez Stripe) : c'est le code plateforme qui doit ressortir.
        for method in ("bancontact", "link"):
            with self.assertRaises(StripeConnectError) as refused:
                run(self.service.set_payment_method(account, method, True))
            self.assertEqual(
                (refused.exception.status_code, refused.exception.code),
                (409, "payment_method_platform_disabled"),
                method,
            )
        # Couper reste toujours autorisé, sans appel Stripe.
        for method in ("bancontact", "link"):
            view = run(self.service.set_payment_method(account, method, False))
            self.assertFalse(next(m for m in view["methods"] if m["id"] == method)["enabled"])
        self.assertEqual(self.gateway.pm_config_update_calls, [])
        # La plateforme rouvre : la préférence du commerçant ressert telle quelle.
        run(self.service.set_platform_method("bancontact", True, "superadmin_1"))
        view = run(self.service.payment_methods(account))
        bancontact = next(m for m in view["methods"] if m["id"] == "bancontact")
        self.assertTrue(bancontact["platform_enabled"])
        self.assertTrue(bancontact["enabled"])
        self.assertTrue(bancontact["available"])

    def test_merchant_last_method_ignores_platform_disabled(self):
        self.connect_active()
        account = self.stored_account()
        self.gateway.payment_method_configurations = [{
            "id": "pmc_card_bancontact", "active": True, "is_default": True,
            "card": FakeGateway._pm_entry(available=True, value="on"),
            "bancontact": FakeGateway._pm_entry(available=True, value="on"),
        }]
        run(self.service.set_platform_method("bancontact", False, "superadmin_1"))
        # Bancontact est coupé par la plateforme : la carte est le dernier moyen effectif.
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.set_payment_method(account, "card", False))
        self.assertEqual(refused.exception.code, "last_payment_method")
        view = run(self.service.set_payment_method(account, "bancontact", False))
        self.assertFalse(next(m for m in view["methods"] if m["id"] == "bancontact")["enabled"])

    def test_checkout_excludes_platform_disabled_methods(self):
        for method in ("bancontact", "klarna", "link", "apple_pay", "google_pay"):
            run(self.service.set_platform_method(method, False, "superadmin_1"))
        first = self.checkout()
        params = self.gateway.checkout_calls[0][0]
        # Apple Pay, Google Pay et Link ne vont jamais dans excluded_payment_method_types.
        self.assertEqual(params["excluded_payment_method_types"], ["bancontact", "klarna"])
        self.assertEqual(params["wallet_options"], {"link": {"display": "never"}})
        attempt = run(
            self.db.stripe_connect_payments.find_one(
                {"checkout_session_id": first["session_id"]}, {"_id": 0}
            )
        )
        self.assertEqual(
            set(attempt["platform_excluded_payment_methods"]),
            {"bancontact", "klarna", "link", "apple_pay", "google_pay"},
        )
        # Politique inchangée : la session ouverte est réutilisée.
        second = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()
            )
        )
        self.assertEqual(second["session_id"], first["session_id"])
        self.assertTrue(second["reused"])
        self.assertEqual(len(self.gateway.checkout_calls), 1)
        # Politique changée : l'ancienne session expire, une nouvelle applique les exclusions.
        run(self.service.set_platform_method("bancontact", True, "superadmin_1"))
        third = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()
            )
        )
        self.assertNotEqual(third["session_id"], first["session_id"])
        self.assertFalse(third["reused"])
        self.assertEqual(self.gateway.expire_calls[-1][0], first["session_id"])
        params = self.gateway.checkout_calls[-1][0]
        self.assertEqual(params["excluded_payment_method_types"], ["klarna"])
        self.assertEqual(params["wallet_options"], {"link": {"display": "never"}})
        # Link rouvert : plus de wallet_options, session recréée.
        run(self.service.set_platform_method("link", True, "superadmin_1"))
        fourth = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()
            )
        )
        self.assertNotEqual(fourth["session_id"], third["session_id"])
        params = self.gateway.checkout_calls[-1][0]
        self.assertEqual(params["excluded_payment_method_types"], ["klarna"])
        self.assertNotIn("wallet_options", params)

    def _confirm_cb(self, confirmations=None):
        async def confirm(order):
            if confirmations is not None:
                confirmations.append(order["order_id"])
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        return confirm

    def test_unpaid_completed_session_waits_for_async_confirmation(self):
        self.checkout()
        confirmations = []
        event = self.paid_event(event_id="evt_sepa_completed")
        event["data"]["object"]["payment_status"] = "unpaid"
        # Liste des moyens proposés par la session : ne dit pas lequel a été choisi.
        event["data"]["object"]["payment_method_types"] = ["card", "sepa_debit"]
        result = self.send_event(event, confirm=self._confirm_cb(confirmations))
        self.assertTrue(result["processing"])
        self.assertFalse(result["paid"])
        self.assertEqual(confirmations, [])
        order = self.stored_order()
        self.assertEqual(order["payment"]["status"], "awaiting")
        self.assertEqual(order["payment"]["checkout_status"], "processing")
        self.assertNotIn("method_type", order["payment"])
        attempt = run(self.db.stripe_connect_payments.find_one({"order_id": self.order["order_id"]}, {"_id": 0}))
        self.assertEqual(attempt["status"], "processing")
        self.assertEqual(attempt["active_order_id"], self.order["order_id"])
        # Aucune deuxième session pendant la confirmation différée.
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()))
        self.assertEqual(refused.exception.code, "payment_processing")
        self.assertEqual(len(self.gateway.checkout_calls), 1)
        # Le PaymentIntent dit le moyen réel, toujours sans confirmer.
        result = self.send_event({
            "id": "evt_sepa_processing", "type": "payment_intent.processing", "livemode": False,
            "account": "acct_test_stockman",
            "data": {"object": {"id": "pi_test_1", "status": "processing", "currency": "eur",
                                "payment_method_types": ["sepa_debit"],
                                "metadata": {"stockman_attempt_id": attempt["attempt_id"]}}},
        }, confirm=self._confirm_cb(confirmations))
        self.assertTrue(result["processing"])
        self.assertEqual(confirmations, [])
        self.assertEqual(self.stored_order()["payment"]["method_type"], "sepa_debit")
        self.assertEqual(self.stored_order()["payment"]["status"], "awaiting")
        # Confirmation asynchrone signée : la commande passe payée, moyen conservé.
        event = self.paid_event(event_id="evt_sepa_succeeded")
        event["type"] = "checkout.session.async_payment_succeeded"
        result = self.send_event(event, confirm=self._confirm_cb(confirmations))
        self.assertTrue(result["paid"])
        self.assertEqual(len(confirmations), 1)
        order = self.stored_order()
        self.assertEqual(order["payment"]["status"], "paid")
        self.assertEqual(order["payment"]["checkout_status"], "paid")
        self.assertEqual(order["payment"]["method_type"], "sepa_debit")
        attempt = run(self.db.stripe_connect_payments.find_one({"order_id": self.order["order_id"]}, {"_id": 0}))
        self.assertEqual(attempt["method_type"], "sepa_debit")
        self.assertNotIn("active_order_id", attempt)

    def test_async_payment_failure_releases_the_order(self):
        first = self.checkout()
        event = self.paid_event(event_id="evt_async_completed")
        event["data"]["object"]["payment_status"] = "unpaid"
        self.send_event(event)
        event = self.paid_event(event_id="evt_async_failed")
        event["type"] = "checkout.session.async_payment_failed"
        event["data"]["object"]["payment_status"] = "unpaid"
        result = self.send_event(event)
        self.assertEqual(result["checkout_status"], "failed")
        order = self.stored_order()
        self.assertEqual(order["payment"]["status"], "awaiting")
        self.assertEqual(order["payment"]["checkout_status"], "failed")
        attempt = run(self.db.stripe_connect_payments.find_one(
            {"checkout_session_id": first["session_id"]}, {"_id": 0}))
        self.assertEqual(attempt["status"], "failed")
        self.assertNotIn("active_order_id", attempt)
        # Le client peut payer autrement, avec une nouvelle session.
        second = run(self.service.create_checkout(
            slug="boutique-test", order=self.stored_order(), account_doc=self.stored_account()))
        self.assertNotEqual(second["session_id"], first["session_id"])
        self.assertEqual(self.stored_order()["payment"]["checkout_status"], "open")

    def test_payment_intent_failure_after_processing_releases_the_order(self):
        self.checkout()
        attempt = run(self.db.stripe_connect_payments.find_one({"order_id": self.order["order_id"]}, {"_id": 0}))
        metadata = {"stockman_attempt_id": attempt["attempt_id"]}
        self.send_event({
            "id": "evt_pi_processing", "type": "payment_intent.processing", "livemode": False,
            "account": "acct_test_stockman",
            "data": {"object": {"id": "pi_test_1", "status": "processing", "currency": "eur",
                                "payment_method_types": ["sepa_debit"], "metadata": metadata}},
        })
        result = self.send_event({
            "id": "evt_pi_failed", "type": "payment_intent.payment_failed", "livemode": False,
            "account": "acct_test_stockman",
            "data": {"object": {"id": "pi_test_1", "status": "requires_payment_method", "currency": "eur",
                                "last_payment_error": {"code": "payment_intent_authentication_failure"},
                                "metadata": metadata}},
        })
        self.assertTrue(result["payment_failed"])
        self.assertEqual(self.stored_order()["payment"]["checkout_status"], "failed")
        self.assertEqual(self.stored_order()["payment"]["status"], "awaiting")
        attempt = run(self.db.stripe_connect_payments.find_one({"attempt_id": attempt["attempt_id"]}, {"_id": 0}))
        self.assertEqual(attempt["status"], "failed")
        self.assertNotIn("active_order_id", attempt)

    def test_real_method_type_arrives_with_the_payment_intent(self):
        self.checkout()
        self.send_event(self.paid_event(), confirm=self._confirm_cb())
        self.assertNotIn("method_type", self.stored_order()["payment"])
        attempt = run(self.db.stripe_connect_payments.find_one({"order_id": self.order["order_id"]}, {"_id": 0}))
        result = self.send_event({
            "id": "evt_pi_succeeded", "type": "payment_intent.succeeded", "livemode": False,
            "account": "acct_test_stockman",
            "data": {"object": {"id": "pi_test_1", "status": "succeeded", "currency": "eur",
                                "amount_received": 4250, "latest_charge": "ch_test_1",
                                "payment_method_types": ["bancontact"],
                                "metadata": {"stockman_attempt_id": attempt["attempt_id"]}}},
        }, confirm=self._confirm_cb())
        self.assertTrue(result["paid"])
        self.assertEqual(self.stored_order()["payment"]["method_type"], "bancontact")
        self.assertEqual(self.stored_order()["payment"]["status"], "paid")
        self.assertEqual(
            ecommerce_payment.merchant_view(self.stored_order())["payment"]["method_type"], "bancontact")
        self.assertEqual(ecommerce_payment.public_state(self.stored_order())["method_type"], "bancontact")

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



class StripeTestPilotTest(unittest.TestCase):
    """Pilote Stripe test : interrupteur global fermé, clé réelle serveur présente,
    seule la boutique marquée depuis l'admin connecte en mode test."""

    PILOT_ENV = {
        "STRIPE_CONNECT_ENABLED": "false",
        "STRIPE_SECRET_KEY": "sk_live_stockman",
        "STRIPE_CONNECT_TEST_SECRET_KEY": "sk_test_pilot",
        "STRIPE_CONNECT_WEBHOOK_SECRET": "whsec_live_connected",
        "STRIPE_CONNECT_PLATFORM_WEBHOOK_SECRET": "whsec_live_platform",
        "STRIPE_CONNECT_TEST_WEBHOOK_SECRET": "whsec_test_connected",
        "STRIPE_CONNECT_TEST_PLATFORM_WEBHOOK_SECRET": "whsec_test_platform",
    }

    def setUp(self):
        StripeConnectTest.setUp(self)
        self.pilot_env = patch.dict(os.environ, self.PILOT_ENV)
        self.pilot_env.start()
        self.secrets_used = []

        def factory(secret):
            self.secrets_used.append(secret)
            return self.gateway

        self.service = StripeConnectService(self.db, gateway_factory=factory, clock=lambda: NOW)
        self.account = {**self.account, "ecommerce_stripe_test_pilot_allowed": True}
        run(
            self.db.business_accounts.update_one(
                {"account_id": "acct_stockman_1"},
                {"$set": {"ecommerce_stripe_test_pilot_allowed": True}},
            )
        )

    def tearDown(self):
        self.pilot_env.stop()
        StripeConnectTest.tearDown(self)

    # Helpers repris de StripeConnectTest sans hériter de ses tests.
    stored_account = StripeConnectTest.stored_account
    stored_order = StripeConnectTest.stored_order
    connect_active = StripeConnectTest.connect_active
    paid_event = StripeConnectTest.paid_event

    def test_pilot_shop_connects_in_test_mode_only(self):
        status = run(self.service.status(self.account))
        self.assertTrue(status["test_pilot"])
        self.assertFalse(status["platform_enabled"])
        self.assertEqual(status["reason_code"], "not_connected")
        self.assertIs(status["livemode"], False)
        self.assertTrue(status["onboarding_available"])

        self.gateway.account_status = "active"
        doc = run(self.service.create_or_resume_account(self.account, self.owner))
        self.assertIs(doc["livemode"], False)
        self.assertTrue(doc["test_pilot"])
        # Seule la clé test a servi, jamais la clé réelle.
        self.assertTrue(self.secrets_used)
        self.assertEqual(set(self.secrets_used), {"sk_test_pilot"})

        status = run(self.service.status(self.stored_account()))
        self.assertEqual(status["reason_code"], "active")
        self.assertTrue(status["stripe_available"])
        stored = self.stored_account()
        self.assertIs(stored["ecommerce_stripe_livemode"], False)
        self.assertTrue(stored["ecommerce_stripe_test_pilot"])
        # Vitrine : paiement de test proposé malgré l'interrupteur global fermé.
        self.assertTrue(ecommerce_payment.stripe_offered(stored))
        options = ecommerce_payment.public_options(stored)
        self.assertTrue(options["stripe"]["available"])

    def test_other_shop_stays_closed_without_any_stripe_call(self):
        other = {
            **self.account,
            "account_id": "acct_stockman_2",
            "owner_user_id": "owner_2",
            "ecommerce_stripe_test_pilot_allowed": False,
        }
        status = run(self.service.status(other))
        self.assertFalse(status["test_pilot"])
        self.assertEqual(status["reason_code"], "platform_disabled")
        self.assertFalse(status["onboarding_available"])
        with self.assertRaises(StripeConnectError) as refused:
            run(self.service.create_or_resume_account(other, self.owner))
        self.assertEqual(refused.exception.code, "platform_disabled")
        self.assertEqual(self.gateway.create_account_calls, [])
        self.assertEqual(self.secrets_used, [])

    def test_pilot_without_test_key_is_refused_and_live_key_is_never_used(self):
        for env in (
            {"STRIPE_CONNECT_TEST_SECRET_KEY": ""},
            # Une clé réelle collée dans la variable test est refusée.
            {"STRIPE_CONNECT_TEST_SECRET_KEY": "sk_live_wrong"},
        ):
            with patch.dict(os.environ, env):
                status = run(self.service.status(self.account))
                self.assertEqual(status["reason_code"], "test_pilot_not_configured")
                self.assertFalse(status["onboarding_available"])
                with self.assertRaises(StripeConnectError) as refused:
                    run(self.service.create_or_resume_account(self.account, self.owner))
                self.assertEqual(refused.exception.code, "test_pilot_not_configured")
        self.assertEqual(self.gateway.create_account_calls, [])

    def test_pilot_checkout_webhook_and_refund_stay_in_test_mode(self):
        self.connect_active()
        account = self.stored_account()
        checkout = run(
            self.service.create_checkout(
                slug="boutique-test", order=self.stored_order(), account_doc=account
            )
        )
        attempt = run(
            self.db.stripe_connect_payments.find_one(
                {"checkout_session_id": checkout["session_id"]}, {"_id": 0}
            )
        )
        self.assertIs(attempt["livemode"], False)

        event = self.paid_event(session_id=checkout["session_id"])
        # Signé avec le secret réel : refusé, la commande n'est pas confirmée.
        with self.assertRaises(StripeConnectError):
            run(
                self.service.handle_webhook(
                    scope="connected",
                    payload=json.dumps(event).encode("utf-8"),
                    signature="valid-whsec_live_connected",
                )
            )
        confirmed = []

        async def confirm(order):
            confirmed.append(order["order_id"])
            service = EcommercePaymentService(self.db, clock=lambda: NOW)
            await service.mark(order, paid=True, actor_id="stripe", confirmed_by="stripe")

        result = run(
            self.service.handle_webhook(
                scope="connected",
                payload=json.dumps(event).encode("utf-8"),
                signature="valid-whsec_test_connected",
                confirm_paid_cb=confirm,
            )
        )
        self.assertTrue(result["paid"])
        self.assertEqual(confirmed, [self.order["order_id"]])

        refund = run(
            self.service.refund_order(
                order=self.stored_order(),
                account_doc=self.stored_account(),
                amount_minor=None,
                idempotency_key="pilot-refund-1",
                actor_id="owner_1",
            )
        )
        self.assertEqual(refund["refund"]["status"], "succeeded")
        self.assertEqual(set(self.secrets_used), {"sk_test_pilot"})

    def test_test_event_outside_pilot_shop_is_acknowledged_without_effect(self):
        event = {
            "id": "evt_test_unknown",
            "type": "checkout.session.completed",
            "livemode": False,
            "account": "acct_unknown",
            "data": {"object": {"id": "cs_test_unknown", "metadata": {}}},
        }
        result = run(
            self.service.handle_webhook(
                scope="connected",
                payload=json.dumps(event).encode("utf-8"),
                signature="valid-whsec_test_connected",
            )
        )
        self.assertTrue(result["ok"])
        self.assertTrue(result["ignored"])
        self.assertEqual(result["reason"], "test_event_outside_pilot")

    def test_live_opening_after_pilot_archives_test_account(self):
        self.connect_active()
        with patch.dict(os.environ, {"STRIPE_CONNECT_ENABLED": "true"}):
            status = run(self.service.status(self.stored_account()))
            self.assertFalse(status["test_pilot"])
            self.assertEqual(status["reason_code"], "test_pilot_account")
            self.assertFalse(status["stripe_available"])
            # Le compte de test n'est jamais proposable en réel sur la vitrine.
            self.assertFalse(ecommerce_payment.stripe_offered(self.stored_account()))
            self.gateway.livemode = True
            doc = run(self.service.create_or_resume_account(self.stored_account(), self.owner))
            self.assertIs(doc["livemode"], True)
            self.assertFalse(doc["test_pilot"])
            self.assertEqual(doc["previous_test_stripe_account_id"], "acct_test_stockman")
            self.assertIn("sk_live_stockman", self.secrets_used)

    def test_admin_pilot_route_is_superadmin_only_and_labelled(self):
        url = "/api/admin/users/owner_1/stripe-test-pilot"
        self.assertFalse(admin_access.can_access("admin", list(admin_access.SCOPES), url))
        self.assertTrue(admin_access.can_access("superadmin", [], url))
        self.assertNotEqual(
            admin_ops.action_label("PUT /admin/users/{user_id}/stripe-test-pilot"),
            "PUT /admin/users/{user_id}/stripe-test-pilot",
        )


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
            "superadmin": SimpleNamespace(user_id="root_1", parent_user_id=None, role="superadmin", account_roles=[], admin_scopes=[], is_demo=False),
            "team_finance": SimpleNamespace(user_id="team_1", parent_user_id=None, role="admin", account_roles=[], admin_scopes=["finance"], is_demo=False),
        }

        from fastapi import HTTPException, Request

        async def require_auth(request: Request):
            return self.users[request.headers.get("x-test-user", "owner")]

        async def require_admin_access(request: Request):
            # Même règle que server.py : périmètres d'équipe via admin_access.
            user = self.users[request.headers.get("x-test-user", "owner")]
            if not admin_access.can_access(user.role, getattr(user, "admin_scopes", []), request.url.path):
                raise HTTPException(status_code=403, detail="Accès refusé.")
            return user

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
        app.include_router(
            create_stripe_connect_admin_router(
                db=self.db,
                require_admin_access=require_admin_access,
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
        # Origine mobile acceptée et transmise ; origine libre rejetée (422).
        self.service.signed_link_builder = lambda deeplink, purpose: f"https://app.stockman.pro/api/open-app?t={purpose}"
        response = self.client.post(
            "/api/ecommerce/stripe-connect/onboarding-link",
            headers=headers, json={"origin": "mobile"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.gateway.account_link_calls[-1]["use_case"]["account_onboarding"]["return_url"],
            "https://app.stockman.pro/api/open-app?t=stripe_connect_return",
        )
        response = self.client.post(
            "/api/ecommerce/stripe-connect/onboarding-link",
            headers=headers, json={"origin": "https://example.com"},
        )
        self.assertEqual(response.status_code, 422)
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

    def test_payment_methods_routes_require_money_access(self):
        self.client.post("/api/ecommerce/stripe-connect/onboarding-link", headers={"x-test-user": "owner"})
        url = "/api/ecommerce/stripe-connect/payment-methods"
        response = self.client.get(url, headers={"x-test-user": "org"})
        self.assertEqual(response.status_code, 403)
        response = self.client.get(url, headers={"x-test-user": "billing"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store, max-age=0")
        methods = {method["id"]: method for method in response.json()["methods"]}
        self.assertTrue(methods["bancontact"]["enabled"])
        self.assertFalse(methods["sepa_debit"]["enabled"])
        self.assertIn("warning", methods["sepa_debit"])
        response = self.client.put(f"{url}/bancontact", json={"enabled": False}, headers={"x-test-user": "org"})
        self.assertEqual(response.status_code, 403)
        response = self.client.put(f"{url}/bancontact", json={"enabled": False}, headers={"x-test-user": "billing"})
        self.assertEqual(response.status_code, 200)
        methods = {method["id"]: method for method in response.json()["methods"]}
        self.assertFalse(methods["bancontact"]["enabled"])
        # Moyen bloqué par la plateforme, moyen absent, identifiant invalide.
        response = self.client.put(f"{url}/link", json={"enabled": False}, headers={"x-test-user": "owner"})
        self.assertEqual(response.status_code, 409)
        response = self.client.put(f"{url}/paypal", json={"enabled": True}, headers={"x-test-user": "owner"})
        self.assertEqual(response.status_code, 404)
        response = self.client.put(f"{url}/BAD", json={"enabled": True}, headers={"x-test-user": "owner"})
        self.assertEqual(response.status_code, 422)
        status = self.client.get("/api/ecommerce/stripe-connect/status", headers={"x-test-user": "owner"}).json()
        self.assertTrue(status["payment_methods_available"])
        self.assertEqual(status["country"], "FR")
        self.assertEqual(status["stripe_available"], status["card_available"])

    def test_admin_platform_methods_routes_are_superadmin_only(self):
        url = "/api/admin/stripe-connect/payment-methods"
        # Aucun périmètre d'équipe ne couvre ces routes : superadmin uniquement.
        self.assertFalse(
            admin_access.can_access("admin", list(admin_access.SCOPES), url)
        )
        self.assertTrue(admin_access.can_access("superadmin", [], url))
        for user in ("owner", "team_finance"):
            response = self.client.get(url, headers={"x-test-user": user})
            self.assertEqual(response.status_code, 403, user)
            response = self.client.put(
                f"{url}/bancontact", json={"enabled": False}, headers={"x-test-user": user}
            )
            self.assertEqual(response.status_code, 403, user)
        response = self.client.get(url, headers={"x-test-user": "superadmin"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store, max-age=0")
        body = response.json()
        self.assertEqual([method["id"] for method in body["methods"]], list(PAYMENT_METHOD_LABELS))
        self.assertTrue(all(method["enabled"] for method in body["methods"]))
        self.assertIsNone(body["updated_by"])
        response = self.client.put(
            f"{url}/bancontact", json={"enabled": False}, headers={"x-test-user": "superadmin"}
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertFalse(body["platform_methods"]["bancontact"])
        self.assertEqual(body["updated_by"], "root_1")
        response = self.client.put(
            f"{url}/xyz_pay", json={"enabled": False}, headers={"x-test-user": "superadmin"}
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.headers["x-error-code"], "payment_method_unknown")
        # Le journal admin libelle l'action et désigne le moyen visé.
        self.assertNotEqual(
            admin_ops.action_label("PUT /admin/stripe-connect/payment-methods/{method}"),
            "PUT /admin/stripe-connect/payment-methods/{method}",
        )
        self.assertEqual(
            admin_ops.detect_target({"method": "bancontact"}, {"enabled": False}),
            {"target_type": "payment_method", "target_id": "bancontact"},
        )
        # Côté commerçant, le moyen coupé est verrouillé et non réactivable.
        self.client.post("/api/ecommerce/stripe-connect/onboarding-link", headers={"x-test-user": "owner"})
        merchant_url = "/api/ecommerce/stripe-connect/payment-methods"
        response = self.client.get(merchant_url, headers={"x-test-user": "owner"})
        self.assertEqual(response.status_code, 200)
        bancontact = next(m for m in response.json()["methods"] if m["id"] == "bancontact")
        self.assertFalse(bancontact["platform_enabled"])
        self.assertFalse(bancontact["enabled"])
        self.assertFalse(bancontact["overridable"])
        response = self.client.put(
            f"{merchant_url}/bancontact", json={"enabled": True}, headers={"x-test-user": "owner"}
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.headers["x-error-code"], "payment_method_platform_disabled")
        response = self.client.put(
            f"{merchant_url}/bancontact", json={"enabled": False}, headers={"x-test-user": "owner"}
        )
        self.assertEqual(response.status_code, 200)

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
