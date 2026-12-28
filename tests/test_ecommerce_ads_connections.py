"""Connexions ads un clic : OAuth, chiffrement, pays, sélection, admin."""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import ecommerce_ads_connections as a
import ecommerce_marketing as m

NOW = datetime(2026, 12, 18, 23, tzinfo=timezone.utc)
ENV = {
    "META_ADS_APP_ID": "meta-app", "META_ADS_APP_SECRET": "meta-secret",
    "GOOGLE_ADS_OAUTH_CLIENT_ID": "google-client",
    "GOOGLE_ADS_OAUTH_CLIENT_SECRET": "google-secret",
    "TIKTOK_ADS_APP_ID": "tiktok-app", "TIKTOK_ADS_APP_SECRET": "tiktok-secret",
}


def test_policy_enabled_by_default_and_can_be_disabled():
    assert a.normalize_oauth_policy(None) == {"meta": True, "google": True, "tiktok": True}
    assert a.normalize_oauth_policy({"providers": {"meta": False}})["meta"] is False
    assert a.provider_configured("meta", ENV) is True
    assert a.provider_configured("meta", {}) is False


def test_authorization_urls_scopes_pkce_and_country():
    meta = a.authorization_url("meta", state="state-1", api_public_base_url="https://api.example",
                               shop_country="SN", env=ENV)
    query = parse_qs(urlparse(meta).query)
    assert query["scope"] == [
        "ads_management,ads_read,business_management,catalog_management,pages_show_list,pages_read_engagement"
    ]
    assert "ads_management" in meta
    assert query["redirect_uri"][0].endswith("/connections/meta/callback")

    pkce = a.pkce_pair()
    google_sn = a.authorization_url(
        "google", state="state-2", api_public_base_url="https://api.example",
        shop_country="SN", code_challenge=pkce["challenge"], env=ENV)
    assert "auth/content" not in google_sn
    assert "code_challenge_method=S256" in google_sn
    assert "access_type=offline" in google_sn
    google_fr = a.authorization_url(
        "google", state="state-3", api_public_base_url="https://api.example",
        shop_country="FR", code_challenge=pkce["challenge"], env=ENV)
    assert "auth%2Fcontent" in google_fr or "auth/content" in google_fr

    tiktok = a.authorization_url("tiktok", state="state-4",
                                 api_public_base_url="https://api.example",
                                 shop_country="FR", env=ENV)
    assert parse_qs(urlparse(tiktok).query)["scope"] == ["2,4,5,8,9"]


def test_secret_box_versioned_and_token_record_never_plain():
    box = a.SecretBox("cle-serveur-test")
    sealed = box.seal("jeton-secret")
    assert sealed.startswith("v1:") and "jeton-secret" not in sealed
    assert box.open(sealed) == "jeton-secret"
    record = a.token_record("google", {
        "access_token": "access-secret", "refresh_token": "refresh-secret",
        "expires_in": 3600, "scope": "scope-a scope-b"}, box, NOW)
    assert "access-secret" not in str(record)
    assert "refresh-secret" not in str(record)
    assert record["granted_scopes"] == ["scope-a", "scope-b"]
    assert record["expires_at"] == (NOW + timedelta(hours=1)).isoformat()
    try:
        a.SecretBox("")
        raise AssertionError("clé absente acceptée")
    except a.AdsConnectionError as exc:
        assert exc.code == "ads_crypto_not_configured"


def test_public_connection_hides_tokens_and_blocks_unavailable():
    raw = {
        "status": "needs_selection", "sealed_access_token": "v1:secret",
        "sealed_refresh_token": "v1:secret2",
        "candidates": [{"type": "pixel", "id": "123456", "name": "Pixel boutique"}],
        "selected": {}, "granted_scopes": ["ads_read"],
    }
    view = a.public_connection(
        "meta", raw, platform_enabled=True, configured=True,
        availability=m.channel_availability("meta", "SN"))
    assert view["can_connect"] is True
    assert "secret" not in str(view)
    blocked = a.public_connection(
        "tiktok", None, platform_enabled=True, configured=True,
        availability=m.channel_availability("tiktok", "SN"))
    # TikTok Sénégal reste limité côté pixel manuel ; l'admin garde la main
    # pour ne pas ouvrir l'OAuth tant que l'ouverture directe n'est pas là.
    assert blocked["availability"]["features"]["ads_manager"] is False
    closed = a.public_connection(
        "meta", None, platform_enabled=False, configured=True,
        availability=m.channel_availability("meta", "FR"))
    assert closed["can_connect"] is False
    assert "désactivée" in closed["blocked_reason_fr"]


def test_selection_only_discovered_assets_and_pixel_mapping():
    raw = {"candidates": [
        {"type": "ad_account", "id": "act_1", "name": "Compte"},
        {"type": "pixel", "id": "123456", "name": "Pixel"},
        {"type": "ga4_property", "id": "987", "name": "GA4",
         "measurement_id": "G-ABC12345"},
    ]}
    selected = a.validate_selection(raw, {"ad_account": "act_1", "pixel": "123456"})
    assert a.pixel_id_from_selection("meta", raw, selected) == "123456"
    selected_google = a.validate_selection(raw, {"ga4_property": "987"})
    assert a.pixel_id_from_selection("google", raw, selected_google) == "G-ABC12345"
    try:
        a.validate_selection(raw, {"pixel": "999999"})
        raise AssertionError("asset non découvert accepté")
    except a.AdsConnectionError as exc:
        assert exc.code == "ads_asset_not_discovered"


def test_state_hash_expiry_and_admin_aggregates():
    state = a.new_state()
    assert state not in a.state_hash(state)
    assert a.state_expired(NOW - timedelta(minutes=1), NOW) is True
    assert a.state_expired(NOW + timedelta(minutes=1), NOW) is False
    accounts = [
        {"country_code": "SN", "ecommerce_ads_connections": {
            "meta": {"status": "connected", "sealed_access_token": "secret"}}},
        {"country_code": "FR", "ecommerce_ads_connections": {
            "meta": {"status": "needs_reconnect"},
            "google": {"status": "needs_selection"}}},
    ]
    report = a.admin_aggregates(accounts)
    assert report["meta"] == {"connected": 1, "needs_selection": 0,
                              "needs_reconnect": 1, "by_country": {"SN": 1}}
    assert report["google"]["needs_selection"] == 1
    assert "secret" not in str(report)


class EcommerceAdsConnectionsTests(unittest.TestCase):
    """Mêmes vérifications, exécutables par unittest."""


for _name, _fn in list(globals().items()):
    if _name.startswith("test_") and callable(_fn):
        setattr(EcommerceAdsConnectionsTests, _name, lambda self, fn=_fn: fn())


if __name__ == "__main__":
    unittest.main()
