"""Vitesse et accessibilité de la vitrine : pagination serveur, images WebP,
dialogues modaux au clavier, contrastes des palettes et de Basic."""
import asyncio
import base64
import io
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_catalog  # noqa: E402
from ecommerce_catalog import PublicCatalog, resize_product_image, search_pattern  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402

UPDATED = datetime(2026, 12, 1, tzinfo=timezone.utc)


def run(coro):
    return asyncio.run(coro)


def photo_uri(width=800, height=600):
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), (90, 60, 30)).save(buffer, format="JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def product(product_id, name, **extra):
    doc = {"product_id": product_id, "name": name, "user_id": "owner",
           "store_id": "store", "selling_price": 1000, "quantity": 3,
           "unit": "piece", "is_active": True, "updated_at": UPDATED,
           "created_at": UPDATED}
    doc.update(extra)
    return doc


def make_catalog():
    db = FakeDatabase()
    run(db.categories.insert_many([
        {"category_id": "cat_cafe", "user_id": "owner", "name": "Cafés"},
        {"category_id": "cat_sacs", "user_id": "owner", "name": "Sacs"},
    ]))
    docs = [product(f"prod_{index:03d}", f"Produit {index:03d}")
            for index in range(120)]
    docs += [
        product("prod_cafe", "Café en grains", category_id="cat_cafe",
                description="Moulu sur demande", selling_price=2500,
                image=photo_uri()),
        product("prod_sac", "Sac cuir", category_id="cat_sacs",
                selling_price=15000, quantity=0),
    ]
    run(db.products.insert_many(docs))
    return PublicCatalog(db)


def test_server_page_is_bounded_and_paginated():
    catalog = make_catalog()
    page = run(catalog.list_page("owner", "store", True, "boutique", limit=500))
    assert len(page["products"]) == ecommerce_catalog.PUBLIC_PAGE_LIMIT == 60
    assert page["total"] == 122 and page["has_more"] is True
    second = run(catalog.list_page("owner", "store", True, "boutique",
                                   offset=60, limit=48))
    assert len(second["products"]) == 48
    ids = {item["product_id"] for item in page["products"]}
    assert not ids & {item["product_id"] for item in second["products"]}
    facets = {item["name"]: item["count"] for item in page["categories"]}
    assert facets == {"Cafés": 1, "Sacs": 1}


def test_server_search_ignores_accents_and_filters():
    catalog = make_catalog()
    found = run(catalog.list_page("owner", "store", True, "boutique",
                                  query_text="cafe moulu"))
    assert [item["product_id"] for item in found["products"]] == ["prod_cafe"]
    by_category = run(catalog.list_page("owner", "store", True, "boutique",
                                        query_text="sacs"))
    assert [item["product_id"] for item in by_category["products"]] == ["prod_sac"]
    filtered = run(catalog.list_page(
        "owner", "store", True, "boutique", category="Cafés",
        max_price=3000, in_stock_only=True))
    assert [item["product_id"] for item in filtered["products"]] == ["prod_cafe"]
    unknown = run(catalog.list_page("owner", "store", True, "boutique",
                                    category="Inconnue"))
    assert unknown["products"] == [] and unknown["total"] == 0
    assert re.search(search_pattern("cafe"), "Café", re.IGNORECASE)


def test_product_image_webp_variants_and_srcset():
    catalog = make_catalog()
    page = run(catalog.list_page("owner", "store", True, "boutique",
                                 query_text="cafe"))
    item = page["products"][0]
    assert "320w" in item["image_srcset"] and "960w" in item["image_srcset"]
    image = run(catalog.read_image("owner", "store", True, "prod_cafe", width=320))
    assert image["media_type"] == "image/webp"
    with Image.open(io.BytesIO(image["data"])) as resized:
        assert resized.width == 320 and resized.format == "WEBP"
    # Jamais agrandie, largeur hors liste refusée.
    small = io.BytesIO()
    Image.new("RGB", (100, 80)).save(small, format="JPEG")
    assert resize_product_image(small.getvalue(), 320) is None
    assert resize_product_image(small.getvalue(), 123) is None


def _luminance(hex_color):
    value = int(hex_color[1:], 16)
    channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255]

    def channel(raw):
        normalized = raw / 255
        return normalized / 12.92 if normalized <= 0.03928 else ((normalized + 0.055) / 1.055) ** 2.4

    red, green, blue = [channel(raw) for raw in channels]
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast(first, second):
    light, dark = sorted([_luminance(first), _luminance(second)], reverse=True)
    return (light + 0.05) / (dark + 0.05)


def test_theme_palettes_meet_wcag_contrast():
    tokens = (ROOT / "web-app/src/storefront/tokens.ts").read_text()
    palettes = re.findall(
        r"(\w+): \{ bg: '(#[0-9A-Fa-f]{6})', surface: '(#[0-9A-Fa-f]{6})', "
        r"text: '(#[0-9A-Fa-f]{6})', muted: '(#[0-9A-Fa-f]{6})'", tokens)
    assert len(palettes) == 5
    for name, bg, surface, text, muted in palettes:
        assert contrast(text, bg) >= 4.5, name
        assert contrast(muted, bg) >= 4.5, name
        assert contrast(text, surface) >= 4.5, name
        assert contrast(muted, surface) >= 4.5, name
    assert "--sf-focus" in tokens


def test_dialogs_trap_focus_and_return_it():
    dialog = (ROOT / "web-app/src/storefront/dialog.ts").read_text()
    assert "event.key === 'Escape'" in dialog
    assert "event.shiftKey" in dialog and "last.focus()" in dialog
    assert "previouslyFocused.focus()" in dialog
    for relative in ("web-app/src/storefront/commerce-ui.tsx",
                     "web-app/src/storefront/layout.tsx",
                     "web-app/src/storefront/DenkmaDelivery.tsx",
                     "web-app/src/app/shop/[slug]/StorefrontClient.tsx"):
        source = (ROOT / relative).read_text()
        assert "useModalDialog" in source, relative
        assert 'aria-modal="true"' in source or "aria-modal={cartOpen" in source, relative


def test_basic_no_nested_interactive_article_and_readable_text():
    source = (ROOT / "web-app/src/app/shop/[slug]/StorefrontClient.tsx").read_text()
    assert 'role="button"' not in source
    assert "text-slate-400" not in source
    assert "readableTextOn" in source and "getBrandTextColor" in source
    assert "Aller au contenu" in source
    css = (ROOT / "web-app/src/app/globals.css").read_text()
    assert ".stockman-basic :focus-visible" in css


def test_no_full_catalog_redownload_after_server_render():
    for relative in ("web-app/src/storefront/ThemeStorefront.tsx",
                     "web-app/src/app/shop/[slug]/StorefrontClient.tsx"):
        source = (ROOT / relative).read_text()
        assert "sans re-télécharger tout le" in source, relative
        assert "if (initialPayload && !previewToken) return" in source, relative
