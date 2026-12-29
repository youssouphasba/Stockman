"""Brouillons de campagnes publicitaires guidées du commerçant.

Phase « permissions » : le commerçant prépare sa campagne dans Stockman
(produit, objectif, budget saisi par lui, durée, zone), puis l'exporte ou
l'ouvre dans la plateforme où il paie directement. Aucun budget n'est inventé
ni pré-rempli, Stockman ne tient aucun fonds publicitaire.

La création par API reste fermée tant que les permissions d'écriture ne sont
pas accordées et vérifiées : Meta exige « ads_management » (la connexion
actuelle ne demande que « ads_read »), TikTok exige « Ads Management », et
Google exige un accès API de production approuvé en plus du compte choisi.
L'état fermé est explicite, avec ses raisons en français et en anglais, plutôt
qu'un bouton qui échouerait chez la plateforme.

Plateformes distinctes pour le commerçant, comme les emplacements réels :
Facebook, Instagram et WhatsApp sont trois choix séparés (même si un seul
compte Meta les connecte), Google et YouTube aussi. Le compte de connexion
reste technique et caché derrière le choix « où vos clients vous voient ».

Disponibilités : au Sénégal, Facebook/Instagram vers WhatsApp, Google et
YouTube sont possibles, sans Google Shopping ni TikTok complet ; Snapchat
n'est pas proposé dans cette phase. En France, toutes sont possibles.
"""

from __future__ import annotations

import csv
import io
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence
from urllib.parse import quote, urlencode

import ecommerce_marketing

# Plateforme = là où le client voit la publicité. Facebook, Instagram et
# WhatsApp sont distincts pour le commerçant ; le compte qui les connecte
# (Meta, Google) est un détail technique, jamais le choix affiché.
PROVIDERS = ("facebook", "instagram", "whatsapp", "google", "youtube", "tiktok")
CONNECTION_PROVIDER = {
    "facebook": "meta", "instagram": "meta", "whatsapp": "meta",
    "google": "google", "youtube": "google", "tiktok": "tiktok",
}
# Anciens brouillons « meta » : lus comme Facebook, jamais perdus.
LEGACY_PROVIDERS = {"meta": "facebook"}
VERIFIED_AT = "2026-12-18"

PROVIDER_LABELS = {
    "facebook": {"fr": "Facebook", "en": "Facebook"},
    "instagram": {"fr": "Instagram", "en": "Instagram"},
    "whatsapp": {"fr": "WhatsApp", "en": "WhatsApp"},
    "google": {"fr": "Google", "en": "Google"},
    "youtube": {"fr": "YouTube", "en": "YouTube"},
    "tiktok": {"fr": "TikTok", "en": "TikTok"},
}

# Conséquence du choix, en une phrase : le commerçant ne doit pas réfléchir.
PROVIDER_CONSEQUENCE = {
    "facebook": {"fr": "Vos clients voient la publicité sur Facebook, puis vous écrivent ou visitent la boutique.",
                 "en": "Customers see the ad on Facebook, then message you or visit the store."},
    "instagram": {"fr": "Vos clients voient la publicité sur Instagram (fil, stories, reels), puis vous écrivent ou visitent la boutique.",
                  "en": "Customers see the ad on Instagram (feed, stories, reels), then message you or visit the store."},
    "whatsapp": {"fr": "Vous partagez le produit sur WhatsApp : le client vous écrit directement, sans compte publicitaire.",
                 "en": "You share the product on WhatsApp: the customer messages you directly, no ad account needed."},
    "google": {"fr": "Vos clients vous trouvent sur Google quand ils cherchent, puis visitent la boutique.",
               "en": "Customers find you on Google when they search, then visit the store."},
    "youtube": {"fr": "Vos clients voient votre vidéo sur YouTube, puis visitent la boutique.",
                "en": "Customers watch your video on YouTube, then visit the store."},
    "tiktok": {"fr": "Vos clients voient votre vidéo sur TikTok, puis visitent la boutique.",
               "en": "Customers watch your video on TikTok, then visit the store."},
}

OBJECTIVES: Dict[str, List[Dict[str, str]]] = {
    "facebook": [
        {"id": "whatsapp_messages", "fr": "Recevoir des messages WhatsApp", "en": "Receive WhatsApp messages"},
        {"id": "website_traffic", "fr": "Faire visiter la boutique", "en": "Bring store visits"},
        {"id": "sales", "fr": "Vendre sur la boutique", "en": "Sell on the store"},
    ],
    "instagram": [
        {"id": "whatsapp_messages", "fr": "Recevoir des messages WhatsApp", "en": "Receive WhatsApp messages"},
        {"id": "website_traffic", "fr": "Faire visiter la boutique", "en": "Bring store visits"},
        {"id": "sales", "fr": "Vendre sur la boutique", "en": "Sell on the store"},
    ],
    "whatsapp": [
        {"id": "whatsapp_messages", "fr": "Recevoir des messages WhatsApp", "en": "Receive WhatsApp messages"},
    ],
    "google": [
        {"id": "website_traffic", "fr": "Faire visiter la boutique", "en": "Bring store visits"},
        {"id": "sales", "fr": "Vendre sur la boutique", "en": "Sell on the store"},
    ],
    "youtube": [
        {"id": "video_views", "fr": "Faire regarder la vidéo", "en": "Get video views"},
        {"id": "website_traffic", "fr": "Faire visiter la boutique", "en": "Bring store visits"},
    ],
    "tiktok": [
        {"id": "video_views", "fr": "Faire regarder la vidéo", "en": "Get video views"},
        {"id": "website_traffic", "fr": "Faire visiter la boutique", "en": "Bring store visits"},
        {"id": "sales", "fr": "Vendre sur la boutique", "en": "Sell on the store"},
    ],
}

