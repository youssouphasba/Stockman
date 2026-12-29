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


def test_api_creation_ready_on_meta_when_connected_with_page_and_permissions():
    # Sans Page Facebook ou sans ads_management : pas encore prêt.
    connection_incomplete = {
        "status": "connected",
        "selected": {"ad_account": "123"},
        "granted_scopes": ["ads_read", "business_management"],
    }
    state = campaigns.api_creation_state(
        "facebook", connection_incomplete, platform_enabled=True, configured=True)
    assert state["can_create_api"] is False
    assert state["status"] == "needs_setup"
    assert state["required_permission"] == "ads_management"

    # Avec Compte pub + Page Facebook + ads_management : lancement direct ouvert sur Meta !
    ready_conn = {
        "status": "connected",
        "selected": {"ad_account": "123", "page": "page_99", "pixel": "777888"},
        "granted_scopes": ["ads_management", "ads_read", "pages_show_list"],
    }
    ready_state = campaigns.api_creation_state(
        "facebook", ready_conn, platform_enabled=True, configured=True)
    assert ready_state["can_create_api"] is True
    assert ready_state["status"] == "ready"

    # Construction des payloads Meta Graph API (XOF sans centimes vs EUR x100)
    sn_draft = build(draft_data(budget_amount=5000, headline="Sac cuir", primary_text="Stock limité"))
    payloads_sn = campaigns.build_meta_graph_payloads(
        sn_draft, ready_conn["selected"], activate_now=True, whatsapp_phone="+221 77 123 45 67")
    assert payloads_sn["act_id"] == "act_123"
    assert payloads_sn["status"] == "ACTIVE"
    assert payloads_sn["adset"]["daily_budget"] == 5000  # XOF : offset 1
    assert payloads_sn["creative"]["object_story_spec"]["link_data"]["call_to_action"]["type"] == "WHATSAPP_MESSAGE"

    fr_draft = build(draft_data(provider="instagram", objective="sales", budget_amount=15, target_countries=["FR"]), country="FR")
    payloads_fr = campaigns.build_meta_graph_payloads(
        fr_draft, ready_conn["selected"], activate_now=False)
    assert payloads_fr["status"] == "PAUSED"
    assert payloads_fr["adset"]["daily_budget"] == 1500  # EUR : centimes x100
    assert payloads_fr["campaign"]["objective"] == "OUTCOME_SALES"

    # TikTok : lancement direct ouvert dès que le compte publicitaire + permission "2" sont présents.
    tiktok_conn = {
        "status": "connected",
        "selected": {"ad_account": "adv_789", "pixel": "pix_123"},
        "granted_scopes": ["2", "4", "5", "8", "9"],
    }
    tiktok_state = campaigns.api_creation_state(
        "tiktok", tiktok_conn, platform_enabled=True, configured=True)
    assert tiktok_state["can_create_api"] is True
    assert tiktok_state["status"] == "ready"
    tt_draft = build(draft_data(provider="tiktok", objective="website_traffic", budget_amount=20, target_countries=["FR"]), country="FR")
    tt_payloads = campaigns.build_tiktok_campaign_payloads(tt_draft, tiktok_conn["selected"], activate_now=True)
    assert tt_payloads["advertiser_id"] == "adv_789"
    assert tt_payloads["campaign"]["operation_status"] == "ENABLE"
    assert tt_payloads["adgroup"]["budget"] == 20.0

    # Google / YouTube : lancement direct ouvert si Google Ads sélectionné + developer token configuré.
    google_conn = {
        "status": "connected",
        "selected": {"google_ads_account": "123-456-7890"},
        "granted_scopes": ["https://www.googleapis.com/auth/adwords"],
    }
    google_no_dev = campaigns.api_creation_state(
        "google", google_conn, platform_enabled=True, configured=True, google_dev_token_configured=False)
    assert google_no_dev["can_create_api"] is False
    google_ready = campaigns.api_creation_state(
        "google", google_conn, platform_enabled=True, configured=True, google_dev_token_configured=True)
    assert google_ready["can_create_api"] is True
    assert google_ready["status"] == "ready"
    g_draft = build(draft_data(provider="google", objective="sales", budget_amount=15, target_countries=["FR"]), country="FR")
    g_payloads = campaigns.build_google_ads_payloads(g_draft, google_conn["selected"], activate_now=False)
    assert g_payloads["customer_id"] == "1234567890"
    assert g_payloads["budget"]["operations"][0]["create"]["amountMicros"] == "15000000"
    assert g_payloads["campaign_create"]["status"] == "PAUSED"
    assert g_payloads["campaign_create"]["advertisingChannelType"] == "SEARCH"

    closed = campaigns.api_creation_state(
        "google", None, platform_enabled=False, configured=False)
    assert closed["can_create_api"] is False
    # WhatsApp : partage direct.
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
    assert "no suggested amount" in options["note_en"]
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


def test_geo_targeting_and_country_adaptation():
    # Adaptation par pays de la boutique (Gabon, Sénégal, France, Canada)
    ga_opts = campaigns.options_view("GA", {}, currency="XAF")
    assert ga_opts["suggested_countries"][0]["code"] == "GA"
    assert ga_opts["example_city"] == "Libreville"
    assert "XAF" in ga_opts["budget_placeholder"]
    assert any(c["code"] == "CM" for c in ga_opts["suggested_countries"])
    assert len(ga_opts["available_countries"]) >= 30

    ca_opts = campaigns.options_view("CA", {}, currency="CAD")
    assert ca_opts["suggested_countries"][0]["code"] == "CA"
    assert ca_opts["example_city"] == "Montréal"

    # Ciblage ville résolu pour Meta
    ready_conn = {"ad_account": "123", "page": "page_99"}
    sn_draft = build(draft_data(budget_amount=5000, target_city="Dakar"))
    meta_city_payload = campaigns.build_meta_graph_payloads(
        sn_draft, ready_conn, activate_now=True, meta_city={"key": "2045692", "radius": 25},
    )
    assert meta_city_payload["adset"]["targeting"]["geo_locations"]["cities"][0]["key"] == "2045692"

    # Ciblage pays TikTok (location_ids)
    tt_draft = build(draft_data(provider="tiktok", objective="website_traffic", budget_amount=20, target_countries=["FR", "BE"]), country="FR")
    tt_payload = campaigns.build_tiktok_campaign_payloads(tt_draft, {"ad_account": "adv_1"}, activate_now=True)
    assert tt_payload["adgroup"]["location_ids"] == ["3017382", "2802361"]

    # Ciblage pays Google Ads (geoTargetConstants)
    g_draft = build(draft_data(provider="google", objective="sales", budget_amount=15, target_countries=["GA", "CM"]), country="GA")
    g_payload = campaigns.build_google_ads_payloads(g_draft, {"google_ads_account": "123-456-7890"}, activate_now=False)
    assert g_payload["geo_target_constants"] == ["geoTargetConstants/2266", "geoTargetConstants/2120"]
