"""Comptes clients et avis produits : OTP, sessions, historique, modération."""
import asyncio
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_customer_accounts as ca
from fake_mongo import FakeDatabase

NOW = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)


def account(**settings):
    doc = {"account_id": "acct_1", "owner_user_id": "owner_1",
           "ecommerce_slug": "boutique", "ecommerce_enabled": True}
    if settings:
        doc["ecommerce_customer_accounts"] = settings
    return doc


def service(db=None):
    return ca.CustomerAccountsService(db or FakeDatabase(), secret="test-secret")


def run(coro):
    return asyncio.run(coro)


def login(svc, acct=None, email="awa@example.com", now=NOW, name="Awa Ndiaye"):
    acct = acct or account()
    code = run(svc.request_code(acct, email, now=now))
    assert code and len(code) == 6
    return run(svc.verify_code(acct, email, code, name=name, now=now))


def test_settings_defaults_and_public_view():
    assert ca.settings_of(account()) == {
        "enabled": True, "reviews_enabled": True,
        "reviews_require_verified": False, "reviews_auto_approve_verified": False}
    assert ca.public_settings(account(enabled=False))["reviews_enabled"] is False
    assert ca.normalize_settings({"enabled": False})["enabled"] is False


def test_otp_login_creates_account_and_session_is_hashed():
    db = FakeDatabase()
    svc = service(db)
    result = login(svc)
    assert result["customer"]["email"] == "awa@example.com"
    assert result["customer"]["name"] == "Awa Ndiaye"
    token = result["token"]
    # Ni le code ni le jeton ne sont stockés en clair.
    assert token not in str(db.ecommerce_customer_sessions.docs)
    assert db.ecommerce_customer_otps.docs[0]["code_digest"] != "000000"
    customer = run(svc.authenticate(account(), f"Bearer {token}", now=NOW))
    assert customer["email"] == "awa@example.com"
    # Le jeton ne vaut pas pour une autre boutique.
    other = {**account(), "account_id": "acct_2"}
    try:
        run(svc.authenticate(other, token, now=NOW))
        raise AssertionError("cross-shop token accepted")
    except ca.CustomerAccountError as exc:
        assert exc.status == 401
    run(svc.logout(token, now=NOW))
    try:
        run(svc.authenticate(account(), token, now=NOW))
        raise AssertionError("revoked token accepted")
    except ca.CustomerAccountError:
        pass


def test_otp_wrong_code_attempts_expiry_and_resend_cooldown():
    db = FakeDatabase()
    svc = service(db)
    acct = account()
    code = run(svc.request_code(acct, "awa@example.com", now=NOW))
    # Renvoi immédiat tu, sans nouveau code.
    assert run(svc.request_code(acct, "awa@example.com", now=NOW + timedelta(seconds=10))) is None
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(ca.OTP_MAX_ATTEMPTS):
        try:
            run(svc.verify_code(acct, "awa@example.com", wrong, now=NOW))
            raise AssertionError("wrong code accepted")
        except ca.CustomerAccountError as exc:
            assert exc.status == 401
    # Après le plafond d'essais, même le bon code est refusé.
    try:
        run(svc.verify_code(acct, "awa@example.com", code, now=NOW))
        raise AssertionError("code accepted after attempts cap")
    except ca.CustomerAccountError:
        pass
    # Code expiré refusé.
    code2 = run(svc.request_code(acct, "awa@example.com", now=NOW + timedelta(minutes=2)))
    try:
        run(svc.verify_code(acct, "awa@example.com", code2, now=NOW + timedelta(minutes=13)))
        raise AssertionError("expired code accepted")
    except ca.CustomerAccountError:
        pass


def test_disabled_shop_refuses_login():
    svc = service()
    try:
        run(svc.request_code(account(enabled=False), "awa@example.com", now=NOW))
        raise AssertionError("disabled shop accepted")
    except ca.CustomerAccountError as exc:
        assert exc.status == 403