WRITE_PERMISSION = {
    "facebook": "ads_management", "instagram": "ads_management",
    "google": "https://www.googleapis.com/auth/adwords",
    "youtube": "https://www.googleapis.com/auth/adwords",
    "tiktok": "2", "whatsapp": None,
}

PLATFORM_OPEN_URLS = {
    "facebook": "https://business.facebook.com/adsmanager/manage/campaigns",
    "instagram": "https://business.facebook.com/adsmanager/manage/campaigns",
    "google": "https://ads.google.com/aw/campaigns/new",
    "youtube": "https://ads.google.com/aw/campaigns/new",
    "tiktok": "https://ads.tiktok.com/i18n/campaigns",
}

_COUNTRY_RE = re.compile(r"^[A-Z]{2}$")
_MAX_BUDGET = 100_000_000


class CampaignDraftError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _country(value: Any) -> str:
    return str(value or "").strip().upper()[:2]


def provider_availability(provider: str, shop_country: Any,
                            target_countries: Sequence[str]) -> Dict[str, Any]:
    """Disponibilité réelle du canal pour le pays de la boutique et la zone visée."""
    if provider == "whatsapp":
        return {"status": "available", "verified_at": VERIFIED_AT,
                "note_fr": "Partage du produit et lien WhatsApp, sans compte publicitaire.",
                "note_en": "Product sharing and WhatsApp link, no ad account needed."}
    targets = list(target_countries) or [_country(shop_country)]
    worst: Optional[Dict[str, Any]] = None
    rank = {"unavailable": 0, "limited": 1, "available": 2}
    for target in targets:
        availability = ecommerce_marketing.channel_availability(
            CONNECTION_PROVIDER[provider], shop_country, target)
        if provider == "tiktok" and _country(shop_country) == "SN":
            # Promote seulement au Sénégal : pas de campagne Ads Manager complète.
            availability = {**availability, "status": "unavailable",
                            "note_fr": ("TikTok ne propose que Promote au Sénégal, sans compte "
                                        "publicitaire complet : campagne guidée fermée, "
                                        "utilisez Facebook, Instagram ou Google."),
                            "note_en": ("TikTok only offers Promote in Senegal, with no full "
                                        "ad account: guided campaigns are closed; use Meta "
                                        "to WhatsApp or Google Ads.")}
        if worst is None or rank[availability["status"]] < rank[worst["status"]]:
            worst = availability
    return worst or {"status": "limited", "verified_at": VERIFIED_AT}


