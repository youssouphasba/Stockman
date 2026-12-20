"""Campagnes publicitaires guidées : brouillon, budget du commerçant, export,
création API fermée sans permissions, disponibilités Sénégal / France."""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import ecommerce_ads_campaigns as campaigns

TODAY = date(2026, 12, 19)
PRODUCT = {"product_id": "prod_1", "name": "Sac en cuir", "selling_price": 15000}


def draft_data(**extra):
    data = {
        "provider": "facebook", "objective": "whatsapp_messages",
        "product_id": "prod_1", "budget_amount": 5000, "budget_type": "daily",
        "duration_days": 7, "target_countries": ["SN"],
    }
    data.update(extra)
    return data


def build(data=None, country="SN"):
    return campaigns.validate_draft(
        data or draft_data(), shop_country=country, product=PRODUCT,
        currency="XOF" if country == "SN" else "EUR",
        base_url="https://boutique.example", today=TODAY)


def expect_error(data, code, country="SN"):
    try:
        build(data, country)
    except campaigns.CampaignDraftError as exc:
        assert exc.code == code, exc.code
        return exc
    raise AssertionError(code)


def test_draft_facebook_whatsapp_senegal_with_merchant_budget():
    draft = build()
    assert draft["status"] == "draft"
    assert draft["budget_amount"] == 5000 and draft["budget_total"] == 35000
    assert draft["start_date"] == "2026-12-19" and draft["end_date"] == "2026-12-25"
    assert draft["destination_url"].startswith(
        "https://boutique.example/produit/prod_1?utm_source=facebook")
    assert "utm_campaign=" in draft["destination_url"]


def test_no_invented_budget_duration_or_zone():
    expect_error(draft_data(budget_amount=None), "budget_required")
    expect_error(draft_data(budget_amount=""), "budget_required")
    expect_error(draft_data(budget_amount=0), "budget_invalid")
    expect_error(draft_data(budget_type=None), "budget_type_required")
    expect_error(draft_data(duration_days=None), "duration_required")
    expect_error(draft_data(duration_days=0), "duration_invalid")
    expect_error(draft_data(duration_days=91), "duration_invalid")
    expect_error(draft_data(target_countries=[]), "target_country_required")
    expect_error(draft_data(target_countries=["Sénégal"]), "target_country_invalid")
    expect_error(draft_data(start_date="2026-12-01"), "start_date_past")


def test_senegal_google_youtube_without_shopping_and_no_tiktok():
    draft = build(draft_data(provider="youtube", objective="video_views"))
    assert draft["provider"] == "youtube"
    # Aucun objectif Shopping proposé, sur aucune plateforme.
    for objectives in campaigns.OBJECTIVES.values():
        assert all("shopping" not in item["id"] for item in objectives)
    expect_error(draft_data(provider="google", objective="shopping"), "unknown_objective")
    # TikTok complet fermé au Sénégal, ouvert en France.
    expect_error(draft_data(provider="tiktok", objective="video_views"),
                 "provider_unavailable")
    france = build(draft_data(provider="tiktok", objective="video_views",
                              target_countries=["FR"]), country="FR")
    assert france["currency"] == "EUR"
    # Snapchat n'est pas proposé dans cette phase.
    expect_error(draft_data(provider="snap", objective="sales"), "unknown_provider")


