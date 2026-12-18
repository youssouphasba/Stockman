"""Livraison générique et promotions : le serveur juge zones, tarifs et éligibilité."""

import os
import sys
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import ecommerce_promotions as promos
import ecommerce_shipping as shipping


def settings():
    return shipping.normalize_settings({
        "enabled": True,
        "zones": [
            {"id": "fr", "name": "France", "countries": ["FR"]},
            {"id": "paris", "name": "Paris", "countries": ["FR"], "cities": ["Paris"], "postal_prefixes": ["75"]},
            {"id": "dakar", "name": "Dakar", "countries": ["SN"], "cities": ["Dakar"]},
            {"id": "sn", "name": "Sénégal", "countries": ["SN"]},
        ],
        "rates": [
            {"id": "fr-flat", "zone_id": "fr", "name": "Standard", "kind": "flat", "price": 4.99, "free_over": 50},
            {"id": "paris-flat", "zone_id": "paris", "name": "Paris express", "kind": "flat", "price": 2.5},
            {"id": "dakar-flat", "zone_id": "dakar", "name": "Dakar", "kind": "flat", "price": 1000},
            {"id": "sn-weight", "zone_id": "sn", "name": "Au poids", "kind": "weight", "price": 2000, "max_weight_kg": 2},
            {"id": "sn-cart", "zone_id": "sn", "name": "Gros panier", "kind": "cart", "price": 0, "min_cart": 20000},
        ],
        "pickup": {"enabled": True, "name": "Retrait boutique", "address": "Rue 1", "fee": 0},
        "local": {"enabled": True, "name": "Livraison locale", "cities": ["Dakar"], "fee": 500, "free_over": 10000},
    })


def test_postal_and_city_zone_beats_country_zone():
    result = shipping.quote(settings(), {"country": "FR", "city": "Paris", "postal_code": "75001"},
                            subtotal_cents=3000, total_weight_kg=1)
    names = [option["name"] for option in result["options"]]
    assert "Paris express" in names and "Standard" not in names
    assert "Retrait boutique" in names


def test_country_zone_and_free_over_remaining():
    result = shipping.quote(settings(), {"country": "FR", "city": "Lyon", "postal_code": "69001"},
                            subtotal_cents=3000, total_weight_kg=1)
    standard = next(option for option in result["options"] if option["name"] == "Standard")
    assert standard["fee_cents"] == 499
    assert standard["remaining_for_free_cents"] == 2000
    result = shipping.quote(settings(), {"country": "FR", "city": "Lyon", "postal_code": "69001"},
                            subtotal_cents=5000, total_weight_kg=1)
    standard = next(option for option in result["options"] if option["name"] == "Standard")
    assert standard["fee_cents"] == 0 and standard["free"] is True


def test_senegal_city_local_and_weight_rate_needs_weight():
    result = shipping.quote(settings(), {"country": "SN", "city": "dakar"}, subtotal_cents=1500000, total_weight_kg=None)
    names = [option["name"] for option in result["options"]]
    assert "Dakar" in names and "Livraison locale" in names and "Au poids" not in names
    local = next(option for option in result["options"] if option["kind"] == "local")
    assert local["fee_cents"] == 0  # franco saisi à 10 000 atteint
    result = shipping.quote(settings(), {"country": "SN", "city": "Thiès"}, subtotal_cents=100000, total_weight_kg=1.5)
    assert [option["name"] for option in result["options"]] == ["Retrait boutique", "Au poids"]


def test_cart_rate_and_refusal_of_unoffered_option():
    result = shipping.quote(settings(), {"country": "SN", "city": "Thiès"}, subtotal_cents=2500000, total_weight_kg=None)
    assert "Gros panier" in [option["name"] for option in result["options"]]
    with pytest.raises(shipping.ShippingError):
        shipping.choose(settings(), "paris-flat", {"country": "SN", "city": "Thiès"},
                        subtotal_cents=1000, total_weight_kg=1)
    with pytest.raises(shipping.ShippingError):
        shipping.choose(settings(), "fr-flat", {"country": "BE", "city": "Bruxelles"},
                        subtotal_cents=1000, total_weight_kg=1)


def test_no_invented_amounts():
    with pytest.raises(shipping.ShippingError):
        shipping.normalize_settings({"enabled": True, "pickup": {"enabled": True, "name": "Retrait"}})
    with pytest.raises(shipping.ShippingError):
        shipping.normalize_settings({
            "enabled": True,
            "zones": [{"id": "fr", "name": "France", "countries": ["FR"]}],
            "rates": [{"zone_id": "fr", "name": "Standard", "kind": "flat"}],
        })


