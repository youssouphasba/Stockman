"""Collections réelles et pages politiques : slug, sélection, vues publiques."""

import asyncio
import os
import sys
from datetime import datetime, timezone

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, os.path.dirname(__file__))

import ecommerce_collections as collections  # noqa: E402
from ecommerce_catalog import PublicCatalog  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402

NOW = datetime(2026, 12, 19, 10, 0, tzinfo=timezone.utc)
LATER = datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc)


def test_slugify_accents_ligatures_and_punctuation():
    assert collections.slugify("Épicerie fine & Cie !") == "epicerie-fine-cie"
    assert collections.slugify("Œufs — Ça alors") == "oeufs-ca-alors"
    assert collections.slugify("  Nouveautés 2026  ") == "nouveautes-2026"
    assert collections.slugify("!!!") == ""


def test_normalize_derives_slug_from_title_and_sorts():
    result = collections.normalize_collections([
        {"title": "Soldes d'été", "sort_order": 2},
        {"title": "Nouveautés", "slug": "Nouveautés !", "sort_order": 1},
    ], previous=[], now=NOW)
    assert [item["slug"] for item in result] == ["nouveautes", "soldes-d-ete"]
    assert all(item["id"].startswith("col_") for item in result)
    assert all(item["enabled"] is True and item["template"] == "default" for item in result)
    assert all(item["updated_at"] == NOW.isoformat() for item in result)


def test_normalize_rejects_duplicate_and_reserved_slugs():
    with pytest.raises(collections.CollectionError):
        collections.normalize_collections([
            {"title": "Été", "slug": "ete"},
            {"title": "Ete bis", "slug": "Été"},
        ])
    for reserved in ("collections", "cart", "policies", "checkout"):
        with pytest.raises(collections.CollectionError):
            collections.normalize_collections([{"title": "X", "slug": reserved}])


def test_normalize_limits_and_image_url():
    with pytest.raises(collections.CollectionError):
        collections.normalize_collections([{"title": "X"}] * (collections.MAX_COLLECTIONS + 1))
    with pytest.raises(collections.CollectionError):
        collections.normalize_collections([{
            "title": "X",
            "product_ids": [f"p{i}" for i in range(collections.MAX_PRODUCT_IDS + 1)],
        }])
    with pytest.raises(collections.CollectionError):
        collections.normalize_collections([{"title": "X", "image_url": "javascript:alert(1)"}])
    with pytest.raises(collections.CollectionError):
        collections.normalize_collections([{"title": "X", "image_url": "data:image/png;base64,AAAA"}])
    ok = collections.normalize_collections([
        {"title": "A", "image_url": "https://example.com/a.jpg"},
        {"title": "B", "image_url": "/api/public/ecommerce/media/med_x/640.webp"},
    ])
    assert ok[0]["image_url"].startswith("https://")
    assert ok[1]["image_url"].startswith("/api/")


def test_normalize_dedupes_ids_keeps_manual_order():
    result = collections.normalize_collections([{
        "title": "Choix",
        "product_ids": ["p2", "p1", "p2", ""],
        "category_ids": "c1, c2;c1",
    }])
    assert result[0]["product_ids"] == ["p2", "p1"]
    assert result[0]["category_ids"] == ["c1", "c2"]


def test_updated_at_kept_when_unchanged_bumped_when_changed():
    first = collections.normalize_collections(
        [{"id": "col_1", "title": "Été"}], previous=[], now=NOW)
    same = collections.normalize_collections(
        [{"id": "col_1", "title": "Été"}], previous=first, now=LATER)
    assert same[0]["updated_at"] == NOW.isoformat()
    changed = collections.normalize_collections(
        [{"id": "col_1", "title": "Été", "description": "Nouveau texte"}],
        previous=first, now=LATER)
    assert changed[0]["updated_at"] == LATER.isoformat()


def test_select_products_manual_order_then_categories_no_duplicates():
    products = [
        {"product_id": "p1", "category_id": "c1"},
        {"product_id": "p2", "category_id": "c2"},
        {"product_id": "p3", "category_id": "c1"},
        {"product_id": "p4", "category_id": "c9"},
    ]
    collection = {"product_ids": ["p3", "p1", "absent"], "category_ids": ["c1", "c2"]}
    selected = collections.select_products(collection, products)
    assert [item["product_id"] for item in selected] == ["p3", "p1", "p2"]
    # Sans choix, la collection est vide : jamais tout le catalogue.
    assert collections.select_products({"product_ids": [], "category_ids": []}, products) == []


def test_public_views_hide_raw_ids_and_disabled():
    stored = collections.normalize_collections([
        {"id": "col_1", "title": "Été", "product_ids": ["p1"], "category_ids": ["c1"]},
        {"id": "col_2", "title": "Brouillon", "enabled": False},
    ], previous=[], now=NOW)
    view = collections.public_collections_view(stored, {"col_1": 7})
    assert len(view) == 1
    assert view[0]["product_count"] == 7
    assert "product_ids" not in view[0] and "category_ids" not in view[0]
    assert collections.find_public_collection(stored, "ete")["id"] == "col_1"
    assert collections.find_public_collection(stored, "brouillon") is None
    assert collections.find_public_collection(stored, "inconnue") is None