def test_api_creation_closed_without_write_permissions():
    # Connexion actuelle Meta : ads_read seulement, pas ads_management.
    connection = {"status": "connected", "selected": {"ad_account": "123"},
                   "granted_scopes": ["ads_read", "business_management"]}
    state = campaigns.api_creation_state(
        "facebook", connection, platform_enabled=True, configured=True)
    assert state["can_create_api"] is False
    assert state["status"] == "closed_permissions"
    assert state["required_permission"] == "ads_management"
    assert any("ads_management" in reason for reason in state["reasons_fr"])
    assert any("ads_management" in reason for reason in state["reasons_en"])
    # Même avec la permission écrite dans le jeton, cette phase reste fermée :
    # l'ouverture exige la validation plateforme, jamais un simple scope.
    granted = {**connection, "granted_scopes": ["ads_management"]}
    assert campaigns.api_creation_state(
        "facebook", granted, platform_enabled=True, configured=True)["can_create_api"] is False
    # Non connecté : raisons explicites, pas de bouton mort.
    closed = campaigns.api_creation_state(
        "google", None, platform_enabled=False, configured=False)
    assert closed["can_create_api"] is False and len(closed["reasons_fr"]) >= 3
    # WhatsApp : export et partage seulement.
    whatsapp = campaigns.api_creation_state(
        "whatsapp", None, platform_enabled=False, configured=False)
    assert whatsapp["status"] == "export_only"


def test_export_json_csv_and_open_url():
    draft = build()
    state = campaigns.api_creation_state("facebook", None, platform_enabled=False,
                                         configured=False)
    view = campaigns.draft_view(draft, state)
    assert view["open_url"].startswith("https://business.facebook.com/")
    assert view["api_creation"]["can_create_api"] is False
    exported = campaigns.export_json(draft)
    assert exported["budget"] == {"amount": 5000, "type": "daily",
                                  "total": 35000, "currency": "XOF"}
    assert "jamais à Stockman" in exported["note_fr"]
    csv_text = campaigns.export_csv(draft)
    assert "budget,5000" in csv_text and "pays,SN" in csv_text
    whatsapp = build(draft_data(provider="whatsapp"))
    whatsapp_view = campaigns.draft_view(
        whatsapp, campaigns.api_creation_state(
            "whatsapp", None, platform_enabled=False, configured=False))
    assert whatsapp_view["open_url"].startswith("https://wa.me/?text=")


def test_options_view_french_english_and_availability():
    states = {provider: campaigns.api_creation_state(
        provider, None, platform_enabled=False, configured=False)
        for provider in campaigns.PROVIDERS}
    options = campaigns.options_view("SN", states)
    by_provider = {item["provider"]: item for item in options["providers"]}
    assert by_provider["tiktok"]["availability"]["status"] == "unavailable"
    assert by_provider["facebook"]["availability"]["status"] in {"available", "limited"}
    assert by_provider["whatsapp"]["availability"]["status"] == "available"
    assert "aucun montant" in options["note_fr"]
    assert "no amount" in options["note_en"]
    for item in options["providers"]:
        assert item["label_fr"] and item["label_en"]
        assert all(objective["fr"] and objective["en"]
                   for objective in item["objectives"])


def test_platforms_are_distinct_for_the_merchant():
    # Facebook, Instagram, WhatsApp : trois choix séparés, conséquence claire.
    assert campaigns.PROVIDERS[:3] == ("facebook", "instagram", "whatsapp")
    assert "google" in campaigns.PROVIDERS and "youtube" in campaigns.PROVIDERS
    for provider in campaigns.PROVIDERS:
        assert campaigns.PROVIDER_CONSEQUENCE[provider]["fr"]
        assert campaigns.CONNECTION_PROVIDER[provider] in {"meta", "google", "tiktok"}
    instagram = build(draft_data(provider="instagram"))
    assert instagram["provider"] == "instagram"
    assert "utm_source=instagram" in instagram["destination_url"]
    # Ancien brouillon « meta » lu comme Facebook, jamais perdu.
    legacy = build(draft_data(provider="meta"))
    assert legacy["provider"] == "facebook"
    view = campaigns.draft_view({"provider": "meta", "product_name": "Sac"}, {})
    assert view["provider"] == "facebook" and view["provider_label_fr"] == "Facebook"


def test_whatsapp_share_needs_no_budget():
    draft = build(draft_data(provider="whatsapp", budget_amount="",
                             budget_type="", duration_days=""))
    assert draft["budget_total"] == 0
