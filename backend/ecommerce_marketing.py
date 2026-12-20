"""Marketing et suivi de la boutique du commerçant : pixels, UTM, flux, paniers.

Séparation stricte : les identifiants et audiences appartiennent au commerçant,
Stockman n'injecte aucun pixel plateforme dans les boutiques et l'admin ne voit
que des agrégats (jamais un identifiant de pixel ni une audience).

Disponibilités vérifiées le 18 décembre 2026 (voir ``AVAILABILITY``) : elles
dépendent du pays de la boutique et du pays ciblé. Un canal indisponible est
expliqué au commerçant et n'est jamais chargé sur la vitrine.
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence
from urllib.parse import quote, urlparse
from xml.sax.saxutils import escape as xml_escape

VERIFIED_AT = "2026-12-18"

CHANNELS = ("meta", "google", "tiktok", "snap", "whatsapp")
PIXEL_CHANNELS = ("meta", "google", "tiktok", "snap")
FEED_CHANNELS = ("meta", "google", "tiktok", "snap")

# Parcours commerçant, comme Shopify : connecter le compte, laisser la mesure
# s'installer, puis créer la publicité. La saisie manuelle n'est qu'un repli
# guidé, jamais le parcours principal, et jamais un pseudo ou un script.
MANUAL_GUIDE = {
    "meta": {"format_fr": "Un numéro, chiffres uniquement. Ce n'est ni votre pseudo Instagram ni le nom de votre Page.",
             "where_fr": "Meta Business Suite → Gestionnaire d'événements → votre source de données : le numéro affiché sous son nom.",
             "format_en": "A number, digits only. It is neither your Instagram handle nor your Page name.",
             "where_en": "Meta Business Suite → Events Manager → your data source: the number shown under its name."},
    "google": {"format_fr": "G-… pour mesurer les visites (GA4), ou AW-… pour Google Ads. Ce n'est pas votre adresse Gmail.",
               "where_fr": "Google Analytics → Administration → Flux de données (G-…) ; Google Ads → Outils → Conversions (AW-…).",
               "format_en": "G-… to measure visits (GA4), or AW-… for Google Ads. It is not your Gmail address.",
               "where_en": "Google Analytics → Admin → Data streams (G-…); Google Ads → Tools → Conversions (AW-…)."},
    "tiktok": {"format_fr": "Le code du pixel TikTok, lettres et chiffres. Ce n'est pas votre pseudo TikTok.",
               "where_fr": "TikTok Ads Manager → Outils → Gestionnaire d'événements → votre pixel : son code est affiché à côté de son nom.",
               "format_en": "The TikTok pixel code, letters and digits. It is not your TikTok handle.",
               "where_en": "TikTok Ads Manager → Tools → Events Manager → your pixel: its code is shown next to its name."},
    "snap": {"format_fr": "Le code du pixel Snapchat, lettres, chiffres et tirets. Ce n'est pas votre pseudo Snapchat.",
             "where_fr": "Snapchat Ads Manager → Gestionnaire d'événements → votre pixel : son code est affiché à côté de son nom.",
             "format_en": "The Snapchat pixel code, letters, digits and dashes. It is not your Snapchat handle.",
             "where_en": "Snapchat Ads Manager → Events Manager → your pixel: its code is shown next to its name."},
}

CHANNEL_LABELS = {
    "meta": {"fr": "Meta (Facebook et Instagram)", "en": "Meta (Facebook and Instagram)"},
    "google": {"fr": "Google (GA4 et Google Ads)", "en": "Google (GA4 and Google Ads)"},
    "tiktok": {"fr": "TikTok", "en": "TikTok"},
    "snap": {"fr": "Snapchat", "en": "Snapchat"},
    "whatsapp": {"fr": "WhatsApp", "en": "WhatsApp"},
}

# Statuts : available (complet), limited (partiel, expliqué), unavailable.
# Clé : (canal, pays). Pays inconnu ou autre : prudence, « limited » expliqué.
AVAILABILITY: Dict[str, Dict[str, Dict[str, Any]]] = {
    "meta": {
        "SN": {"status": "limited", "features": {"ads": True, "click_to_whatsapp": True, "shops": False, "product_tagging": False, "catalog_feed": True},
               "note_fr": "Publicité ciblée et clic vers WhatsApp possibles au Sénégal. Boutiques Facebook/Instagram et étiquetage de produits non pris en charge au Sénégal.",
               "note_en": "Targeted ads and click-to-WhatsApp are available in Senegal. Facebook/Instagram Shops and product tagging are not supported in Senegal."},
        "FR": {"status": "limited", "features": {"ads": True, "click_to_whatsapp": True, "shops": True, "product_tagging": True, "catalog_feed": True},
               "note_fr": "Publicité, catalogue et boutiques Facebook/Instagram disponibles en France (bêta ouverte).",
               "note_en": "Ads, catalog and Facebook/Instagram Shops are available in France (open beta)."},
    },
    "google": {
        "SN": {"status": "limited", "features": {"ads": True, "youtube": True, "shopping": False, "merchant_center": False, "catalog_feed": False, "analytics": True},
               "note_fr": "Google Ads et YouTube possibles au Sénégal selon le paiement du compte. Google Shopping et Merchant Center absents au Sénégal : aucun flux Google n'est proposé.",
               "note_en": "Google Ads and YouTube are possible in Senegal depending on account payment. Google Shopping and Merchant Center are not available in Senegal: no Google feed is offered."},
        "FR": {"status": "available", "features": {"ads": True, "youtube": True, "shopping": True, "merchant_center": True, "catalog_feed": True, "analytics": True},
               "note_fr": "Google Ads, GA4, Shopping et Merchant Center disponibles en France.",
               "note_en": "Google Ads, GA4, Shopping and Merchant Center are available in France."},
    },
    "tiktok": {
        "SN": {"status": "limited", "features": {"promote": True, "ads_manager": False, "shop": False, "catalog_feed": False},
               "note_fr": "Au Sénégal, TikTok Promote uniquement : pas d'Ads Manager complet ni de TikTok Shop. Le pixel reste utile pour mesurer les visites issues de Promote.",
               "note_en": "In Senegal, TikTok Promote only: no full Ads Manager and no TikTok Shop. The pixel still measures Promote traffic."},
        "FR": {"status": "available", "features": {"promote": True, "ads_manager": True, "shop": True, "catalog_feed": True},
               "note_fr": "TikTok Ads Manager, pixel et catalogue disponibles en France.",
               "note_en": "TikTok Ads Manager, pixel and catalog are available in France."},
    },
    "snap": {
        "SN": {"status": "unavailable", "features": {"ads": False, "catalog_feed": False},
               "note_fr": "Snapchat Ads absent au Sénégal : le canal est masqué pour les boutiques sénégalaises.",
               "note_en": "Snapchat Ads is not available in Senegal: the channel is hidden for Senegalese shops."},
        "FR": {"status": "available", "features": {"ads": True, "catalog_feed": True},
               "note_fr": "Snapchat Ads et catalogue disponibles en France.",
               "note_en": "Snapchat Ads and catalog are available in France."},
    },
    "whatsapp": {
        "SN": {"status": "available", "features": {"catalog": True, "wa_me": True, "click_to_whatsapp": True, "reminders": True},
               "note_fr": "WhatsApp est le canal prioritaire au Sénégal : catalogue WhatsApp du commerçant, liens wa.me, partage et relances consenties.",
               "note_en": "WhatsApp is the priority channel in Senegal: merchant WhatsApp catalog, wa.me links, sharing and consented reminders."},
        "FR": {"status": "available", "features": {"catalog": True, "wa_me": True, "click_to_whatsapp": True, "reminders": True},
               "note_fr": "Catalogue WhatsApp, liens wa.me et relances consenties disponibles en France.",
               "note_en": "WhatsApp catalog, wa.me links and consented reminders are available in France."},
    },
}

_ID_PATTERNS = {
    "meta": re.compile(r"^\d{5,25}$"),
    "tiktok": re.compile(r"^[A-Za-z0-9]{10,40}$"),
    "snap": re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{7,63}$"),
}
_GA4 = re.compile(r"^G-[A-Z0-9]{4,20}$")
_GOOGLE_ADS = re.compile(r"^AW-\d{6,15}$")

EVENT_TYPES = ("site_view", "product_view", "add_to_cart", "checkout_started", "purchase")
UTM_KEYS = ("utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content")


def _country(value: Any) -> str:
    return str(value or "").strip().upper()[:2]


def channel_availability(channel: str, shop_country: Any, target_country: Any = None) -> Dict[str, Any]:
    """Disponibilité pour le pays de la boutique, restreinte par le pays ciblé.

    Un canal utilisable dans le pays de la boutique mais absent du pays ciblé
    (ou l'inverse) est signalé plutôt que promis.
    """
    shop = _country(shop_country)
    target = _country(target_country) or shop
    table = AVAILABILITY.get(channel) or {}
    shop_info = table.get(shop)
    target_info = table.get(target)
    if shop_info is None or target_info is None:
        return {
            "channel": channel, "status": "limited", "shop_country": shop or None,
            "target_country": target or None, "verified_at": VERIFIED_AT,
            "features": {}, "feed_available": False,
            "note_fr": "Disponibilité non vérifiée pour ce pays le 18 décembre 2026 : vérifiez dans le compte publicitaire du commerçant avant de dépenser.",
            "note_en": "Availability not verified for this country on 18 December 2026: check in the merchant ad account before spending.",
        }
    # Le plus restrictif des deux pays décide.
    rank = {"available": 2, "limited": 1, "unavailable": 0}
    status = shop_info["status"] if rank[shop_info["status"]] <= rank[target_info["status"]] else target_info["status"]
    features = {
        key: bool(shop_info["features"].get(key)) and bool(target_info["features"].get(key, shop_info["features"].get(key)))
        for key in set(shop_info["features"]) | set(target_info["features"])
    }
    note_source = shop_info if rank[shop_info["status"]] <= rank[target_info["status"]] else target_info
    return {
        "channel": channel, "status": status, "shop_country": shop, "target_country": target,
        "verified_at": VERIFIED_AT, "features": features,
        "feed_available": bool(features.get("catalog_feed")),
        "note_fr": note_source["note_fr"], "note_en": note_source["note_en"],
    }


def validate_pixel_id(channel: str, value: Any) -> Optional[str]:
    """Identifiant propre ou None si vide ; lève ValueError si le format est faux.

    Aucun script libre n'est accepté : seuls ces identifiants typés existent.
    """
    text = str(value or "").strip()
    if not text:
        return None
    if channel == "google":
        upper = text.upper()
        if _GA4.match(upper) or _GOOGLE_ADS.match(upper):
            return upper
        raise ValueError("Identifiant Google invalide : utilisez un identifiant GA4 (G-…) ou Google Ads (AW-…).")
    pattern = _ID_PATTERNS.get(channel)
    if pattern is None:
        raise ValueError("Canal inconnu.")
    if not pattern.match(text):
        labels = {"meta": "un numéro de pixel Meta (chiffres uniquement)",
                  "tiktok": "un identifiant de pixel TikTok (lettres et chiffres)",
                  "snap": "un identifiant de pixel Snapchat"}
        raise ValueError(f"Identifiant invalide : saisissez {labels[channel]}, sans script ni adresse.")
    return text


def normalize_settings(raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    channels_raw = raw.get("channels") if isinstance(raw.get("channels"), dict) else {}
    channels: Dict[str, Any] = {}
    for channel in PIXEL_CHANNELS:
        entry = channels_raw.get(channel) if isinstance(channels_raw.get(channel), dict) else {}
        try:
            pixel_id = validate_pixel_id(channel, entry.get("id"))
        except ValueError:
            pixel_id = None
        targets = []
        for item in entry.get("target_countries") or []:
            code = _country(item)
            if len(code) == 2 and code.isalpha() and code not in targets:
                targets.append(code)
        channels[channel] = {
            "enabled": bool(entry.get("enabled")) and bool(pixel_id),
            "id": pixel_id,
            "target_countries": targets[:10],
        }
    abandoned_raw = raw.get("abandoned") if isinstance(raw.get("abandoned"), dict) else {}
    delay = abandoned_raw.get("delay_hours")
    max_reminders = abandoned_raw.get("max_reminders")
    feed_raw = raw.get("feed") if isinstance(raw.get("feed"), dict) else {}
    return {
        "channels": channels,
        "abandoned": {
            "enabled": bool(abandoned_raw.get("enabled")),
            "email": abandoned_raw.get("email") is not False,
            "whatsapp": abandoned_raw.get("whatsapp") is not False,
            "delay_hours": min(168, max(1, int(delay))) if isinstance(delay, (int, float)) else 4,
            "max_reminders": min(3, max(1, int(max_reminders))) if isinstance(max_reminders, (int, float)) else 2,
        },
        "feed": {
            "version": int(feed_raw.get("version") or 1) if str(feed_raw.get("version") or "1").isdigit() else 1,
            "status": feed_raw.get("status") if feed_raw.get("status") in {"ok", "degraded", "error", "never"} else "never",
            "generated_at": feed_raw.get("generated_at"),
            "product_count": feed_raw.get("product_count") if isinstance(feed_raw.get("product_count"), int) else None,
            "issues": [str(item)[:200] for item in (feed_raw.get("issues") or [])][:20],
        },
    }


def settings_updates(payload: Mapping[str, Any], current_raw: Any) -> Dict[str, Any]:
    """Réglages validés à enregistrer ; un identifiant faux refuse tout l'envoi."""
    current = normalize_settings(current_raw)
    channels_payload = payload.get("channels") if isinstance(payload.get("channels"), dict) else {}
    for channel in PIXEL_CHANNELS:
        entry = channels_payload.get(channel)
        if not isinstance(entry, dict):
            continue
        pixel_id = validate_pixel_id(channel, entry.get("id"))  # ValueError si format faux
        targets = []
        for item in entry.get("target_countries") or []:
            code = _country(item)
            if len(code) == 2 and code.isalpha() and code not in targets:
                targets.append(code)
        current["channels"][channel] = {
            "enabled": bool(entry.get("enabled")) and bool(pixel_id),
            "id": pixel_id,
            "target_countries": targets[:10],
        }
    abandoned = payload.get("abandoned")
    if isinstance(abandoned, dict):
        merged = {**current["abandoned"], **{k: abandoned[k] for k in ("enabled", "email", "whatsapp", "delay_hours", "max_reminders") if k in abandoned}}
        current["abandoned"] = normalize_settings({"abandoned": merged})["abandoned"]
    return current


def normalize_platform_policy(raw: Any) -> Dict[str, bool]:
    """Interrupteurs plateforme de l'admin Stockman, par canal. Défaut : ouvert."""
    raw = raw if isinstance(raw, dict) else {}
    channels = raw.get("channels") if isinstance(raw.get("channels"), dict) else raw
    return {channel: channels.get(channel) is not False for channel in CHANNELS}


def merchant_view(account: Mapping[str, Any], platform_policy: Mapping[str, bool],
                  feed_urls: Optional[Mapping[str, str]] = None) -> Dict[str, Any]:
    settings = normalize_settings(account.get("ecommerce_marketing"))
    country = _country(account.get("country_code"))
    channels = []
    for channel in CHANNELS:
        entry = settings["channels"].get(channel) or {"enabled": False, "id": None, "target_countries": []}
        targets = entry.get("target_countries") or [country]
        availability = [channel_availability(channel, country, target) for target in targets]
        worst = min(availability, key=lambda item: {"unavailable": 0, "limited": 1, "available": 2}[item["status"]]) if availability else channel_availability(channel, country)
        channels.append({
            "channel": channel, "label_fr": CHANNEL_LABELS[channel]["fr"], "label_en": CHANNEL_LABELS[channel]["en"],
            "enabled": bool(entry.get("enabled")), "id": entry.get("id"),
            "target_countries": entry.get("target_countries") or [],
            "platform_enabled": bool(platform_policy.get(channel, True)),
            "availability": worst, "availability_by_target": availability,
            "feed_available": bool(worst.get("feed_available")) and channel in FEED_CHANNELS,
            "feed_url": (feed_urls or {}).get(channel) if worst.get("feed_available") and channel in FEED_CHANNELS else None,
            "manual_guide": MANUAL_GUIDE.get(channel),
            "journey_fr": ["1. Connecter  ·  2. Mesure automatique  ·  3. Publicité"],
            "journey_en": ["1. Connect  ·  2. Automatic measurement  ·  3. Ads"],
        })
    return {
        "country_code": country or None, "verified_at": VERIFIED_AT,
        "channels": channels, "abandoned": settings["abandoned"], "feed": settings["feed"],
        "priority_fr": ("Au Sénégal, commencez par WhatsApp, le catalogue, le partage et le référencement ; "
                        "Meta et Google restent possibles en publicité ciblée, sans boutique Meta ni Google Shopping."
                        if country == "SN" else
                        "En France, Meta, Google, TikTok et Snapchat sont utilisables avec leurs catalogues, après consentement du visiteur."),
        "priority_en": ("In Senegal, start with WhatsApp, catalog, sharing and SEO; Meta and Google targeted ads remain possible, without Meta Shops or Google Shopping."
                        if country == "SN" else
                        "In France, Meta, Google, TikTok and Snapchat can be used with their catalogs, after visitor consent."),
        "cost_fr": "Stockman ne facture ni la publicité ni les pixels : le commerçant paie directement Meta, Google, TikTok ou Snapchat depuis son propre compte, seulement s'il lance une campagne.",
        "cost_en": "Stockman charges neither for ads nor pixels: the merchant pays Meta, Google, TikTok or Snapchat directly from their own account, only if they run a campaign.",
    }


def public_view(account: Mapping[str, Any], platform_policy: Mapping[str, bool]) -> Dict[str, Any]:
    """Ce que la vitrine peut charger : pixels du commerçant seulement.

    Un canal coupé par l'admin, désactivé par le commerçant ou indisponible
    dans le pays de la boutique n'apparaît pas. Aucun identifiant plateforme.
    """
    settings = normalize_settings(account.get("ecommerce_marketing"))
    country = _country(account.get("country_code"))
    pixels = []
    for channel in PIXEL_CHANNELS:
        entry = settings["channels"][channel]
        if not entry["enabled"] or not entry["id"] or not platform_policy.get(channel, True):
            continue
        if channel_availability(channel, country)["status"] == "unavailable":
            continue
        pixels.append({"channel": channel, "id": entry["id"]})
    return {
        "pixels": pixels,
        "consent_required": bool(pixels),
        "abandoned_capture": bool(settings["abandoned"]["enabled"] and platform_policy.get("whatsapp", True)),
        "country_code": country or None,
    }


def sanitize_attribution(raw: Any) -> Dict[str, Optional[str]]:
    raw = raw if isinstance(raw, dict) else {}
    result: Dict[str, Optional[str]] = {}
    for key in UTM_KEYS:
        text = re.sub(r"[^A-Za-z0-9 _.\-]", "", str(raw.get(key) or "")).strip()[:120]
        result[key] = text or None
    referrer = str(raw.get("referrer") or "").strip()[:500]
    host = None
    if referrer:
        parsed = urlparse(referrer if "://" in referrer else f"https://{referrer}")
        if parsed.hostname:
            host = parsed.hostname.lower()[:120]
    result["referrer_host"] = host
    result["source"] = result["utm_source"] or host or None
    return result


def share_url(base_url: str, *, source: str, medium: str = "share", campaign: str = "partage-produit") -> str:
    separator = "&" if "?" in base_url else "?"
    return (f"{base_url}{separator}utm_source={quote(source)}&utm_medium={quote(medium)}"
            f"&utm_campaign={quote(campaign)}")


def feed_token(secret: str, account_id: str, version: int) -> str:
    return hmac.new(secret.encode(), f"marketing-feed:{account_id}:{version}".encode(), hashlib.sha256).hexdigest()[:40]


def feed_token_valid(secret: str, account_id: str, version: int, token: str) -> bool:
    return hmac.compare_digest(feed_token(secret, account_id, version), str(token or ""))


def signed_cart_token(secret: str, cart_id: str) -> str:
    return hmac.new(secret.encode(), f"abandoned-cart:{cart_id}".encode(), hashlib.sha256).hexdigest()[:40]


def signed_optout_token(secret: str, account_id: str, contact_key: str) -> str:
    return hmac.new(secret.encode(), f"marketing-optout:{account_id}:{contact_key}".encode(), hashlib.sha256).hexdigest()[:40]


def contact_key(email: Any = None, phone: Any = None) -> Optional[str]:
    if email and str(email).strip():
        return "email:" + str(email).strip().lower()
    digits = re.sub(r"\D", "", str(phone or ""))
    return "phone:" + digits if len(digits) >= 7 else None


def feed_rows(products: Sequence[Mapping[str, Any]], *, base_url: str, currency: str,
              image_base_url: Optional[str] = None) -> Dict[str, Any]:
    rows, issues = [], []
    for product in products:
        product_id = str(product.get("product_id") or "")
        name = str(product.get("name") or "").strip()
        price = product.get("selling_price")
        if not product_id or not name or not isinstance(price, (int, float)) or price <= 0:
            issues.append(f"Produit {product_id or 'sans identifiant'} exclu du flux : nom ou prix manquant.")
            continue
        image = product.get("image") or ((product.get("images") or [None])[0])
        if image and str(image).startswith("/") and image_base_url:
            # Meta et Google exigent une adresse absolue, pas le chemin interne.
            image = image_base_url.rstrip("/") + str(image)
        if not image:
            issues.append(f"Produit {name} sans photo : certains canaux refuseront cette ligne.")
        rows.append({
            "id": product_id, "title": name,
            "description": str(product.get("description") or name)[:1000],
            "link": share_url(f"{base_url.rstrip('/')}/produit/{quote(product_id)}", source="catalogue", medium="feed", campaign="flux-produits"),
            "image_link": image or "",
            "availability": "in stock" if product.get("available") else "out of stock",
            "price": f"{float(price):.2f} {currency}",
            "condition": "new",
            "brand": str(product.get("brand") or "") or None,
        })
    return {"rows": rows, "issues": issues[:20],
            "status": "error" if not rows else ("degraded" if issues else "ok")}


def feed_xml(rows: Sequence[Mapping[str, Any]], *, shop_name: str, base_url: str) -> str:
    items = []
    for row in rows:
        fields = "".join(
            f"<g:{key}>{xml_escape(str(row[key]))}</g:{key}>"
            for key in ("id", "title", "description", "link", "image_link", "availability", "price", "condition")
            if row.get(key)
        )
        if row.get("brand"):
            fields += f"<g:brand>{xml_escape(str(row['brand']))}</g:brand>"
        items.append(f"<item>{fields}</item>")
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>'
            f"<title>{xml_escape(shop_name)}</title><link>{xml_escape(base_url)}</link>"
            f"<description>Catalogue produits</description>{''.join(items)}</channel></rss>")