def test_policies_defaults_empty_disabled_and_no_invented_text():
    policies = collections.normalize_policies({}, previous={}, now=NOW)
    assert list(policies) == list(collections.POLICY_KEYS)
    assert all(item["body"] == "" and item["enabled"] is False for item in policies.values())
    assert all(item["updated_at"] is None for item in policies.values())
    assert collections.public_policies_view(policies) == {}


def test_policies_enabled_requires_body_and_unknown_key_refused():
    with pytest.raises(collections.CollectionError):
        collections.normalize_policies({"terms": {"enabled": True, "body": "  "}})
    with pytest.raises(collections.CollectionError):
        collections.normalize_policies({"cgv": {"body": "Texte"}})
    with pytest.raises(collections.CollectionError):
        collections.normalize_policies(
            {"terms": {"body": "x" * (collections.POLICY_BODY_MAX + 1)}})


def test_policies_public_view_and_updated_at():
    first = collections.normalize_policies(
        {"returns": {"title": "Retours", "body": "30 jours.", "enabled": True}},
        previous=collections.normalize_policies({}), now=NOW)
    view = collections.public_policies_view(first)
    assert list(view) == ["returns"]
    assert view["returns"]["body"] == "30 jours."
    assert view["returns"]["updated_at"] == NOW.isoformat()
    same = collections.normalize_policies(
        {"returns": {"title": "Retours", "body": "30 jours.", "enabled": True}},
        previous=first, now=LATER)
    assert same["returns"]["updated_at"] == NOW.isoformat()
    assert same["terms"]["updated_at"] is None


def test_sitemap_entries_only_enabled_with_dates():
    account = {
        "ecommerce_collections": [
            {"id": "col_1", "title": "Été", "updated_at": NOW.isoformat()},
            {"id": "col_2", "title": "Brouillon", "enabled": False},
        ],
        "ecommerce_policies": {
            "legal": {"title": "Mentions", "body": "Texte.", "enabled": True,
                      "updated_at": NOW.isoformat()},
            "terms": {"title": "CGV", "body": "Texte.", "enabled": False},
        },
    }
    entries = collections.sitemap_entries(account)
    assert entries["collections"] == [{"slug": "ete", "updated_at": NOW.isoformat()}]
    assert entries["policies"] == [
        {"key": "legal", "slug": "legal", "updated_at": NOW.isoformat()}]


def _product(product_id, name, category_id=None, **extra):
    doc = {
        "product_id": product_id, "name": name, "user_id": "owner",
        "store_id": "store", "selling_price": 1000, "quantity": 3,
        "unit": "piece", "is_active": True, "category_id": category_id,
        "updated_at": NOW, "created_at": NOW,
    }
    doc.update(extra)
    return doc


def test_catalog_selection_page_manual_order_pagination_and_visibility():
    async def scenario():
        db = FakeDatabase()
        await db.products.insert_many([
            _product("p1", "Banane", "c1"),
            _product("p2", "Ananas", "c1"),
            _product("p3", "Citron", "c2"),
            _product("p4", "Datte", "c1", quantity=0),       # rupture : masqué
            _product("p5", "Figue", "c1", is_active=False),  # inactif : masqué
            _product("p6", "Grenade", "c9"),                 # hors sélection
        ])
        catalog = PublicCatalog(db)
        page = await catalog.list_selection_page(
            "owner", "store", False, "boutique",
            product_ids=["p3", "p1"], category_ids=["c1"], offset=0, limit=2)
        assert [item["product_id"] for item in page["products"]] == ["p3", "p1"]
        assert page["total"] == 3 and page["has_more"] is True
        page2 = await catalog.list_selection_page(
            "owner", "store", False, "boutique",
            product_ids=["p3", "p1"], category_ids=["c1"], offset=2, limit=2)
        assert [item["product_id"] for item in page2["products"]] == ["p2"]
        assert page2["has_more"] is False
        count = await catalog.count_selection(
            "owner", "store", False, ["p3", "p1"], ["c1"])
        assert count == 3
        # Rupture affichée si le commerçant l'a demandé.
        shown = await catalog.count_selection("owner", "store", True, [], ["c1"])
        assert shown == 3  # p1, p2, p4 (p5 inactif reste masqué)
        # Sélection vide : aucun produit, jamais tout le catalogue.
        empty = await catalog.list_selection_page(
            "owner", "store", False, "boutique", product_ids=[], category_ids=[])
        assert empty["total"] == 0 and empty["products"] == []
        assert await catalog.count_selection("owner", "store", False, [], []) == 0

    asyncio.run(scenario())


