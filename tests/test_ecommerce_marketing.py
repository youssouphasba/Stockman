"""Marketing commerçant : disponibilités pays, pixels, flux, paniers, suivi, admin."""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import ecommerce_marketing as m

NOW = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)


def account(country="SN", channels=None, feed_status="ok"):
    return {"account_id": "acct_1", "owner_user_id": "owner_1", "country_code": country,
            "ecommerce_enabled": True, "currency": "XOF",
            "ecommerce_marketing": {"channels": channels or {},
                                    "abandoned": {"enabled": True, "delay_hours": 4, "max_reminders": 2},
                                    "feed": {"version": 1, "status": feed_status}}}


def test_availability_senegal_vs_france():
    assert m.channel_availability("snap", "SN")["status"] == "unavailable"
    assert m.channel_availability("snap", "FR")["status"] == "available"
    google_sn = m.channel_availability("google", "SN")
    assert google_sn["feed_available"] is False and google_sn["features"]["ads"] is True
    assert m.channel_availability("google", "FR")["feed_available"] is True
    meta_sn = m.channel_availability("meta", "SN")
    assert meta_sn["features"]["click_to_whatsapp"] is True
    assert meta_sn["features"]["shops"] is False
    assert m.channel_availability("tiktok", "SN")["features"]["promote"] is True
    assert m.channel_availability("tiktok", "SN")["feed_available"] is False
    assert m.channel_availability("whatsapp", "SN")["status"] == "available"
    # Pays ciblé indisponible : jamais promis.
    assert m.channel_availability("snap", "FR", "SN")["status"] == "unavailable"
    assert m.channel_availability("meta", "SN")["verified_at"] == "2026-12-18"


def test_pixel_validation_no_free_script():
    assert m.validate_pixel_id("meta", "1234567890") == "1234567890"
    assert m.validate_pixel_id("google", "g-abc12345") == "G-ABC12345"
    assert m.validate_pixel_id("google", "AW-123456789") == "AW-123456789"
    for channel, bad in [("meta", "<script>alert(1)</script>"), ("google", "https://evil.example/x.js"),
                         ("tiktok", "a b"), ("snap", "x")]:
        try:
            m.validate_pixel_id(channel, bad)
            raise AssertionError(bad)
        except ValueError:
            pass


def test_public_view_only_merchant_pixels_and_platform_switch():
    acct = account("SN", {"meta": {"enabled": True, "id": "1234567890"},
                          "snap": {"enabled": True, "id": "12345678-abcd"},
                          "google": {"enabled": True, "id": "G-ABC12345"}})
    policy = m.normalize_platform_policy(None)
    pixels = {p["channel"] for p in m.public_view(acct, policy)["pixels"]}
    assert pixels == {"meta", "google"}  # Snap absent au Sénégal
    policy["meta"] = False
    pixels = {p["channel"] for p in m.public_view(acct, policy)["pixels"]}
    assert pixels == {"google"}


def test_merchant_view_explains_unavailable_and_feed():
    view = m.merchant_view(account("SN"), m.normalize_platform_policy(None),
                           {"meta": "https://api.example/feed/meta.xml?token=x",
                            "google": "https://api.example/feed/google.xml?token=x"})
    by_channel = {c["channel"]: c for c in view["channels"]}
    assert by_channel["google"]["feed_url"] is None
    assert by_channel["meta"]["feed_url"]
    assert "Google Shopping" in by_channel["google"]["availability"]["note_fr"]
    assert view["verified_at"] == "2026-12-18"


def test_utm_sanitized_and_share_url():
    attribution = m.sanitize_attribution({"utm_source": "whatsapp<script>", "utm_campaign": "noel",
                                          "referrer": "https://www.google.com/search?q=secret"})
    assert attribution["utm_source"] == "whatsappscript"
    assert attribution["referrer_host"] == "www.google.com"
    assert "secret" not in str(attribution)
    assert "utm_source=whatsapp" in m.share_url("https://shop.example/produit/1", source="whatsapp")


def test_feed_rows_xml_csv_and_incidents():
    products = [
        {"product_id": "p1", "name": "Sac <cuir>", "selling_price": 15000, "available": True,
         "image": "https://img.example/sac.jpg", "description": "Beau sac"},
        {"product_id": "p2", "name": "Sans photo", "selling_price": 5000, "available": False},
        {"product_id": "p3", "name": "Sans prix", "selling_price": 0, "available": True},
    ]
    products[1]["image"] = "/api/public/ecommerce/boutique/products/p2/image?v=1"
    result = m.feed_rows(products, base_url="https://shop.example", currency="XOF",
                         image_base_url="https://api.example")
    assert result["status"] == "degraded" and len(result["rows"]) == 2 and len(result["issues"]) == 1
    assert result["rows"][1]["image_link"] == "https://api.example/api/public/ecommerce/boutique/products/p2/image?v=1"
    xml = m.feed_xml(result["rows"], shop_name="Boutique", base_url="https://shop.example")
    assert "Sac &lt;cuir&gt;" in xml and "15000.00 XOF" in xml and "utm_source=catalogue" in xml
    assert "p1" in m.feed_csv(result["rows"])
    token = m.feed_token("secret", "acct_1", 1)
    assert m.feed_token_valid("secret", "acct_1", 1, token)
    assert not m.feed_token_valid("secret", "acct_1", 2, token)


