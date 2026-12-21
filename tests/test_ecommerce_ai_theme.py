# -*- coding: utf-8 -*-
"""Tests du contrat enrichi et de l'assistant IA économique des thèmes e-commerce."""

import asyncio
import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_themes  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from services import ecommerce_ai_theme_service  # noqa: E402


def test_enriched_contract_parity_and_validation():
    backend_bytes = (BACKEND_DIR / "ecommerce_theme_contract.json").read_bytes()
    web_bytes = (ROOT / "web-app" / "src" / "lib" / "ecommerceThemeContract.json").read_bytes()
    assert backend_bytes == web_bytes

    doc = ecommerce_themes.instantiate_model("atelier", {"site_name": "Atelier Dakar", "brand_color": "#0F766E"})
    doc["global_settings"].update({
        "secondary_color": "#D97706",
        "color_scheme": "sand",
        "button_style": "outline",
        "section_spacing": "airy",
        "card_image_ratio": "portrait",
        "transparent_header": True,
        "show_payment_badges": True,
        "instagram_url": "https://instagram.com/atelierdakar",
    })
    doc["pages"][0]["sections"].append({
        "id": "trust-main",
        "type": "trust-bar",
        "type_version": 1,
        "settings": {"heading": "Nos garanties", "surface_tone": "tinted"},
        "blocks": [{
            "id": "t-1",
            "type": "trust-item",
            "type_version": 1,
            "settings": {"icon": "card", "title": "Orange Money & Wave", "text": "Paiement direct simple."},
        }],
    })
    doc["pages"][0]["sections"].append({
        "id": "star-prod",
        "type": "featured-product",
        "type_version": 1,
        "settings": {"badge": "Coup de cœur", "product_query": "robe", "surface_tone": "contrast"},
        "blocks": [],
    })
    for sec in doc["pages"][0]["sections"]:
        if sec["type"] == "product-grid":
            sec["settings"]["sort"] = "best_sellers"
            sec["settings"]["pinned_products"] = "Sac, Robe"
    for page in doc["pages"]:
        if page["kind"] == "catalog":
            page["sections"][0]["settings"]["default_sort"] = "newest"
    validated = ecommerce_themes.validate_theme_document(doc)
    assert validated["global_settings"]["color_scheme"] == "sand"
    assert validated["global_settings"]["button_style"] == "outline"