def test_server_public_payloads_and_merchant_endpoints():
    """Boutique publique, page collection, plan du site et réglages commerçant."""
    from starlette.requests import Request

    os.environ.setdefault("USE_MOCK_DB", "true")
    os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
    import server

    fake = FakeDatabase()
    original_db = server.db
    original_catalog_db = server.ecommerce_public_catalog.db
    server.db = fake
    server.ecommerce_public_catalog.db = fake
    account = {
        "account_id": "acc_col", "owner_user_id": "owner_col",
        "ecommerce_enabled": True, "ecommerce_slug": "boutique-col",
        "ecommerce_default_store_id": "store_col", "currency": "EUR",
        "country_code": "FR",
        "ecommerce_collections": collections.normalize_collections([
            {"id": "col_ete", "title": "Soldes d'été", "product_ids": ["p2"],
             "category_ids": ["c1"]},
            {"id": "col_off", "title": "Brouillon", "enabled": False},
        ], previous=[], now=NOW),
        "ecommerce_policies": collections.normalize_policies({
            "returns": {"body": "Retours sous 30 jours.", "enabled": True},
            "terms": {"body": "Texte masqué.", "enabled": False},
        }, previous=collections.normalize_policies({}), now=NOW),
    }

    async def seed():
        await fake.business_accounts.insert_one(account)
        await fake.stores.insert_one({
            "store_id": "store_col", "user_id": "owner_col",
            "name": "Boutique Col", "currency": "EUR"})
        await fake.users.insert_one({
            "user_id": "owner_col", "name": "Commerçante",
            "email": "owner-col@example.com", "active_store_id": "store_col",
            "store_ids": ["store_col"], "plan": "enterprise"})
        await fake.products.insert_many([
            {**_product("p1", "Banane", "c1"), "user_id": "owner_col", "store_id": "store_col"},
            {**_product("p2", "Citron", "c2"), "user_id": "owner_col", "store_id": "store_col"},
        ])

    asyncio.run(seed())
    try:
        payload = asyncio.run(server.build_public_ecommerce_payload(dict(account)))
        assert [item["slug"] for item in payload["collections"]] == ["soldes-d-ete"]
        assert payload["collections"][0]["product_count"] == 2
        assert "product_ids" not in payload["collections"][0]
        assert list(payload["policies"]) == ["returns"]
        assert payload["policies"]["returns"]["body"] == "Retours sous 30 jours."

        page = asyncio.run(server.build_public_collection_payload(
            dict(account), "soldes-d-ete", sort="manual", offset=0, limit=48))
        assert [item["product_id"] for item in page["products"]] == ["p2", "p1"]
        assert page["collection"]["product_count"] == 2 and page["total"] == 2

        with pytest.raises(server.HTTPException) as excinfo:
            asyncio.run(server.build_public_collection_payload(
                dict(account), "brouillon", sort="manual", offset=0, limit=48))
        assert excinfo.value.status_code == 404

        sitemap = asyncio.run(server.build_public_sitemap_payload(dict(account)))
        assert sitemap["collections"] == [
            {"slug": "soldes-d-ete", "updated_at": NOW.isoformat()}]
        assert sitemap["policies"] == [
            {"key": "returns", "slug": "returns", "updated_at": NOW.isoformat()}]

        user = server.User(
            user_id="owner_col", email="owner-col@example.com", name="Commerçante",
            created_at=NOW, role="shopkeeper", active_store_id="store_col",
            store_ids=["store_col"], account_roles=["org_admin"],
            plan="enterprise", effective_plan="enterprise",
            subscription_plan="enterprise", effective_subscription_status="active",
            can_write_data=True, country_code="FR", currency="EUR")
        request = Request({"type": "http", "method": "PUT", "path": "/",
                           "headers": [], "client": ("127.0.0.1", 12345),
                           "server": ("test", 80), "scheme": "http"})
        saved = asyncio.run(server.update_ecommerce_collections(
            server.EcommerceCollectionsRequest(collections=[
                {"title": "Nouveautés", "category_ids": ["c1"]}]),
            request, user))
        assert saved["collections"][0]["slug"] == "nouveautes"
        stored = asyncio.run(fake.business_accounts.find_one(
            {"account_id": "acc_col"}, {"_id": 0}))
        assert stored["ecommerce_collections"][0]["slug"] == "nouveautes"

        saved_policies = asyncio.run(server.update_ecommerce_policies(
            server.EcommercePoliciesRequest(policies={
                "legal": {"body": "Mentions de la boutique.", "enabled": True}}),
            request, user))
        assert saved_policies["policies"]["legal"]["enabled"] is True
        assert saved_policies["policies"]["legal"]["updated_at"] is not None
        fetched = asyncio.run(server.get_ecommerce_policies(request, user))
        assert fetched["policies"]["legal"]["body"] == "Mentions de la boutique."
    finally:
        server.db = original_db
        server.ecommerce_public_catalog.db = original_catalog_db