def lines():
    return [
        {"product_id": "p1", "category_id": "c1", "quantity": 2, "total_cents": 10000},
        {"product_id": "p2", "category_id": "c2", "quantity": 1, "total_cents": 5000},
    ]


def promotions():
    now = datetime.now(timezone.utc)
    return promos.normalize_promotions([
        {"id": "code10", "title": "-10 %", "kind": "percent", "value": 10, "code": "BIENVENUE"},
        {"id": "auto", "title": "Livraison offerte dès 100", "kind": "free_shipping", "automatic": True, "min_subtotal": 100},
        {"id": "expired", "title": "Ancienne", "kind": "fixed", "value": 5, "code": "VIEUX",
         "ends_at": (now - timedelta(days=1)).isoformat()},
    ])


def test_code_percent_exact_cents_and_automatic_free_shipping_not_combined_by_default():
    result = promos.evaluate(promotions(), lines(), delivery_fee_cents=499, code="bienvenue")
    # Non cumulables par défaut : -10 % (1 500) vaut mieux que la livraison offerte (499).
    assert result["discount_cents"] == 1500
    assert result["shipping_discount_cents"] == 0
    assert [d["code"] for d in result["discounts"]] == ["BIENVENUE"]


def test_combinable_promotions_stack():
    items = promos.normalize_promotions([
        {"id": "a", "title": "-10 %", "kind": "percent", "value": 10, "code": "A10", "combinable": True},
        {"id": "b", "title": "Livraison offerte", "kind": "free_shipping", "automatic": True, "combinable": True},
    ])
    result = promos.evaluate(items, lines(), delivery_fee_cents=499, code="A10")
    assert result["discount_cents"] == 1500
    assert result["shipping_discount_cents"] == 499


def test_invalid_and_expired_code_messages():
    with pytest.raises(promos.PromoError, match="n'existe pas"):
        promos.evaluate(promotions(), lines(), delivery_fee_cents=0, code="INCONNU")
    with pytest.raises(promos.PromoError, match="terminée"):
        promos.evaluate(promotions(), lines(), delivery_fee_cents=0, code="VIEUX")


def test_scope_minimum_quantity_and_limits():
    items = promos.normalize_promotions([
        {"id": "cat", "title": "-20 % catégorie", "kind": "percent", "value": 20, "code": "CAT",
         "category_ids": ["c1"], "min_quantity": 2, "usage_limit_total": 3, "usage_limit_per_customer": 1},
    ])
    result = promos.evaluate(items, lines(), delivery_fee_cents=0, code="CAT",
                             usage_totals={"cat": 2}, usage_customer={"cat": 0}, has_customer_identity=True)
    assert result["discount_cents"] == 2000  # 20 % des seuls articles de la catégorie
    with pytest.raises(promos.PromoError, match="limite d'utilisation"):
        promos.evaluate(items, lines(), delivery_fee_cents=0, code="CAT",
                        usage_totals={"cat": 3}, usage_customer={"cat": 0}, has_customer_identity=True)
    with pytest.raises(promos.PromoError, match="déjà utilisé"):
        promos.evaluate(items, lines(), delivery_fee_cents=0, code="CAT",
                        usage_totals={"cat": 1}, usage_customer={"cat": 1}, has_customer_identity=True)
    with pytest.raises(promos.PromoError, match="e-mail ou votre téléphone"):
        promos.evaluate(items, lines(), delivery_fee_cents=0, code="CAT")


def test_fixed_discount_capped_at_eligible_subtotal():
    items = promos.normalize_promotions([
        {"id": "big", "title": "-500", "kind": "fixed", "value": 500, "code": "BIG", "product_ids": ["p2"]},
    ])
    result = promos.evaluate(items, lines(), delivery_fee_cents=0, code="BIG")
    assert result["discount_cents"] == 5000