def test_profile_addresses_favorites():
    svc = service()
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    view = run(svc.save_address(customer, {
        "label": "Maison", "name": "Awa Ndiaye", "street": "Rue 10",
        "city": "Dakar", "country": "sn"}, now=NOW))
    assert view["addresses"][0]["is_default"] is True
    assert view["addresses"][0]["country"] == "SN"
    customer = {**customer, "addresses": view["addresses"]}
    view = run(svc.save_address(customer, {
        "label": "Bureau", "street": "Avenue 2", "city": "Dakar", "is_default": True}, now=NOW))
    assert [a["is_default"] for a in view["addresses"]] == [False, True]
    customer = {**customer, "addresses": view["addresses"]}
    view = run(svc.delete_address(customer, view["addresses"][1]["address_id"], now=NOW))
    assert len(view["addresses"]) == 1 and view["addresses"][0]["is_default"] is True
    view = run(svc.merge_favorites(customer, ["p1", "p2", "p1"], now=NOW))
    assert view["favorites"] == ["p1", "p2"]
    customer = {**customer, "favorites": view["favorites"]}
    view = run(svc.set_favorite(customer, "p1", False, now=NOW))
    assert view["favorites"] == ["p2"]


def seed_order(db, *, status="delivered", email="awa@example.com", product_id="p1",
               customer_account_id=None):
    db.ecommerce_orders.docs.append({
        "order_id": f"eord_{len(db.ecommerce_orders.docs)}",
        "order_number": "WEB-1", "account_id": "acct_1", "status": status,
        "customer_email": email, "customer_name": "Awa Ndiaye",
        "customer_account_id": customer_account_id,
        "customer_phone": "+221770000000", "customer_address": "Rue secrète",
        "currency": "XOF", "total_amount": 15000, "amount_due": 15000,
        "delivery_fee": 0, "discount_amount": 0,
        "payment": {"method": "wave", "status": "paid"},
        "items": [{"product_id": product_id, "product_name": "Sac",
                   "quantity": 1, "unit_price": 15000, "total": 15000}],
        "created_at": NOW,
    })


def test_order_history_by_email_without_personal_leak():
    db = FakeDatabase()
    seed_order(db)
    seed_order(db, email="autre@example.com")
    svc = service(db)
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    orders = run(svc.customer_orders(account(), customer))
    assert len(orders) == 1
    assert orders[0]["items"][0]["product_name"] == "Sac"
    # Aucune coordonnée personnelle dans la vue commande.
    assert "customer_phone" not in str(orders) and "secrète" not in str(orders)


def test_review_moderation_verified_badge_and_public_view():
    db = FakeDatabase()
    seed_order(db)  # commande livrée avec p1
    svc = service(db)
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    review = run(svc.submit_review(
        account(), customer, product_id="p1", product_name="Sac", rating=5,
        title="Très bien", body="Qualité au rendez-vous.", now=NOW))
    assert review["status"] == "pending" and review["verified_purchase"] is True
    # En attente : invisible publiquement.
    public = run(svc.product_reviews(account(), "p1"))
    assert public["summary"]["count"] == 0 and public["reviews"] == []
    merchant = run(svc.merchant_reviews(account()))
    assert merchant["counts"]["pending"] == 1 and merchant["customer_accounts"] == 1
    assert "awa@example.com" not in str(merchant)
    approved = run(svc.moderate_review(
        account(), review["review_id"], status="approved",
        reply="Merci pour votre confiance.", actor_id="owner_1", now=NOW))
    assert approved["status"] == "approved"
    public = run(svc.product_reviews(account(), "p1"))
    assert public["summary"] == {"count": 1, "average": 5.0,
                                 "distribution": {"1": 0, "2": 0, "3": 0, "4": 0, "5": 1}}
    shown = public["reviews"][0]
    assert shown["author_name"] == "Awa N."
    assert shown["verified_purchase"] is True
    assert shown["merchant_reply"] == "Merci pour votre confiance."
    assert "awa@example.com" not in str(public) and "order_id" not in shown