def test_extract_dominant_colors_from_logo_bytes():
    img = Image.new("RGBA", (64, 64), (255, 255, 255, 255))
    for x in range(10, 50):
        for y in range(10, 40):
            img.putpixel((x, y), (220, 40, 60, 255))
    for x in range(15, 45):
        for y in range(42, 58):
            img.putpixel((x, y), (20, 120, 210, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    colors = ecommerce_ai_theme_service.extract_dominant_colors_from_bytes(buf.getvalue())
    assert colors is not None
    assert colors["brand_color"].startswith("#")
    assert colors["secondary_color"].startswith("#")
    assert colors["brand_color"] != colors["secondary_color"]


def test_ai_generation_gemini_and_fallback_and_apply():
    fake_gemini = SimpleNamespace(
        generate_content=lambda _prompt: SimpleNamespace(
            text=json.dumps({
                "model_id": "eclat",
                "brand_color": "#881337",
                "secondary_color": "#D97706",
                "color_scheme": "sand",
                "font_pairing": "editorial",
                "corner_style": "rounded",
                "button_style": "soft",
                "section_spacing": "airy",
                "card_image_ratio": "portrait",
                "announcement_text": "Livraison express sur Dakar",
                "hero_heading": "Soins naturels du Sénégal",
                "hero_subheading": "Des formules authentiques et artisanales.",
                "hero_button_label": "Voir les soins",
                "footer_text": "Boutique Sénégal · Livraison rapide",
                "trust_items": [
                    {"icon": "truck", "title": "Livraison 24h", "text": "Partout à Dakar"},
                    {"icon": "card", "title": "Orange Money", "text": "Paiement direct"},
                    {"icon": "whatsapp", "title": "Conseils", "text": "Réponse rapide"},
                ],
                "faq_items": [
                    {"question": "Comment payer ?", "answer": "Par Orange Money, Wave ou à la livraison."},
                ],
            })
        )
    )

    plan = asyncio.run(ecommerce_ai_theme_service.generate_ai_theme_plan(
        store_name="Natura Dakar",
        prompt="Cosmétiques naturels chaleureux",
        product_names=["Savon Karité", "Huile Baobab"],
        categories=["Soins", "Huiles"],
        gemini_model=fake_gemini,
        extracted_colors={"brand_color": "#115E59", "secondary_color": "#F59E0B"},
    ))
    assert plan["source"] == "gemini"
    assert plan["model_id"] == "eclat"
    # Couleurs extraites du logo respectées en priorité
    assert plan["brand_color"] == "#115E59"
    assert plan["secondary_color"] == "#F59E0B"

    base_doc = ecommerce_themes.instantiate_model("eclat", {"site_name": "Natura Dakar", "logo_asset_id": "med_0123456789abcdef01234567"})
    # Mode structure éditable (Enterprise web) : ajoute trust-bar et conserve logo_asset_id
    doc_enterprise = ecommerce_ai_theme_service.apply_ai_plan_to_document(base_doc, plan, can_edit_structure=True)
    assert doc_enterprise["global_settings"]["logo_asset_id"] == "med_0123456789abcdef01234567"
    home_types = [s["type"] for s in doc_enterprise["pages"][0]["sections"]]
    assert "trust-bar" in home_types

    # Mode guidé (mobile Starter/Pro) : valide aussi sans ajout de section
    doc_guided = ecommerce_ai_theme_service.apply_ai_plan_to_document(base_doc, plan, can_edit_structure=False)
    home_guided_types = [s["type"] for s in doc_guided["pages"][0]["sections"]]
    assert "trust-bar" not in home_guided_types

    # Repli déterministe si Gemini renvoie invalide
    broken_gemini = SimpleNamespace(generate_content=lambda _p: SimpleNamespace(text="pas du json"))
    fallback_plan = asyncio.run(ecommerce_ai_theme_service.generate_ai_theme_plan(
        store_name="Tech Dakar",
        prompt="Boutique électronique sombre",
        product_names=["Écouteurs"],
        categories=["Audio"],
        gemini_model=broken_gemini,
    ))
    assert fallback_plan["source"] == "fallback"
    assert fallback_plan["color_scheme"] == "midnight"


def test_ai_theme_quota_limits():
    db = FakeDatabase()
    q0 = asyncio.run(ecommerce_ai_theme_service.get_ai_theme_quota(db, "owner_starter", "starter"))
    assert q0["limit"] == 5
    assert q0["remaining"] == 5

    q_ent = asyncio.run(ecommerce_ai_theme_service.get_ai_theme_quota(db, "owner_ent", "enterprise"))
    assert q_ent["limit"] == 15

    for _ in range(5):
        asyncio.run(ecommerce_ai_theme_service.record_ai_theme_usage(db, "owner_starter", "ma-boutique", "starter"))

    q_end = asyncio.run(ecommerce_ai_theme_service.get_ai_theme_quota(db, "owner_starter", "starter"))
    assert q_end["used"] == 5
    assert q_end["remaining"] == 0


def test_restaurant_models_and_ai_choices_are_real_and_customisable():
    expected = {
        "restaurant-braise": ("dark", "condensed", "extra-large", "editorial"),
        "restaurant-table": ("cream", "editorial", "large", "list"),
        "restaurant-comptoir": ("light", "friendly", "large", "cards"),
    }
    for model_id, (scheme, font, heading_scale, menu_layout) in expected.items():
        document = ecommerce_themes.instantiate_model(model_id, {"site_name": "Chez Awa"})
        settings = document["global_settings"]
        assert (settings["color_scheme"], settings["font_pairing"], settings["heading_scale"]) == (scheme, font, heading_scale)
        assert settings["brand_color"].startswith("#")
        assert settings["secondary_color"].startswith("#")
        home = next(page for page in document["pages"] if page["kind"] == "home")
        menu = next(section for section in home["sections"] if section["type"] == "restaurant-menu")
        assert menu["settings"]["layout"] == menu_layout
        assert menu["settings"]["show_stock"] is True
        guided = ecommerce_themes.CONTRACT["models"][model_id]["guided_settings"]
        assert {"brand_color", "secondary_color", "color_scheme", "font_pairing", "heading_scale"} <= set(guided["global"])
        assert {"layout", "show_categories", "show_descriptions", "show_stock", "pinned_products"} <= set(guided["sections"]["restaurant-menu"])

    # La couleur réelle du restaurateur remplace le défaut du modèle.
    document = ecommerce_themes.instantiate_model("restaurant-braise", {"brand_color": "#123456"})
    assert document["global_settings"]["brand_color"] == "#123456"

    cases = [
        ("Restaurant grill sombre, grande typographie", "restaurant-braise", "condensed"),
        ("Restaurant clair et élégant, table gastronomique", "restaurant-table", "editorial"),
        ("Fast-food burger et tacos au comptoir", "restaurant-comptoir", "friendly"),
    ]
    for prompt, model_id, font in cases:
        plan = asyncio.run(ecommerce_ai_theme_service.generate_ai_theme_plan(
            store_name="Chez Awa", prompt=prompt, product_names=[], categories=[], gemini_model=None,
        ))
        assert plan["model_id"] == model_id
        assert plan["font_pairing"] == font
        assert plan["heading_scale"] in ecommerce_ai_theme_service.HEADING_SCALES