def validate_draft(data: Mapping[str, Any], *, shop_country: Any,
                   product: Mapping[str, Any], currency: str,
                   base_url: str, today: Optional[date] = None) -> Dict[str, Any]:
    """Brouillon validé, prêt à enregistrer. Lève CampaignDraftError sinon.

    Le budget, la durée et la zone viennent du commerçant : aucune valeur
    n'est inventée ni pré-remplie par Stockman.
    """
    today = today or datetime.now(timezone.utc).date()
    provider = str(data.get("provider") or "").strip().lower()
    provider = LEGACY_PROVIDERS.get(provider, provider)
    if provider not in PROVIDERS:
        raise CampaignDraftError(
            422, "unknown_provider",
            "Choisissez où vos clients vous voient : Facebook, Instagram, "
            "WhatsApp, Google, YouTube ou TikTok.")
    objective = str(data.get("objective") or "").strip()
    allowed = {item["id"] for item in OBJECTIVES[provider]}
    if objective not in allowed:
        raise CampaignDraftError(
            422, "unknown_objective",
            "Choisissez un objectif proposé pour cette plateforme.")
    product_id = str(product.get("product_id") or "").strip()
    product_name = str(product.get("name") or "").strip()
    if not product_id or not product_name:
        raise CampaignDraftError(422, "unknown_product",
                                 "Choisissez un produit publié de votre boutique.")

    if provider == "whatsapp" and not str(data.get("budget_amount") or "").strip():
        # Partage WhatsApp : aucun budget, aucune durée à inventer.
        data = {**data, "budget_amount": 0, "budget_type": "total",
                "duration_days": data.get("duration_days") or 1}
    raw_budget = data.get("budget_amount")
    if raw_budget is None or (isinstance(raw_budget, str) and not raw_budget.strip()):
        raise CampaignDraftError(
            422, "budget_required",
            "Saisissez votre budget : Stockman ne propose aucun montant à votre place.")
    try:
        budget = float(str(raw_budget).replace(",", ".").replace(" ", ""))
    except (TypeError, ValueError):
        raise CampaignDraftError(422, "budget_invalid",
                                 "Le budget doit être un montant, par exemple 15000.")
    if not ((budget == 0 and provider == "whatsapp") or 0 < budget <= _MAX_BUDGET):
        raise CampaignDraftError(422, "budget_invalid",
                                 "Le budget doit être supérieur à 0.")
    budget_type = str(data.get("budget_type") or "").strip().lower()
    if budget_type not in {"daily", "total"}:
        raise CampaignDraftError(422, "budget_type_required",
                                 "Précisez si le budget est par jour ou pour toute la campagne.")

    try:
        duration = int(data.get("duration_days"))
    except (TypeError, ValueError):
        raise CampaignDraftError(422, "duration_required",
                                 "Saisissez la durée de la campagne, en jours.")
    if not (1 <= duration <= 90):
        raise CampaignDraftError(422, "duration_invalid",
                                 "La durée doit être entre 1 et 90 jours.")

    raw_start = str(data.get("start_date") or "").strip()
    if raw_start:
        try:
            start = date.fromisoformat(raw_start)
        except ValueError:
            raise CampaignDraftError(422, "start_date_invalid",
                                     "La date de début doit être au format AAAA-MM-JJ.")
        if start < today:
            raise CampaignDraftError(422, "start_date_past",
                                     "La date de début ne peut pas être dans le passé.")
    else:
        start = today
    end = start + timedelta(days=duration - 1)

    raw_countries = data.get("target_countries")
    if isinstance(raw_countries, str):
        raw_countries = re.split(r"[,\s]+", raw_countries)
    countries: List[str] = []
    for value in raw_countries or []:
        code = _country(value)
        if not code:
            continue
        if not _COUNTRY_RE.match(code):
            raise CampaignDraftError(
                422, "target_country_invalid",
                "La zone se saisit en codes pays, par exemple SN ou FR.")
        if code not in countries:
            countries.append(code)
    if not countries:
        raise CampaignDraftError(
            422, "target_country_required",
            "Saisissez la zone visée, en codes pays (par exemple SN ou FR).")
    if len(countries) > 10:
        raise CampaignDraftError(422, "target_country_invalid",
                                 "Dix pays au maximum par campagne.")
    city = str(data.get("target_city") or "").strip()[:120] or None

    availability = provider_availability(provider, shop_country, countries)
    if availability["status"] == "unavailable":
        raise CampaignDraftError(422, "provider_unavailable",
                                 availability.get("note_fr") or
                                 "Cette plateforme n'est pas disponible pour cette zone.")

    name = str(data.get("name") or "").strip()[:160] or f"{product_name} — {PROVIDER_LABELS[provider]['fr']}"
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "campagne"
    destination = (
        f"{base_url.rstrip('/')}/produit/{quote(product_id)}?"
        + urlencode({"utm_source": provider, "utm_medium": "cpc" if provider != "whatsapp" else "share",
                     "utm_campaign": slug}))
    total_budget = budget * duration if budget_type == "daily" else budget
    headline = str(data.get("headline") or "").strip()[:120] or product_name[:120]
    default_copy = (
        f"Découvrez {product_name}"
        + (f" à {int(product['selling_price']) if float(product.get('selling_price') or 0).is_integer() else product.get('selling_price')} {currency}" if product.get("selling_price") else "")
        + ". Commandez dès maintenant — stock limité."
    )
    primary_text = str(data.get("primary_text") or "").strip()[:1000] or default_copy
    product_image = str(product.get("image") or product.get("image_url") or data.get("product_image") or "").strip()[:600] or None
    return {
        "draft_id": f"adcamp_{secrets.token_hex(8)}",
        "status": "draft",
        "provider": provider,
        "objective": objective,
        "name": name,
        "headline": headline,
        "primary_text": primary_text,
        "product_id": product_id,
        "product_name": product_name,
        "product_price": product.get("selling_price"),
        "product_image": product_image,
        "budget_amount": budget,
        "budget_type": budget_type,
        "budget_total": total_budget,
        "currency": currency,
        "duration_days": duration,
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "target_countries": countries,
        "target_city": city,
        "destination_url": destination,
        "availability": availability,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


# Devises sans sous-unités (offset=1) dans l'API Meta Ads (vs centimes x100 pour EUR, USD…).
ZERO_DECIMAL_META_CURRENCIES = {
    "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "MGA",
    "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
}


def meta_minor_units(amount: float, currency: str) -> int:
    cur = str(currency or "XOF").strip().upper()
    factor = 1 if cur in ZERO_DECIMAL_META_CURRENCIES else 100
    return max(1, int(round(float(amount) * factor)))


def api_creation_state(provider: str, connection: Optional[Mapping[str, Any]],
                       *, platform_enabled: bool, configured: bool,
                       google_dev_token_configured: bool = True) -> Dict[str, Any]:
    """État de la création directe par API sur Meta (Facebook/Instagram), TikTok et Google/YouTube."""
    reasons_fr: List[str] = []
    reasons_en: List[str] = []
    conn_provider = CONNECTION_PROVIDER.get(provider)
    if provider == "whatsapp":
        reasons_fr.append("Partage direct du produit sur WhatsApp, sans compte publicitaire requis.")
        reasons_en.append("Direct WhatsApp product share, no ad account required.")
        return {"can_create_api": False, "status": "export_only",
                "reasons_fr": reasons_fr, "reasons_en": reasons_en}
    if not platform_enabled:
        reasons_fr.append("Les connexions publicitaires de cette plateforme sont désactivées.")
        reasons_en.append("Ad connections for this platform are disabled.")
    if not configured:
        reasons_fr.append("Les clés OAuth de cette plateforme ne sont pas encore configurées sur le serveur.")
        reasons_en.append("OAuth app credentials for this platform are not configured on the server yet.")
    if conn_provider == "google" and not google_dev_token_configured:
        reasons_fr.append("Le jeton développeur Google Ads (GOOGLE_ADS_DEVELOPER_TOKEN) n'est pas encore configuré sur le serveur.")
        reasons_en.append("Google Ads developer token (GOOGLE_ADS_DEVELOPER_TOKEN) is not configured on the server yet.")
    raw = connection if isinstance(connection, Mapping) else {}
    if raw.get("status") != "connected":
        reasons_fr.append("Connectez d'abord votre compte publicitaire dans l'onglet Comptes & Pixels.")
        reasons_en.append("Connect your ad account first in Accounts & Pixels.")
    selected = raw.get("selected") if isinstance(raw.get("selected"), Mapping) else {}
    account_key = "google_ads_account" if conn_provider == "google" else "ad_account"
    if not selected.get(account_key):
        reasons_fr.append("Sélectionnez le compte publicitaire à utiliser.")
        reasons_en.append("Select the ad account to use.")
    if conn_provider == "meta" and not selected.get("page"):
        reasons_fr.append("Sélectionnez la Page Facebook qui diffusera vos publicités.")
        reasons_en.append("Select the Facebook Page that will publish your ads.")
    granted = [str(item) for item in (raw.get("granted_scopes") or [])]
    permission = WRITE_PERMISSION.get(provider)
    if permission and granted and permission not in granted:
        reasons_fr.append(
            f"Reconnectez votre compte pour accorder la permission « {permission} » nécessaire au lancement direct.")
        reasons_en.append(
            f"Reconnect your account to grant the “{permission}” permission required for direct publishing.")
    elif permission and not granted and raw.get("status") != "connected":
        reasons_fr.append(f"Permission requise : {permission}.")
        reasons_en.append(f"Required permission: {permission}.")

    has_perm = (not permission) or (permission in granted) or (conn_provider == "tiktok" and not granted and raw.get("status") == "connected")
    if conn_provider == "meta":
        if (platform_enabled and configured and raw.get("status") == "connected"
                and selected.get("ad_account") and selected.get("page") and has_perm):
            return {"can_create_api": True, "status": "ready", "required_permission": permission, "reasons_fr": [], "reasons_en": []}
        return {"can_create_api": False, "status": "needs_setup", "required_permission": permission, "reasons_fr": reasons_fr, "reasons_en": reasons_en}

    if conn_provider == "tiktok":
        if (platform_enabled and configured and raw.get("status") == "connected"
                and selected.get("ad_account") and has_perm):
            return {"can_create_api": True, "status": "ready", "required_permission": permission, "reasons_fr": [], "reasons_en": []}
        return {"can_create_api": False, "status": "needs_setup", "required_permission": permission, "reasons_fr": reasons_fr, "reasons_en": reasons_en}

    if conn_provider == "google":
        if (platform_enabled and configured and google_dev_token_configured
                and raw.get("status") == "connected" and selected.get("google_ads_account") and has_perm):
            return {"can_create_api": True, "status": "ready", "required_permission": permission, "reasons_fr": [], "reasons_en": []}
        return {"can_create_api": False, "status": "needs_setup", "required_permission": permission, "reasons_fr": reasons_fr, "reasons_en": reasons_en}

    return {"can_create_api": False, "status": "closed_permissions",
            "required_permission": permission,
            "reasons_fr": reasons_fr, "reasons_en": reasons_en}


# Catalogue des pays ciblables : libellés FR/EN, région, ville d'exemple,
# identifiants officiels Google Ads (geoTargetConstants) et TikTok (location_ids GeoNames).
TARGET_COUNTRIES: Tuple[Dict[str, str], ...] = (
    # Afrique de l'Ouest
    {"code": "SN", "fr": "Sénégal", "en": "Senegal", "region": "west_africa", "city": "Dakar", "google_geo_id": "2686", "tiktok_id": "2245662"},
    {"code": "CI", "fr": "Côte d’Ivoire", "en": "Ivory Coast", "region": "west_africa", "city": "Abidjan", "google_geo_id": "2384", "tiktok_id": "2287781"},
    {"code": "ML", "fr": "Mali", "en": "Mali", "region": "west_africa", "city": "Bamako", "google_geo_id": "2466", "tiktok_id": "2453866"},
    {"code": "BF", "fr": "Burkina Faso", "en": "Burkina Faso", "region": "west_africa", "city": "Ouagadougou", "google_geo_id": "2854", "tiktok_id": "2361809"},
    {"code": "BJ", "fr": "Bénin", "en": "Benin", "region": "west_africa", "city": "Cotonou", "google_geo_id": "2204", "tiktok_id": "2395170"},
    {"code": "TG", "fr": "Togo", "en": "Togo", "region": "west_africa", "city": "Lomé", "google_geo_id": "2768", "tiktok_id": "2363686"},
    {"code": "GN", "fr": "Guinée", "en": "Guinea", "region": "west_africa", "city": "Conakry", "google_geo_id": "2324", "tiktok_id": "2420477"},
    {"code": "NE", "fr": "Niger", "en": "Niger", "region": "west_africa", "city": "Niamey", "google_geo_id": "2562", "tiktok_id": "2440476"},
    {"code": "MR", "fr": "Mauritanie", "en": "Mauritania", "region": "west_africa", "city": "Nouakchott", "google_geo_id": "2478", "tiktok_id": "2378080"},
    {"code": "GH", "fr": "Ghana", "en": "Ghana", "region": "west_africa", "city": "Accra", "google_geo_id": "2288", "tiktok_id": "2300660"},
    {"code": "NG", "fr": "Nigeria", "en": "Nigeria", "region": "west_africa", "city": "Lagos", "google_geo_id": "2566", "tiktok_id": "2328926"},
    # Afrique centrale & Océan Indien
    {"code": "CM", "fr": "Cameroun", "en": "Cameroon", "region": "central_africa", "city": "Douala", "google_geo_id": "2120", "tiktok_id": "2233387"},
    {"code": "GA", "fr": "Gabon", "en": "Gabon", "region": "central_africa", "city": "Libreville", "google_geo_id": "2266", "tiktok_id": "2400553"},
    {"code": "CG", "fr": "Congo-Brazzaville", "en": "Republic of the Congo", "region": "central_africa", "city": "Brazzaville", "google_geo_id": "2178", "tiktok_id": "2260494"},
    {"code": "CD", "fr": "RD Congo", "en": "DR Congo", "region": "central_africa", "city": "Kinshasa", "google_geo_id": "2180", "tiktok_id": "203312"},
    {"code": "TD", "fr": "Tchad", "en": "Chad", "region": "central_africa", "city": "N’Djamena", "google_geo_id": "2148", "tiktok_id": "2434508"},
    {"code": "MG", "fr": "Madagascar", "en": "Madagascar", "region": "central_africa", "city": "Antananarivo", "google_geo_id": "2450", "tiktok_id": "1062947"},
    {"code": "MU", "fr": "Maurice", "en": "Mauritius", "region": "central_africa", "city": "Port-Louis", "google_geo_id": "2480", "tiktok_id": "934292"},
    # Maghreb
    {"code": "MA", "fr": "Maroc", "en": "Morocco", "region": "maghreb", "city": "Casablanca", "google_geo_id": "2504", "tiktok_id": "2542007"},
    {"code": "TN", "fr": "Tunisie", "en": "Tunisia", "region": "maghreb", "city": "Tunis", "google_geo_id": "2788", "tiktok_id": "2464461"},
    {"code": "DZ", "fr": "Algérie", "en": "Algeria", "region": "maghreb", "city": "Alger", "google_geo_id": "2012", "tiktok_id": "2589581"},
    # Europe
    {"code": "FR", "fr": "France", "en": "France", "region": "europe", "city": "Paris", "google_geo_id": "2250", "tiktok_id": "3017382"},
    {"code": "BE", "fr": "Belgique", "en": "Belgium", "region": "europe", "city": "Bruxelles", "google_geo_id": "2056", "tiktok_id": "2802361"},
    {"code": "CH", "fr": "Suisse", "en": "Switzerland", "region": "europe", "city": "Genève", "google_geo_id": "2756", "tiktok_id": "2658434"},
    {"code": "LU", "fr": "Luxembourg", "en": "Luxembourg", "region": "europe", "city": "Luxembourg", "google_geo_id": "2442", "tiktok_id": "2960313"},
    {"code": "DE", "fr": "Allemagne", "en": "Germany", "region": "europe", "city": "Berlin", "google_geo_id": "2276", "tiktok_id": "2921044"},
    {"code": "ES", "fr": "Espagne", "en": "Spain", "region": "europe", "city": "Madrid", "google_geo_id": "2724", "tiktok_id": "2510769"},
    {"code": "IT", "fr": "Italie", "en": "Italy", "region": "europe", "city": "Milan", "google_geo_id": "2380", "tiktok_id": "3175395"},
    {"code": "PT", "fr": "Portugal", "en": "Portugal", "region": "europe", "city": "Lisbonne", "google_geo_id": "2620", "tiktok_id": "2264397"},
    {"code": "NL", "fr": "Pays-Bas", "en": "Netherlands", "region": "europe", "city": "Amsterdam", "google_geo_id": "2528", "tiktok_id": "2750405"},
    {"code": "GB", "fr": "Royaume-Uni", "en": "United Kingdom", "region": "europe", "city": "Londres", "google_geo_id": "2826", "tiktok_id": "2635167"},
    # Amérique du Nord & Moyen-Orient
    {"code": "CA", "fr": "Canada", "en": "Canada", "region": "north_america", "city": "Montréal", "google_geo_id": "2124", "tiktok_id": "6251999"},
    {"code": "US", "fr": "États-Unis", "en": "United States", "region": "north_america", "city": "New York", "google_geo_id": "2840", "tiktok_id": "6252001"},
    {"code": "AE", "fr": "Émirats arabes unis", "en": "UAE", "region": "other", "city": "Dubaï", "google_geo_id": "2784", "tiktok_id": "290557"},
)
TARGET_COUNTRIES_BY_CODE: Dict[str, Dict[str, str]] = {item["code"]: item for item in TARGET_COUNTRIES}


def suggested_countries_for_shop(shop_country: Any) -> List[Dict[str, str]]:
    """Retourne les raccourcis pays adaptés à la boutique (son pays en premier + voisins régionaux)."""
    code = _country(shop_country) or "FR"
    shop_entry = TARGET_COUNTRIES_BY_CODE.get(code)
    region = shop_entry["region"] if shop_entry else "europe"

    region_order = {
        "west_africa": ("SN", "CI", "ML", "BF", "BJ", "FR"),
        "central_africa": ("CM", "GA", "CG", "CD", "CI", "FR"),
        "maghreb": ("MA", "TN", "DZ", "FR", "BE"),
        "europe": ("FR", "BE", "CH", "LU", "DE", "ES"),
        "north_america": ("CA", "US", "FR", "GB"),
    }.get(region, ("FR", "BE", "CH", "SN", "CI"))

    ordered_codes: List[str] = [code]
    for candidate in region_order:
        if candidate not in ordered_codes:
            ordered_codes.append(candidate)
        if len(ordered_codes) >= 5:
            break

    result: List[Dict[str, str]] = []
    for c in ordered_codes:
        entry = TARGET_COUNTRIES_BY_CODE.get(c)
        if entry:
            result.append({"code": c, "label_fr": entry["fr"], "label_en": entry["en"]})
        else:
            result.append({"code": c, "label_fr": c, "label_en": c})
    return result


def available_countries_list() -> List[Dict[str, str]]:
    """Liste complète des pays proposés dans le sélecteur d'audience."""
    return sorted(
        [{"code": item["code"], "label_fr": item["fr"], "label_en": item["en"]} for item in TARGET_COUNTRIES],
        key=lambda x: x["label_fr"],
    )


def example_city_for_country(shop_country: Any) -> str:
    code = _country(shop_country)
    entry = TARGET_COUNTRIES_BY_CODE.get(code)
    return entry["city"] if entry else "Paris"


def budget_placeholder_for_currency(currency: Any) -> str:
    cur = str(currency or "").strip().upper()
    if cur in {"XOF", "XAF", "GNF", "MGA", "CDF", "RWF", "BIF", "KMF", "DJF"}:
        return f"Ex. 5000 ({cur})"
    if cur in {"MAD", "TND", "DZD"}:
        return f"Ex. 150 ({cur})"
    if cur:
        return f"Ex. 15 ({cur})"
    return "Ex. 15"


def build_tiktok_campaign_payloads(
    draft: Mapping[str, Any],
    selected: Mapping[str, Any],
    *,
    activate_now: bool = False,
) -> Dict[str, Any]:
    """Construit les payloads officiels TikTok Marketing API v1.3 (Campaign + AdGroup)."""
    advertiser_id = str(selected.get("ad_account") or "").strip()
    if not advertiser_id:
        raise CampaignDraftError(409, "tiktok_ad_account_missing", "Sélectionnez d'abord un compte publicitaire TikTok.")

    op_status = "ENABLE" if activate_now else "DISABLE"
    objective = str(draft.get("objective") or "website_traffic")
    pixel_id = str(selected.get("pixel") or "").strip() or None

    if objective == "sales" and pixel_id:
        objective_type = "WEB_CONVERSIONS"
        optimization_goal = "CONVERT"
        billing_event = "OCPM"
    elif objective == "video_views":
        objective_type = "VIDEO_VIEWS"
        optimization_goal = "VIDEO_VIEW"
        billing_event = "CPV"
    else:
        objective_type = "TRAFFIC"
        optimization_goal = "CLICK"
        billing_event = "CPC"

    budget_type = str(draft.get("budget_type") or "daily")
    budget_mode = "BUDGET_MODE_TOTAL" if budget_type == "total" else "BUDGET_MODE_DAY"
    budget_val = round(float(draft.get("budget_amount") or 0), 2)

    campaign_payload: Dict[str, Any] = {
        "advertiser_id": advertiser_id,
        "campaign_name": str(draft.get("name") or "Campagne Stockman")[:150],
        "objective_type": objective_type,
        "budget_mode": budget_mode,
        "budget": budget_val,
        "operation_status": op_status,
    }

    location_ids = [
        TARGET_COUNTRIES_BY_CODE[c]["tiktok_id"]
        for c in (draft.get("target_countries") or [])
        if c in TARGET_COUNTRIES_BY_CODE and TARGET_COUNTRIES_BY_CODE[c].get("tiktok_id")
    ]

    adgroup_payload: Dict[str, Any] = {
        "advertiser_id": advertiser_id,
        "adgroup_name": f"{draft.get('name') or 'Campagne'} — Groupe"[:150],
        "placement_type": "PLACEMENT_TYPE_AUTOMATIC",
        "budget_mode": budget_mode,
        "budget": budget_val,
        "schedule_type": "SCHEDULE_START_END",
        "schedule_start_time": f"{draft.get('start_date')} 00:00:00",
        "schedule_end_time": f"{draft.get('end_date')} 23:59:59",
        "optimization_goal": optimization_goal,
        "billing_event": billing_event,
        "operation_status": op_status,
    }
    if location_ids:
        adgroup_payload["location_ids"] = location_ids
    if pixel_id and objective_type == "WEB_CONVERSIONS":
        adgroup_payload["pixel_id"] = pixel_id
        adgroup_payload["optimization_event"] = "COMPLETE_PAYMENT"

    return {
        "advertiser_id": advertiser_id,
        "operation_status": op_status,
        "campaign": campaign_payload,
        "adgroup": adgroup_payload,
    }


def build_google_ads_payloads(
    draft: Mapping[str, Any],
    selected: Mapping[str, Any],
    *,
    activate_now: bool = False,
) -> Dict[str, Any]:
    """Construit les payloads officiels Google Ads REST API v18 (CampaignBudget + Campaign)."""
    raw_customer = str(selected.get("google_ads_account") or "").strip()
    customer_id = re.sub(r"[^\d]", "", raw_customer)
    if not customer_id:
        raise CampaignDraftError(409, "google_ads_account_missing", "Sélectionnez d'abord un compte Google Ads.")

    status_value = "ENABLED" if activate_now else "PAUSED"
    provider = str(draft.get("provider") or "google")
    channel_type = "VIDEO" if provider == "youtube" else "SEARCH"

    budget_val = float(draft.get("budget_amount") or 0)
    duration = max(1, int(draft.get("duration_days") or 1))
    daily_amount = budget_val if str(draft.get("budget_type") or "daily") == "daily" else (budget_val / duration)
    amount_micros = str(max(10_000, int(round(daily_amount * 1_000_000))))

    budget_payload = {
        "operations": [{
            "create": {
                "name": f"Budget {draft.get('name') or 'Stockman'} ({draft.get('draft_id')})"[:120],
                "amountMicros": amount_micros,
                "deliveryMethod": "STANDARD",
                "explicitlyShared": False,
            }
        }]
    }

    start_date_compact = str(draft.get("start_date") or "").replace("-", "")
    end_date_compact = str(draft.get("end_date") or "").replace("-", "")

    campaign_create: Dict[str, Any] = {
        "name": str(draft.get("name") or "Campagne Stockman")[:150],
        "advertisingChannelType": channel_type,
        "status": status_value,
        "manualCpc": {},
    }
    if start_date_compact:
        campaign_create["startDate"] = start_date_compact
    if end_date_compact:
        campaign_create["endDate"] = end_date_compact

    geo_target_constants = [
        f"geoTargetConstants/{TARGET_COUNTRIES_BY_CODE[c]['google_geo_id']}"
        for c in (draft.get("target_countries") or [])
        if c in TARGET_COUNTRIES_BY_CODE and TARGET_COUNTRIES_BY_CODE[c].get("google_geo_id")
    ]

    return {
        "customer_id": customer_id,
        "status": status_value,
        "budget": budget_payload,
        "campaign_create": campaign_create,
        "geo_target_constants": geo_target_constants,
    }


def build_meta_graph_payloads(
    draft: Mapping[str, Any],
    selected: Mapping[str, Any],
    *,
    activate_now: bool = False,
    whatsapp_phone: Optional[str] = None,
    meta_city: Optional[Mapping[str, Any]] = None,
) -> Dict[str, Any]:
    """Construit les payloads officiels Meta Marketing API (Campaign, AdSet, AdCreative, Ad)."""
    raw_account = str(selected.get("ad_account") or "").strip()
    if not raw_account:
        raise CampaignDraftError(409, "meta_ad_account_missing", "Sélectionnez d'abord un compte publicitaire Meta.")
    act_id = raw_account if raw_account.startswith("act_") else f"act_{raw_account}"
    page_id = str(selected.get("page") or "").strip()
    if not page_id:
        raise CampaignDraftError(409, "meta_page_missing", "Sélectionnez d'abord une Page Facebook dans Comptes & Pixels.")

    status_value = "ACTIVE" if activate_now else "PAUSED"
    objective = str(draft.get("objective") or "website_traffic")
    pixel_id = str(selected.get("pixel") or "").strip() or None
    ig_actor_id = str(selected.get("instagram_account") or "").strip() or None
    provider = str(draft.get("provider") or "facebook")

    if objective == "sales" and pixel_id:
        meta_objective = "OUTCOME_SALES"
        optimization_goal = "OFFSITE_CONVERSIONS"
    else:
        meta_objective = "OUTCOME_TRAFFIC"
        optimization_goal = "LINK_CLICKS"

    campaign_payload: Dict[str, Any] = {
        "name": str(draft.get("name") or "Campagne Stockman")[:150],
        "objective": meta_objective,
        "status": status_value,
        "special_ad_categories": [],
    }

    minor_budget = meta_minor_units(float(draft.get("budget_amount") or 0), str(draft.get("currency") or "XOF"))
    budget_type = str(draft.get("budget_type") or "daily")
    start_iso = f"{draft.get('start_date')}T00:00:00+0000"
    end_iso = f"{draft.get('end_date')}T23:59:59+0000"

    if meta_city and meta_city.get("key"):
        geo_locations: Dict[str, Any] = {
            "cities": [{
                "key": str(meta_city["key"]),
                "radius": int(meta_city.get("radius") or 25),
                "distance_unit": "kilometer",
            }]
        }
    else:
        geo_locations = {"countries": list(draft.get("target_countries") or ["FR"])}

    targeting: Dict[str, Any] = {
        "geo_locations": geo_locations,
    }
    if provider == "instagram":
        targeting["publisher_platforms"] = ["instagram"]
    elif provider == "facebook":
        targeting["publisher_platforms"] = ["facebook", "instagram"]

    adset_payload: Dict[str, Any] = {
        "name": f"{draft.get('name') or 'Campagne'} — Ensemble"[:150],
        "billing_event": "IMPRESSIONS",
        "optimization_goal": optimization_goal,
        "bid_strategy": "LOWEST_COST_WITHOUT_CAP",
        "targeting": targeting,
        "start_time": start_iso,
        "status": status_value,
    }
    if budget_type == "total":
        adset_payload["lifetime_budget"] = minor_budget
        adset_payload["end_time"] = end_iso
    else:
        adset_payload["daily_budget"] = minor_budget
        if int(draft.get("duration_days") or 0) > 0:
            adset_payload["end_time"] = end_iso

    if meta_objective == "OUTCOME_SALES" and pixel_id:
        adset_payload["promoted_object"] = {
            "pixel_id": pixel_id,
            "custom_event_type": "PURCHASE",
        }

    destination_url = str(draft.get("destination_url") or "")
    cta_type = "SHOP_NOW"
    if objective == "whatsapp_messages" and whatsapp_phone:
        digits = re.sub(r"[^\d]", "", whatsapp_phone)
        if digits:
            msg = f"Bonjour, je suis intéressé(e) par {draft.get('product_name') or 'votre produit'} : {destination_url}"
            destination_url = f"https://wa.me/{digits}?text={quote(msg)}"
            cta_type = "WHATSAPP_MESSAGE"

    link_data: Dict[str, Any] = {
        "link": destination_url,
        "message": str(draft.get("primary_text") or draft.get("product_name") or ""),
        "name": str(draft.get("headline") or draft.get("product_name") or "")[:120],
        "call_to_action": {
            "type": cta_type,
            "value": {"link": destination_url},
        },
    }
    product_image = str(draft.get("product_image") or "").strip()
    if product_image.startswith("https://") or product_image.startswith("http://"):
        link_data["picture"] = product_image

    story_spec: Dict[str, Any] = {
        "page_id": page_id,
        "link_data": link_data,
    }
    if ig_actor_id:
        story_spec["instagram_actor_id"] = ig_actor_id

    creative_payload: Dict[str, Any] = {
        "name": f"{draft.get('name') or 'Campagne'} — Créa"[:150],
        "object_story_spec": story_spec,
    }

    return {
        "act_id": act_id,
        "status": status_value,
        "campaign": campaign_payload,
        "adset": adset_payload,
        "creative": creative_payload,
    }


def draft_view(draft: Mapping[str, Any], api_state: Mapping[str, Any]) -> Dict[str, Any]:
    """Vue commerçant d'une campagne (brouillon ou publiée sur Meta)."""
    provider = LEGACY_PROVIDERS.get(str(draft.get("provider") or ""),
                                    str(draft.get("provider") or ""))
    open_url = PLATFORM_OPEN_URLS.get(provider)
    if provider == "whatsapp":
        msg = draft.get("primary_text") or draft.get("product_name")
        text = f"{msg}\n{draft.get('destination_url')}"
        open_url = f"https://wa.me/?text={quote(text)}"
    external_id = (
        draft.get("meta_campaign_id")
        or draft.get("tiktok_campaign_id")
        or draft.get("google_campaign_id")
        or draft.get("external_campaign_id")
    )
    external_platform = (
        "meta" if draft.get("meta_campaign_id")
        else "tiktok" if draft.get("tiktok_campaign_id")
        else "google" if draft.get("google_campaign_id")
        else draft.get("external_platform")
    )
    insights = draft.get("platform_insights") or draft.get("meta_insights")
    return {
        "provider": provider,
        **{key: draft.get(key) for key in (
            "draft_id", "status", "objective", "name", "headline", "primary_text",
            "product_id", "product_name", "product_price", "product_image",
            "budget_amount", "budget_type", "budget_total", "currency",
            "duration_days", "start_date", "end_date",
            "target_countries", "target_city", "destination_url", "created_at",
            "meta_campaign_id", "meta_adset_id", "meta_creative_id", "meta_ad_id",
            "tiktok_campaign_id", "tiktok_adgroup_id",
            "google_campaign_id", "google_budget_resource",
            "meta_status", "published_at", "meta_insights", "last_error")},
        "external_campaign_id": external_id,
        "external_platform": external_platform,
        "platform_insights": insights,
        "provider_label_fr": PROVIDER_LABELS.get(provider, {}).get("fr", provider),
        "provider_label_en": PROVIDER_LABELS.get(provider, {}).get("en", provider),
        "open_url": open_url,
        "api_creation": dict(api_state),
    }


def export_json(draft: Mapping[str, Any]) -> Dict[str, Any]:
    """Brouillon exportable, à recopier dans la plateforme."""
    return {
        "stockman_campaign_draft": 1,
        "provider": draft.get("provider"),
        "objective": draft.get("objective"),
        "name": draft.get("name"),
        "product": {"id": draft.get("product_id"), "name": draft.get("product_name"),
                    "price": draft.get("product_price")},
        "budget": {"amount": draft.get("budget_amount"), "type": draft.get("budget_type"),
                   "total": draft.get("budget_total"), "currency": draft.get("currency")},
        "schedule": {"start_date": draft.get("start_date"), "end_date": draft.get("end_date"),
                     "duration_days": draft.get("duration_days")},
        "targeting": {"countries": draft.get("target_countries"),
                      "city": draft.get("target_city")},
        "destination_url": draft.get("destination_url"),
        "note_fr": ("Brouillon préparé dans Stockman. Créez la campagne dans la plateforme "
                    "avec votre compte : le budget est payé directement à la plateforme, "
                    "jamais à Stockman."),
        "note_en": ("Draft prepared in Stockman. Create the campaign on the platform "
                    "with your account: the budget is paid directly to the platform, "
                    "never to Stockman."),
    }


def export_csv(draft: Mapping[str, Any]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["champ", "valeur"])
    rows = [
        ("plateforme", draft.get("provider")), ("objectif", draft.get("objective")),
        ("nom", draft.get("name")), ("produit", draft.get("product_name")),
        ("produit_id", draft.get("product_id")),
        ("budget", draft.get("budget_amount")), ("budget_type", draft.get("budget_type")),
        ("budget_total", draft.get("budget_total")), ("devise", draft.get("currency")),
        ("debut", draft.get("start_date")), ("fin", draft.get("end_date")),
        ("duree_jours", draft.get("duration_days")),
        ("pays", " ".join(draft.get("target_countries") or [])),
        ("ville", draft.get("target_city") or ""),
        ("url_destination", draft.get("destination_url")),
    ]
    for key, value in rows:
        writer.writerow([key, "" if value is None else value])
    return buffer.getvalue()


def options_view(
    shop_country: Any,
    api_states: Mapping[str, Any],
    *,
    currency: Optional[str] = None,
) -> Dict[str, Any]:
    """Plateformes, objectifs, ciblage pays et disponibilités proposés au commerçant."""
    country = _country(shop_country)
    providers = []
    for provider in PROVIDERS:
        availability = provider_availability(provider, country, [country] if country else [])
        providers.append({
            "provider": provider,
            "label_fr": PROVIDER_LABELS[provider]["fr"],
            "label_en": PROVIDER_LABELS[provider]["en"],
            "consequence_fr": PROVIDER_CONSEQUENCE[provider]["fr"],
            "consequence_en": PROVIDER_CONSEQUENCE[provider]["en"],
            "connection_provider": CONNECTION_PROVIDER[provider],
            "objectives": OBJECTIVES[provider],
            "availability": availability,
            "api_creation": dict(api_states.get(provider) or {}),
        })
    cur = str(currency or "").strip().upper() or None
    return {
        "country_code": country or None,
        "currency": cur,
        "suggested_countries": suggested_countries_for_shop(country),
        "available_countries": available_countries_list(),
        "example_city": example_city_for_country(country),
        "budget_placeholder": budget_placeholder_for_currency(cur),
        "verified_at": VERIFIED_AT,
        "providers": providers,
        "note_fr": ("Créez et pilotez vos publicités directement depuis Stockman sur Facebook, Instagram, TikTok et Google/YouTube "
                    "(dès que votre compte publicitaire est connecté), ou partagez en 1 clic sur WhatsApp. Votre budget est payé directement à la plateforme, sans aucun montant imposé."),
        "note_en": ("Create and manage your ads directly from Stockman on Facebook, Instagram, TikTok, and Google/YouTube "
                    "(once your ad account is connected), or share in 1 click on WhatsApp. Your budget is paid directly to the platform, with no suggested amount."),
    }