def test_review_unverified_require_verified_and_auto_approve():
    db = FakeDatabase()
    svc = service(db)
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    review = run(svc.submit_review(
        account(), customer, product_id="p9", product_name="Autre", rating=3,
        title="", body="Correct.", now=NOW))
    assert review["verified_purchase"] is False and review["status"] == "pending"
    # Boutique qui n'accepte que les achats vérifiés.
    try:
        run(svc.submit_review(
            account(reviews_require_verified=True), customer, product_id="p8",
            product_name="Autre", rating=4, title="", body="Bien.", now=NOW))
        raise AssertionError("unverified review accepted")
    except ca.CustomerAccountError as exc:
        assert exc.status == 403
    # Approbation automatique seulement pour un achat vérifié.
    seed_order(db, product_id="p2")
    auto = run(svc.submit_review(
        account(reviews_auto_approve_verified=True), customer, product_id="p2",
        product_name="Sac", rating=5, title="", body="Parfait.", now=NOW))
    assert auto["status"] == "approved" and auto["verified_purchase"] is True


def test_review_anti_abuse_links_contacts_and_one_per_product():
    db = FakeDatabase()
    svc = service(db)
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    for body in ("Voir https://spam.example", "Écrivez-moi awa@example.com",
                 "Appelez le +221 77 000 00 00"):
        try:
            run(svc.submit_review(account(), customer, product_id="p1",
                                  product_name="Sac", rating=5, title="", body=body, now=NOW))
            raise AssertionError(body)
        except ca.CustomerAccountError as exc:
            assert exc.status == 422
    first = run(svc.submit_review(account(), customer, product_id="p1",
                                  product_name="Sac", rating=4, title="", body="Bien.", now=NOW))
    run(svc.moderate_review(account(), first["review_id"], status="approved", now=NOW))
    # Renvoyer modifie le même avis et le remet en modération.
    second = run(svc.submit_review(account(), customer, product_id="p1",
                                   product_name="Sac", rating=2, title="", body="Déçue finalement.", now=NOW))
    assert second["review_id"] == first["review_id"] and second["status"] == "pending"
    assert len(db.ecommerce_product_reviews.docs) == 1
    assert run(svc.product_reviews(account(), "p1"))["summary"]["count"] == 0


def test_delete_account_erases_reviews_and_sessions():
    db = FakeDatabase()
    svc = service(db)
    result = login(svc)
    customer = run(svc.authenticate(account(), result["token"], now=NOW))
    run(svc.submit_review(account(), customer, product_id="p1", product_name="Sac",
                          rating=5, title="", body="Super.", now=NOW))
    run(svc.delete_account(customer))
    assert db.ecommerce_customer_accounts.docs == []
    assert db.ecommerce_product_reviews.docs == []
    assert db.ecommerce_customer_sessions.docs == []


def test_display_name_never_email():
    assert ca.display_name("Awa Ndiaye") == "Awa N."
    assert ca.display_name("") == "Client de la boutique"
    assert "@" not in ca.display_name("", "awa@example.com")