def test_merchant_analytics_real_data_and_unknowns():
    events = [
        {"event_type": "site_view", "session_id": "s1", "created_at": NOW - timedelta(days=1)},
        {"event_type": "site_view", "session_id": "s2", "created_at": NOW - timedelta(days=1)},
        {"event_type": "product_view", "session_id": "s1", "created_at": NOW - timedelta(days=1)},
        {"event_type": "add_to_cart", "session_id": "s1", "created_at": NOW - timedelta(days=1)},
        {"event_type": "checkout_started", "session_id": "s1", "created_at": NOW - timedelta(days=1)},
    ]
    orders = [{"status": "pending", "amount_due": 20000, "created_at": NOW,
               "customer_email": "a@example.com", "attribution": {"utm_source": "whatsapp", "utm_campaign": "noel"},
               "items": [{"product_id": "p1", "product_name": "Sac", "quantity": 2, "total": 20000}]},
              {"status": "cancelled", "amount_due": 999, "created_at": NOW, "items": []}]
    report = m.merchant_analytics(events=events, orders=orders, prior_orders=[], carts=[],
                                  now=NOW, days=30, currency="XOF")
    assert report["funnel"] == {"visits": 2, "product_views": 1, "add_to_cart": 1,
                                "checkout_started": 1, "purchases": 1}
    assert report["sales"]["average_order"] == 20000
    assert report["sales"]["conversion_rate"] == 50.0
    assert report["customers"]["new"] == 1
    assert report["sources"][0]["source"] == "whatsapp"
    empty = m.merchant_analytics(events=[], orders=[], prior_orders=[], carts=[],
                                 now=NOW, days=30, currency="XOF")
    assert empty["funnel"]["visits"] is None
    assert empty["sales"]["revenue"] is None and empty["sales"]["conversion_rate"] is None


def test_reminder_due_consent_window_cap_optout():
    settings = {"enabled": True, "email": True, "whatsapp": True, "delay_hours": 4, "max_reminders": 2}
    cart = {"status": "open", "consent_email": True, "customer_email": "a@example.com",
            "reminders_sent": 0, "updated_at": NOW - timedelta(hours=5)}
    assert m.reminder_due(cart, settings, NOW) == "email"
    assert m.reminder_due({**cart, "consent_email": False}, settings, NOW) is None
    assert m.reminder_due(cart, settings, NOW, opted_out=True) is None
    assert m.reminder_due({**cart, "reminders_sent": 2}, settings, NOW) is None
    assert m.reminder_due({**cart, "updated_at": NOW - timedelta(hours=1)}, settings, NOW) is None
    assert m.reminder_due({**cart, "status": "recovered"}, settings, NOW) is None
    wa = {**cart, "consent_email": False, "consent_whatsapp": True, "customer_phone": "+221770000000"}
    assert m.reminder_due(wa, settings, NOW) == "whatsapp"


def test_admin_aggregates_no_pixel_ids():
    accounts = [account("SN"), {**account("FR", {"meta": {"enabled": True, "id": "999888777"}},
                                        feed_status="degraded"), "owner_user_id": "owner_2"}]
    report = m.admin_aggregates(
        accounts=accounts, published_products={"owner_1": 0, "owner_2": 3},
        events=[{"user_id": "owner_1", "created_at": NOW}], orders=[],
        carts=[{"status": "open"}], now=NOW, days=30)
    assert report["segments"]["without_pixel"] == 1
    assert report["segments"]["without_published_product"] == 1
    assert report["segments"]["traffic_without_sale"] == 1
    assert report["segments"]["feed_incidents"] == 1
    assert report["segments"]["abandoned_open"] == 1
    assert "999888777" not in str(report)


class EcommerceMarketingTests(unittest.TestCase):
    """Mêmes vérifications, exécutables par unittest comme le reste du dépôt."""


for _name, _fn in list(globals().items()):
    if _name.startswith("test_") and callable(_fn):
        setattr(EcommerceMarketingTests, _name, lambda self, fn=_fn: fn())


if __name__ == "__main__":
    unittest.main()