def feed_csv(rows: Sequence[Mapping[str, Any]]) -> str:
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=["id", "title", "description", "link", "image_link", "availability", "price", "condition", "brand"])
    writer.writeheader()
    for row in rows:
        writer.writerow({key: row.get(key) or "" for key in writer.fieldnames})
    return output.getvalue()


def _parse_dt(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def _in_window(value: Any, start: datetime, end: datetime) -> bool:
    parsed = _parse_dt(value)
    return bool(parsed and start <= parsed <= end)


def merchant_analytics(*, events: Sequence[Mapping[str, Any]], orders: Sequence[Mapping[str, Any]],
                       prior_orders: Sequence[Mapping[str, Any]], carts: Sequence[Mapping[str, Any]],
                       now: datetime, days: int, currency: Optional[str]) -> Dict[str, Any]:
    """Suivi commerçant sur données réelles ; inconnu = None, jamais zéro inventé."""
    start = now - timedelta(days=days)
    window_events = [e for e in events if _in_window(e.get("created_at"), start, now)]
    window_orders = [o for o in orders if _in_window(o.get("created_at"), start, now)
                     and str(o.get("status") or "pending") not in {"cancelled", "rejected"}]
    sessions: Dict[str, set] = defaultdict(set)
    for event in window_events:
        key = str(event.get("session_id") or event.get("visitor_key") or "")
        if key and event.get("event_type") in EVENT_TYPES:
            sessions[event["event_type"]].add(key)
    has_events = bool(window_events)
    funnel = {
        "visits": len(sessions["site_view"]) if has_events else None,
        "product_views": len(sessions["product_view"]) if has_events else None,
        "add_to_cart": len(sessions["add_to_cart"]) if has_events else None,
        "checkout_started": len(sessions["checkout_started"]) if has_events else None,
        "purchases": len(window_orders),
    }
    revenue = round(sum(float(o.get("amount_due") if o.get("amount_due") is not None else o.get("total_amount") or 0) for o in window_orders), 2)
    visits = funnel["visits"]
    top: Dict[str, Dict[str, Any]] = {}
    for order in window_orders:
        for item in order.get("items") or []:
            pid = str(item.get("product_id") or item.get("product_name") or "")
            if not pid:
                continue
            row = top.setdefault(pid, {"product_id": item.get("product_id"), "name": item.get("product_name"),
                                       "quantity": 0.0, "revenue": 0.0})
            row["quantity"] += float(item.get("quantity") or 0)
            row["revenue"] = round(row["revenue"] + float(item.get("total") or 0), 2)

    def customer_key(order: Mapping[str, Any]) -> Optional[str]:
        return (str(order["customer_id"]) if order.get("customer_id")
                else contact_key(order.get("customer_email"), order.get("customer_phone")))

    prior_keys = {customer_key(o) for o in prior_orders if customer_key(o)}
    seen: set = set()
    new_customers = recurring = unknown_customers = 0
    for order in sorted(window_orders, key=lambda o: _parse_dt(o.get("created_at")) or now):
        key = customer_key(order)
        if not key:
            unknown_customers += 1
        elif key in prior_keys or key in seen:
            recurring += 1
        else:
            new_customers += 1
            seen.add(key)
    sources: Counter = Counter()
    for order in window_orders:
        attribution = order.get("attribution") or {}
        sources[str(attribution.get("utm_source") or attribution.get("source") or "direct / inconnu")] += 1
    campaigns: Counter = Counter()
    for order in window_orders:
        campaign = (order.get("attribution") or {}).get("utm_campaign")
        if campaign:
            campaigns[str(campaign)] += 1
    window_carts = [c for c in carts if _in_window(c.get("created_at"), start, now)]
    return {
        "days": days, "currency": currency, "verified_at": VERIFIED_AT,
        "data_quality": {
            "events_recorded": has_events,
            "note_fr": None if has_events else "Aucun événement de visite enregistré sur la période : les visites et la conversion sont inconnues, pas nulles.",
            "note_en": None if has_events else "No visit event recorded in this period: visits and conversion are unknown, not zero.",
        },
        "funnel": funnel,
        "sales": {
            "orders": len(window_orders), "revenue": revenue if window_orders else None,
            "average_order": round(revenue / len(window_orders), 2) if window_orders else None,
            "conversion_rate": round(len(window_orders) / visits * 100, 2) if visits else None,
        },
        "top_products": sorted(top.values(), key=lambda r: (-r["revenue"], -r["quantity"]))[:10],
        "customers": {"new": new_customers if window_orders else None,
                      "recurring": recurring if window_orders else None,
                      "unknown": unknown_customers},
        "sources": [{"source": source, "orders": count} for source, count in sources.most_common(10)],
        "campaigns": [{"campaign": name, "orders": count} for name, count in campaigns.most_common(10)],
        "abandoned": {
            "open": sum(1 for c in window_carts if c.get("status") == "open"),
            "recovered": sum(1 for c in window_carts if c.get("status") == "recovered"),
            "reminders_sent": sum(int(c.get("reminders_sent") or 0) for c in window_carts),
        },
    }


def reminder_due(cart: Mapping[str, Any], settings: Mapping[str, Any], now: datetime,
                 opted_out: bool = False) -> Optional[str]:
    """Canal de relance dû, ou None : consentement, fenêtre, plafond, arrêt."""
    abandoned = normalize_settings({"abandoned": settings})["abandoned"] if "enabled" in (settings or {}) else normalize_settings(settings)["abandoned"]
    if not abandoned["enabled"] or opted_out or cart.get("status") != "open":
        return None
    if int(cart.get("reminders_sent") or 0) >= abandoned["max_reminders"]:
        return None
    updated = _parse_dt(cart.get("updated_at") or cart.get("created_at"))
    if not updated:
        return None
    # Fenêtre : après le délai choisi, et jamais plus de 7 jours après l'abandon.
    if now < updated + timedelta(hours=abandoned["delay_hours"]) or now > updated + timedelta(days=7):
        return None
    last = _parse_dt(cart.get("last_reminder_at"))
    if last and now < last + timedelta(hours=24):
        return None
    if abandoned["email"] and cart.get("consent_email") and cart.get("customer_email"):
        return "email"
    if abandoned["whatsapp"] and cart.get("consent_whatsapp") and cart.get("customer_phone"):
        return "whatsapp"
    return None


def admin_aggregates(*, accounts: Sequence[Mapping[str, Any]],
                     published_products: Mapping[str, int],
                     events: Sequence[Mapping[str, Any]],
                     orders: Sequence[Mapping[str, Any]],
                     carts: Sequence[Mapping[str, Any]],
                     now: datetime, days: int) -> Dict[str, Any]:
    """Segments plateforme seulement : aucun identifiant pixel, aucune audience."""
    start = now - timedelta(days=days)
    shops = [a for a in accounts if a.get("ecommerce_enabled")]
    traffic_owners = {str(e.get("user_id")) for e in events if _in_window(e.get("created_at"), start, now)}
    order_owners = {str(o.get("user_id")) for o in orders if _in_window(o.get("created_at"), start, now)
                    and str(o.get("status") or "pending") not in {"cancelled", "rejected"}}
    segments = {"shops_online": len(shops), "without_pixel": 0, "without_published_product": 0,
                "traffic_without_sale": 0, "abandoned_open": 0, "feed_incidents": 0}
    by_country: Dict[str, Counter] = defaultdict(Counter)
    for account in shops:
        settings = normalize_settings(account.get("ecommerce_marketing"))
        country = _country(account.get("country_code")) or "inconnu"
        by_country[country]["shops"] += 1
        if not any(entry["enabled"] for entry in settings["channels"].values()):
            segments["without_pixel"] += 1
            by_country[country]["without_pixel"] += 1
        if not published_products.get(str(account.get("owner_user_id")), 0):
            segments["without_published_product"] += 1
        if str(account.get("owner_user_id")) in traffic_owners and str(account.get("owner_user_id")) not in order_owners:
            segments["traffic_without_sale"] += 1
        if settings["feed"]["status"] in {"degraded", "error"}:
            segments["feed_incidents"] += 1
    segments["abandoned_open"] = sum(1 for c in carts if c.get("status") == "open")
    actions = [
        {"segment": "without_pixel", "count": segments["without_pixel"],
         "action_fr": "Proposer l'aide à l'installation du pixel du commerçant (ou WhatsApp/catalogue au Sénégal).",
         "action_en": "Offer help installing the merchant pixel (or WhatsApp/catalog in Senegal)."},
        {"segment": "without_published_product", "count": segments["without_published_product"],
         "action_fr": "Accompagner la publication des premiers produits avant toute publicité.",
         "action_en": "Help publish the first products before any advertising."},
        {"segment": "traffic_without_sale", "count": segments["traffic_without_sale"],
         "action_fr": "Vérifier prix, livraison et paiement de ces boutiques visitées sans commande.",
         "action_en": "Check prices, delivery and payment for visited shops without orders."},
        {"segment": "abandoned_open", "count": segments["abandoned_open"],
         "action_fr": "Rappeler la relance consentie des paniers abandonnés.",
         "action_en": "Remind merchants about consented abandoned-cart recovery."},
        {"segment": "feed_incidents", "count": segments["feed_incidents"],
         "action_fr": "Faire corriger photos ou prix manquants dans les flux catalogue.",
         "action_en": "Have missing photos or prices fixed in catalog feeds."},
    ]
    return {"days": days, "verified_at": VERIFIED_AT, "segments": segments, "actions": actions,
            "by_country": {country: dict(counts) for country, counts in sorted(by_country.items())},
            "privacy_fr": "Agrégats plateforme uniquement : ni identifiants de pixels, ni audiences des commerçants.",
            "privacy_en": "Platform aggregates only: no merchant pixel identifiers, no audiences."}