def test_server_routes_end_to_end():
    """Routes publiques et commerçant branchées sur la fausse base des tests."""
    import os
    from unittest.mock import AsyncMock, patch

    os.environ.setdefault("USE_MOCK_DB", "true")
    os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
    import server

    fake = FakeDatabase()
    server.db = fake
    server.ecommerce_public_catalog.db = fake
    server.ecommerce_customer_accounts_service = ca.CustomerAccountsService(
        fake, secret=server.SECRET_KEY)
    sent = {}

    async def capture_email(emails, subject, html_body, text_body=None, **_kwargs):
        sent["emails"] = emails
        sent["subject"] = subject
        return {"id": "test"}

    async def seed():
        await fake.business_accounts.insert_one({
            "account_id": "acct_1", "owner_user_id": "owner_1",
            "ecommerce_enabled": True, "ecommerce_slug": "boutique",
            "ecommerce_default_store_id": "store_1", "currency": "XOF",
            "ecommerce_site_name": "Boutique Test",
        })
        await fake.stores.insert_one(
            {"store_id": "store_1", "user_id": "owner_1", "name": "Boutique", "currency": "XOF"})
        await fake.users.insert_one(
            {"user_id": "owner_1", "name": "Commerçant", "email": "owner@example.com"})
        await fake.products.insert_one({
            "product_id": "prod_1", "user_id": "owner_1", "store_id": "store_1",
            "name": "Sac", "selling_price": 15000, "quantity": 5,
            "unit": "pièce", "is_active": True, "variants": [],
        })
        seed_order(fake, product_id="prod_1")

    run(seed())
    from starlette.requests import Request
    request = Request({"type": "http", "method": "POST", "path": "/", "headers": [],
                       "client": ("127.0.0.1", 12345), "server": ("test", 80), "scheme": "http"})
    with patch.object(server.notification_service, "send_email_notification",
                      new=AsyncMock(side_effect=capture_email)), \
            patch.object(server.notification_service, "notify_user", new=AsyncMock()):
        # Demande de code : réponse générique, code seulement dans l'e-mail.
        response = run(server.request_customer_code(
            request, server.CustomerCodeRequest(email="awa@example.com"), slug="boutique"))
        assert response["status"] == "ok" and "code" not in str(response).lower().split("envoyé")[0][-20:]
        code = sent["subject"].rsplit(" ", 1)[-1]
        assert len(code) == 6 and code not in str(response)
        verified = run(server.verify_customer_code(
            request,
            server.CustomerCodeVerify(email="awa@example.com", code=code, name="Awa Ndiaye"),
            slug="boutique"))
        token = verified["token"]
        auth = f"Bearer {token}"
        me = run(server.get_customer_me(request, slug="boutique", authorization=auth))
        assert me["customer"]["email"] == "awa@example.com"
        orders = run(server.get_customer_orders(request, slug="boutique", authorization=auth))
        assert len(orders["orders"]) == 1
        # Sans jeton : refus.
        try:
            run(server.get_customer_me(request, slug="boutique", authorization=None))
            raise AssertionError("unauthenticated access accepted")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 401
        # Avis : en modération, invisible, puis approuvé par le commerçant.
        submitted = run(server.submit_product_review(
            request,
            server.CustomerReviewCreate(rating=5, title="Très bien", body="Qualité au rendez-vous."),
            slug="boutique", product_id="prod_1", authorization=auth))
        assert submitted["review"]["status"] == "pending"
        assert submitted["review"]["verified_purchase"] is True
        public = run(server.get_product_reviews(request, slug="boutique", product_id="prod_1"))
        assert public["summary"]["count"] == 0
        account_doc = fake.business_accounts.docs[0]
        moderated = run(server.ecommerce_customer_accounts_service.moderate_review(
            account_doc, submitted["review"]["review_id"], status="approved",
            reply="Merci !", actor_id="owner_1"))
        assert moderated["status"] == "approved"
        public = run(server.get_product_reviews(request, slug="boutique", product_id="prod_1"))
        assert public["summary"]["average"] == 5.0
        assert public["reviews"][0]["author_name"] == "Awa N."
        assert "awa@example.com" not in str(public)
        # Payload public : réglages et note moyenne, sans donnée personnelle.
        payload = run(server.build_public_ecommerce_payload(account_doc))
        assert payload["site"]["customer_accounts"]["enabled"] is True
        assert payload["products"][0]["reviews"] == {"count": 1, "average": 5.0}
        assert "awa@example.com" not in str(payload)