def _server_with_shop():
    """Serveur branché sur la fausse base des tests, boutique FR avec livraison et code."""
    import asyncio
    from unittest.mock import AsyncMock, patch

    os.environ.setdefault("USE_MOCK_DB", "true")
    os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
    sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
    import server
    from fake_mongo import FakeDatabase

    fake = FakeDatabase()
    server.db = fake
    account = {
        "account_id": "acc1", "owner_user_id": "owner1", "ecommerce_enabled": True,
        "ecommerce_slug": "boutique", "ecommerce_default_store_id": "store1",
        "currency": "EUR", "country_code": "FR",
        "ecommerce_shipping": settings(),
        "ecommerce_promotions": promos.normalize_promotions([
            {"id": "code10", "title": "-10 %", "kind": "percent", "value": 10,
             "code": "BIENVENUE", "usage_limit_total": 1},
        ]),
    }

    async def seed():
        await fake.business_accounts.insert_one(account)
        await fake.stores.insert_one({"store_id": "store1", "user_id": "owner1", "name": "Boutique", "currency": "EUR"})
        await fake.users.insert_one({"user_id": "owner1", "name": "Commerçant", "email": "owner@example.com"})
        await fake.products.insert_one({
            "product_id": "p1", "user_id": "owner1", "store_id": "store1", "name": "Produit",
            "selling_price": 20, "compare_at_price": 25, "weight_kg": 0.5, "quantity": 10,
            "category_id": "c1", "unit": "pièce", "is_active": True, "variants": [],
        })

    asyncio.run(seed())
    patches = [
        patch.object(server.notification_service, "notify_user", new=AsyncMock()),
        patch.object(server.notification_service, "send_email_notification", new=AsyncMock()),
    ]
    for item in patches:
        item.start()
    from starlette.requests import Request
    request = Request({"type": "http", "method": "POST", "path": "/", "headers": [],
                       "client": ("127.0.0.1", 12345), "server": ("test", 80), "scheme": "http"})
    return server, fake, patches, request


def test_quote_and_order_recalculate_and_consume_limit_once():
    import asyncio

    server, fake, patches, request = _server_with_shop()
    try:
        quote_payload = server.PublicCheckoutQuoteRequest(
            items=[{"product_id": "p1", "quantity": 2}],
            destination={"country": "FR", "city": "Lyon", "postal_code": "69001"},
            delivery_option_id="fr-flat", promo_code="BIENVENUE",
            customer_email="client@example.com",
        )
        quote = asyncio.run(server.public_ecommerce_checkout_quote(request, quote_payload, slug="boutique"))
        # 40,00 - 10 % (4,00) + livraison 4,99 = 40,99, en centimes exacts.
        assert quote["amount_due_cents"] == 4099
        assert quote["discount_cents"] == 400

        order_payload = server.PublicEcommerceOrderCreate(
            customer_name="Cliente Test", customer_email="client@example.com",
            customer_address="1 rue de la Paix, Lyon",
            items=[{"product_id": "p1", "quantity": 2}],
            delivery={"provider": "merchant", "option_id": "fr-flat",
                      "destination": {"country": "FR", "city": "Lyon", "postal_code": "69001",
                                      "address": "1 rue de la Paix, Lyon"}},
            promo_code="BIENVENUE",
        )
        response = asyncio.run(server.create_public_ecommerce_order(request, order_payload, slug="boutique"))
        assert response.amount_due == 40.99
        assert response.discount_amount == 4.0
        assert response.delivery_fee == 4.99
        orders = fake.ecommerce_orders.docs
        assert len(orders) == 1
        assert orders[0]["discounts"][0]["code"] == "BIENVENUE"
        assert orders[0]["delivery"]["name"] == "Standard"

        # Limite totale de 1 déjà consommée : le second usage est refusé clairement.
        with pytest.raises(Exception) as excinfo:
            asyncio.run(server.create_public_ecommerce_order(request, order_payload, slug="boutique"))
        assert "limite" in str(getattr(excinfo.value, "detail", excinfo.value))
        assert len(fake.ecommerce_orders.docs) == 1
    finally:
        for item in patches:
            item.stop()


def test_order_refuses_unoffered_merchant_option_and_missing_choice():
    import asyncio

    server, fake, patches, request = _server_with_shop()
    try:
        base = dict(
            customer_name="Cliente Test", customer_email="client@example.com",
            customer_address="1 rue de la Paix",
            items=[{"product_id": "p1", "quantity": 1}],
        )
        unoffered = server.PublicEcommerceOrderCreate(
            **base,
            delivery={"provider": "merchant", "option_id": "paris-flat",
                      "destination": {"country": "FR", "city": "Lyon", "postal_code": "69001",
                                      "address": "1 rue de la Paix"}},
        )
        with pytest.raises(Exception) as excinfo:
            asyncio.run(server.create_public_ecommerce_order(request, unoffered, slug="boutique"))
        assert "pas proposé" in str(getattr(excinfo.value, "detail", excinfo.value))

        missing = server.PublicEcommerceOrderCreate(**base)
        with pytest.raises(Exception) as excinfo:
            asyncio.run(server.create_public_ecommerce_order(request, missing, slug="boutique"))
        assert "Choisissez un mode de livraison" in str(getattr(excinfo.value, "detail", excinfo.value))
        assert fake.ecommerce_orders.docs == []
    finally:
        for item in patches:
            item.stop()
