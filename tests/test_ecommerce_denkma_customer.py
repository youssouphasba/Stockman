"""Suivi client Sénégal Denkma : confirmation, étapes, WhatsApp consentant.

Aucun envoi réel : e-mail et WhatsApp sont des faux transports, Denkma est
simulé par les événements et réponses déjà normalisés dans la commande.
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, os.path.dirname(__file__))

import ecommerce_customer_accounts as accounts  # noqa: E402
import ecommerce_denkma_customer as customer  # noqa: E402
import ecommerce_payment as payment  # noqa: E402
import whatsapp_stockman as whatsapp  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402

NOW = datetime(2026, 12, 21, 9, 0, tzinfo=timezone.utc)


def run(coro):
    return asyncio.run(coro)


def make_order(**overrides):
    order = {
        "order_id": "order-1",
        "account_id": "shop-1",
        "order_number": "WEB-20261221-TEST",
        "status": "pending",
        "customer_name": "Awa Ndiaye",
        "customer_phone": "77 000 00 00",
        "customer_email": "awa@example.com",
        "total_amount": 12500,
        "delivery_fee": 1500,
        "delivery": {
            "provider": "denkma",
            "mode": "home_to_relay",
            "status": "registered",
            "parcel_status": None,
            "tracking_code": "DK-12345",
            "tracking_url": "https://denkma.com/suivi/DK-12345",
            "relay_name": "Relais Plateau",
            "relay_address": "12 rue Test, Dakar",
            "collection_code": "4821",
            "destination_session_id": "session-secrete",
            "carrier_price": 900,
            "merchant_whatsapp_phone": "+221 78 000 00 00",
        },
    }
    order.update(overrides)
    return order


class Harness:
    def __init__(self, order=None, whatsapp_result=None):
        self.db = FakeDatabase()
        self.order = order or make_order()
        self.db.ecommerce_orders.docs.append(dict(self.order))
        self.emails = []
        self.whatsapps = []
        self.whatsapp_result = whatsapp_result or {"status": "sent", "reason": "sent"}

    async def send_email(self, to, subject, html, text_body=None):
        self.emails.append({"to": to, "subject": subject, "html": html, "text": text_body})
        return True

    async def send_whatsapp(self, **kwargs):
        self.whatsapps.append(kwargs)
        return dict(self.whatsapp_result)

    async def shop_name(self, order):
        return "Boutique Test"

    def notifier(self):
        return customer.DenkmaCustomerNotifier(
            self.db, email_sender=self.send_email, whatsapp_sender=self.send_whatsapp,
            store_name_resolver=self.shop_name, clock=lambda: NOW)

    def stored(self):
        return self.db.ecommerce_orders.docs[0]


def consent(order=None):
    order = order or make_order()
    order["whatsapp_tracking_consent"] = customer.whatsapp_consent_snapshot(
        True, order["customer_phone"], now=NOW)
    return order


def test_statuses_are_translated_for_the_customer():
    cases = {
        "registered": "received",
        "in_transit": "en_route",
        "out_for_delivery": "en_route",
        "available_at_relay": "available_relay",
        "delivered": "delivered",
        "delivery_failed": "failed",
        "cancelled": "cancelled",
    }
    for parcel_status, stage in cases.items():
        order = make_order()
        order["delivery"]["parcel_status"] = parcel_status
        assert customer.stage_of(order) == stage, parcel_status
    order = make_order()
    order["delivery"]["denkma_status"] = "prepared"
    assert customer.stage_of(order) == "preparing"
    # Un colis déjà parti n'est pas annoncé annulé parce que Stockman a fermé.
    order = make_order(status="cancelled")
    order["delivery"]["parcel_status"] = "in_transit"
    assert customer.stage_of(order) == "en_route"


def test_public_tracking_hides_internal_fields_and_bad_links():
    view = customer.public_tracking(make_order())
    assert view["stage"] == "received"
    assert view["tracking_code"] == "DK-12345"
    assert view["tracking_url"] == "https://denkma.com/suivi/DK-12345"
    assert view["relay"] == {"name": "Relais Plateau", "address": "12 rue Test, Dakar"}
    assert view["merchant_whatsapp_url"].startswith("https://wa.me/221780000000")
    assert "collection_code" not in str(view)
    assert "session-secrete" not in str(view)
    assert "carrier_price" not in str(view)
    for bad in ("http://denkma.com/suivi/x", "https://example.com/suivi/x",
                "https://denkma.com.evil.example/suivi/x"):
        order = make_order()
        order["delivery"]["tracking_url"] = bad
        assert customer.public_tracking(order)["tracking_url"] is None
    assert customer.public_tracking({"delivery": {"provider": "boxtal"}}) is None


def test_public_and_account_views_carry_the_tracking():
    order = make_order()
    assert payment.public_state(order)["delivery"]["tracking_code"] == "DK-12345"
    assert accounts.CustomerAccountsService.order_view(order)["delivery"]["relay"]["name"] == "Relais Plateau"


def test_immediate_confirmation_email_with_links_and_app_invite():
    harness = Harness()
    result = run(harness.notifier().notify(
        harness.order, stage="received",
        guest_url="https://boutique.example/#suivi=order-1.jeton",
        extra_text="Total : 12 500 FCFA"))
    assert result["email"] == "sent"
    assert len(harness.emails) == 1
    mail = harness.emails[0]
    assert "WEB-20261221-TEST" in mail["subject"]
    for expected in ("DK-12345", "https://denkma.com/suivi/DK-12345",
                     "#suivi=order-1.jeton", "Relais Plateau",
                     "12 rue Test, Dakar", "Total : 12 500 FCFA",
                     "play.google.com/store/apps/details?id=com.denkma.app",
                     "apps.apple.com/fr/app/denkma/id6760837156",
                     "sans application"):
        assert expected in mail["text"], expected
    assert "4821" not in mail["text"]


def test_no_email_without_address_and_no_duplicate_per_stage_and_code():
    harness = Harness(make_order(customer_email=""))
    assert run(harness.notifier().notify(harness.order, stage="received"))["email"] == "skipped_no_email"
    assert harness.emails == []

    harness = Harness()
    notifier = harness.notifier()
    assert run(notifier.notify(harness.order, stage="received"))["email"] == "sent"
    assert run(notifier.notify(harness.order, stage="received"))["email"] == "skipped_duplicate"
    assert len(harness.emails) == 1
    # Un nouveau code à la même étape mérite un nouveau message.
    harness.order["delivery"]["tracking_code"] = "DK-67890"
    assert run(notifier.notify(harness.order, stage="received"))["email"] == "sent"
    assert len(harness.emails) == 2


def test_failed_email_releases_the_key_for_a_retry():
    harness = Harness()

    async def broken_email(*args, **kwargs):
        return False

    notifier = customer.DenkmaCustomerNotifier(
        harness.db, email_sender=broken_email, whatsapp_sender=harness.send_whatsapp,
        store_name_resolver=harness.shop_name, clock=lambda: NOW)
    assert run(notifier.notify(harness.order, stage="received"))["email"] == "failed"
    assert harness.stored().get("denkma_customer_notified_keys") in (None, [])
    assert run(harness.notifier().notify(harness.order, stage="received"))["email"] == "sent"


def test_each_useful_stage_is_notified_once():
    harness = Harness()
    notifier = harness.notifier()
    for parcel_status in ("in_transit", "available_at_relay", "delivered"):
        harness.order["delivery"]["parcel_status"] = parcel_status
        assert run(notifier.notify(harness.order))["email"] == "sent", parcel_status
    assert len(harness.emails) == 3
    assert "disponible" in harness.emails[1]["subject"].lower()
    assert "livr" in harness.emails[2]["subject"].lower()


def test_preparing_waits_for_a_code_or_link():
    order = make_order()
    order["delivery"].update({"denkma_status": "prepared", "tracking_code": None,
                              "tracking_url": None})
    harness = Harness(order)
    assert run(harness.notifier().notify(order))["email"] == "skipped"
    order["delivery"]["tracking_code"] = "DK-12345"
    assert run(harness.notifier().notify(order))["email"] == "sent"


def test_whatsapp_needs_consent_and_queues_until_templates_are_approved():
    harness = Harness()
    result = run(harness.notifier().notify(harness.order, stage="received"))
    assert result["whatsapp"] == "skipped_no_consent"
    assert harness.whatsapps == []
    assert harness.db.denkma_customer_notification_queue.docs == []

    harness = Harness(consent(), whatsapp_result={
        "status": "skipped", "reason": "templates_not_approved"})
    result = run(harness.notifier().notify(harness.order, stage="received"))
    assert result["whatsapp"] == "queued"
    queue = harness.db.denkma_customer_notification_queue.docs
    assert len(queue) == 1
    assert queue[0]["status"] == "queued"
    # Même étape rejouée : pas de doublon en file.
    assert run(harness.notifier().notify(harness.order, stage="received"))["whatsapp"] == "skipped_duplicate"
    assert len(queue) == 1


def test_queued_whatsapp_is_sent_once_available_and_purged():
    harness = Harness(consent(), whatsapp_result={
        "status": "skipped", "reason": "templates_not_approved"})
    notifier = harness.notifier()
    run(notifier.notify(harness.order, stage="received",
                        guest_url="https://boutique.example/#suivi=order-1.jeton"))
    harness.whatsapp_result = {"status": "sent", "reason": "sent"}
    assert run(notifier.flush_queue())["sent"] == 1
    assert len(harness.whatsapps) == 2
    assert harness.whatsapps[-1]["scenario"] == "denkma_order_received"
    assert harness.whatsapps[-1]["params"][4] == "DK-12345"
    row = harness.db.denkma_customer_notification_queue.docs[0]
    assert row["status"] == "sent"
    assert "params" not in row and "phone" not in row
    assert run(notifier.flush_queue())["sent"] == 0


def test_queued_whatsapp_expires_and_stale_stage_is_dropped():
    harness = Harness(consent(), whatsapp_result={
        "sent": False, "reason": "switch_off"})
    notifier = harness.notifier()
    run(notifier.notify(harness.order, stage="received"))
    harness.db.denkma_customer_notification_queue.docs[0]["created_at"] = NOW - timedelta(hours=73)
    assert run(notifier.flush_queue())["expired"] == 1
    row = harness.db.denkma_customer_notification_queue.docs[0]
    assert row["status"] == "expired"
    assert "params" not in row

    harness = Harness(consent(), whatsapp_result={
        "sent": False, "reason": "switch_off"})
    notifier = harness.notifier()
    run(notifier.notify(harness.order, stage="received"))
    stored = harness.stored()
    stored["delivery"]["parcel_status"] = "delivered"
    harness.whatsapp_result = {"status": "sent", "reason": "sent"}
    assert run(notifier.flush_queue())["superseded"] == 1
    assert harness.db.denkma_customer_notification_queue.docs[0]["status"] == "superseded"


def test_consent_snapshot_requires_explicit_acceptance_and_valid_phone():
    assert customer.whatsapp_consent_snapshot(False, "77 000 00 00", now=NOW) is None
    assert customer.whatsapp_consent_snapshot(True, "123", now=NOW) is None
    snapshot = customer.whatsapp_consent_snapshot(True, "77 000 00 00", now=NOW)
    assert snapshot["phone"] == "+221770000000"
    assert snapshot["text_version"] == customer.WHATSAPP_CONSENT_TEXT_VERSION
    assert "STOP" in snapshot["text"]


def test_merchant_wa_me_link_is_ready_to_send():
    url = customer.customer_whatsapp_link(make_order())
    assert url.startswith("https://wa.me/221770000000?text=")
    assert "DK-12345" in url
    assert "denkma.com" in url


def test_customer_templates_exist_in_the_catalogue():
    catalogue = {item["scenario"]: item for item in whatsapp.template_catalog()
                 if item["language"] == "fr"}
    for scenario in ("denkma_order_received", "denkma_delivery_update"):
        assert catalogue[scenario]["category"] == "utility"
        assert "{{6}}" in catalogue[scenario]["body"]
    params = customer.whatsapp_template_params(make_order(), store_name="Boutique Test")
    assert params["scenario"] == "denkma_order_received"
    assert params["params"][4] == "DK-12345"
    assert all("\n" not in value and value for value in params["params"])
    assert catalogue["denkma_order_received"]["name"] == "stockman_denkma_commande_recue_v1"
    assert catalogue["denkma_delivery_update"]["name"] == "stockman_denkma_suivi_livraison_v1"


def test_tracking_url_and_relay_are_merged_from_api_and_webhook_shapes():
    import ecommerce_denkma as denkma

    base = {"provider": "denkma", "mode": "home_to_relay"}
    merged = denkma.EcommerceDenkmaService._merge(base, {
        "parcel_status": "in_transit", "tracking_code": "DK-12345",
        "trackingUrl": "https://denkma.com/suivi/DK-12345",
        "relay": {"name": "Relais Plateau", "street": "12 rue Test",
                  "city": "Dakar"},
    })
    assert merged["tracking_url"] == "https://denkma.com/suivi/DK-12345"
    assert merged["relay_name"] == "Relais Plateau"
    assert "12 rue Test" in merged["relay_address"]
    assert "Dakar" in merged["relay_address"]
    for alias in ("tracking_url", "public_tracking_url", "tracking_link"):
        merged = denkma.EcommerceDenkmaService._merge(base, {alias: "https://api.denkma.com/suivi/x"})
        assert merged["tracking_url"] == "https://api.denkma.com/suivi/x", alias


def test_whatsapp_customer_send_gates_consent_stop_switch_and_approval(monkeypatch):
    db = FakeDatabase()
    service = whatsapp.WhatsAppStockmanService(db)
    order = consent()
    kwargs = {
        "phone": order["customer_phone"],
        "consent": order["whatsapp_tracking_consent"],
        "scenario": "denkma_order_received",
        "milestone": "order-1:received:DK-12345",
        "params": ["Awa", "WEB-TEST", "Boutique", "Commande reçue",
                   "DK-12345", "https://denkma.com/suivi/DK-12345"],
    }
    # Sans consentement : rien ne part.
    assert run(service.send_customer_template(**{**kwargs, "consent": None}))["reason"] == "no_consent_or_phone"
    # Interrupteur coupé explicitement par l'admin (ouvert par défaut sinon).
    db.whatsapp_settings.docs.append({"_id": whatsapp.SETTINGS_ID, "enabled": False, "enabled_set_by_admin": True, "daily_cap": 250})
    assert run(service.send_customer_template(**kwargs))["reason"] == "whatsapp_disabled"
    db.whatsapp_settings.docs[0]["enabled"] = True
    # Numéro Meta non configuré.
    monkeypatch.delenv("WHATSAPP_STOCKMAN_PHONE_NUMBER_ID", raising=False)
    monkeypatch.delenv("WHATSAPP_STOCKMAN_ACCESS_TOKEN", raising=False)
    assert run(service.send_customer_template(**kwargs))["reason"] == "whatsapp_not_configured"
    monkeypatch.setenv("WHATSAPP_STOCKMAN_PHONE_NUMBER_ID", "1234567890")
    monkeypatch.setenv("WHATSAPP_STOCKMAN_ACCESS_TOKEN", "jeton-de-test")
    # Modèles client non approuvés par Meta.
    monkeypatch.delenv("WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED", raising=False)
    assert run(service.send_customer_template(**kwargs))["reason"] == "templates_not_approved"
    # STOP bloque même avec consentement et modèles approuvés.
    monkeypatch.setenv("WHATSAPP_STOCKMAN_CUSTOMER_TEMPLATES_APPROVED", "1")
    db.whatsapp_customer_optouts.docs.append({"_id": "221770000000", "phone": "+221770000000"})
    assert run(service.send_customer_template(**kwargs))["reason"] == "opted_out"
    db.whatsapp_customer_optouts.docs.clear()

    posted = []

    async def fake_post(payload):
        posted.append(payload)
        return {"messages": [{"id": "wamid.test"}]}

    service._post_message = fake_post
    result = run(service.send_customer_template(**kwargs))
    assert result["status"] == "sent"
    assert posted[0]["template"]["name"] == "stockman_denkma_commande_recue_v1"
    # Anti-doublon par scénario, jalon et client.
    assert run(service.send_customer_template(**kwargs))["reason"] == "already_sent"
    assert len(posted) == 1
