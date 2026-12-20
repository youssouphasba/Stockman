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
    "tiktok": "Ads Management", "whatsapp": None,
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
    return {
        "draft_id": f"adcamp_{secrets.token_hex(8)}",
        "status": "draft",
        "provider": provider,
        "objective": objective,
        "name": name,
        "product_id": product_id,
        "product_name": product_name,
        "product_price": product.get("selling_price"),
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


def api_creation_state(provider: str, connection: Optional[Mapping[str, Any]],
                       *, platform_enabled: bool, configured: bool) -> Dict[str, Any]:
    """État de la création par API : fermé tant que tout n'est pas accordé.

    Même quand les permissions seront accordées, la création démarrera en
    pause chez la plateforme ; dans cette phase, elle n'est jamais ouverte.
    """
    reasons_fr: List[str] = []
    reasons_en: List[str] = []
    if provider == "whatsapp":
        reasons_fr.append("WhatsApp se partage par lien, sans création de campagne par API.")
        reasons_en.append("WhatsApp is shared by link; there is no API campaign creation.")
        return {"can_create_api": False, "status": "export_only",
                "reasons_fr": reasons_fr, "reasons_en": reasons_en}
    if not platform_enabled:
        reasons_fr.append("Stockman n'a pas encore ouvert les connexions de cette plateforme.")
        reasons_en.append("Stockman has not opened connections for this platform yet.")
    if not configured:
        reasons_fr.append("L'application Stockman n'est pas encore validée chez cette plateforme.")
        reasons_en.append("The Stockman app is not approved by this platform yet.")
    raw = connection if isinstance(connection, Mapping) else {}
    if raw.get("status") != "connected":
        reasons_fr.append("Connectez d'abord votre compte publicitaire.")
        reasons_en.append("Connect your ad account first.")
    selected = raw.get("selected") if isinstance(raw.get("selected"), Mapping) else {}
    account_key = "google_ads_account" if CONNECTION_PROVIDER.get(provider) == "google" else "ad_account"
    if not selected.get(account_key):
        reasons_fr.append("Choisissez le compte publicitaire à utiliser.")
        reasons_en.append("Choose the ad account to use.")
    granted = [str(item) for item in (raw.get("granted_scopes") or [])]
    permission = WRITE_PERMISSION.get(provider)
    if permission and permission not in granted:
        reasons_fr.append(
            f"La permission d'écriture « {permission} » n'est pas accordée : "
            "la connexion actuelle sert à mesurer et au catalogue, pas à créer des campagnes.")
        reasons_en.append(
            f"The write permission “{permission}” is not granted: the current "
            "connection covers measurement and catalog, not campaign creation.")
    if CONNECTION_PROVIDER.get(provider) == "google":
        reasons_fr.append(
            "L'accès Google Ads API de production doit aussi être approuvé pour Stockman "
            "avant toute création ; Google Shopping n'est pas proposé au Sénégal.")
        reasons_en.append(
            "Production Google Ads API access must also be approved for Stockman "
            "before any creation; Google Shopping is not offered in Senegal.")
    reasons_fr.append(
        "En attendant, exportez le brouillon ou ouvrez la plateforme : vous y créez "
        "la campagne avec votre budget, payé directement à la plateforme.")
    reasons_en.append(
        "Meanwhile, export the draft or open the platform: you create the campaign "
        "there with your budget, paid directly to the platform.")
    return {"can_create_api": False, "status": "closed_permissions",
            "required_permission": permission,
            "reasons_fr": reasons_fr, "reasons_en": reasons_en}


def draft_view(draft: Mapping[str, Any], api_state: Mapping[str, Any]) -> Dict[str, Any]:
    """Vue commerçant d'un brouillon, avec ses actions réelles (export, ouverture)."""
    provider = LEGACY_PROVIDERS.get(str(draft.get("provider") or ""),
                                    str(draft.get("provider") or ""))
    open_url = PLATFORM_OPEN_URLS.get(provider)
    if provider == "whatsapp":
        text = (f"{draft.get('product_name')} : {draft.get('destination_url')}")
        open_url = f"https://wa.me/?text={quote(text)}"
    return {
        "provider": provider,
        **{key: draft.get(key) for key in (
            "draft_id", "status", "objective", "name", "product_id",
            "product_name", "product_price", "budget_amount", "budget_type",
            "budget_total", "currency", "duration_days", "start_date", "end_date",
            "target_countries", "target_city", "destination_url", "created_at")},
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


def options_view(shop_country: Any, api_states: Mapping[str, Any]) -> Dict[str, Any]:
    """Plateformes, objectifs et disponibilités proposés au commerçant."""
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
    return {"country_code": country or None, "verified_at": VERIFIED_AT,
            "providers": providers,
            "note_fr": ("Choisissez où vos clients vous voient. À la fin, Stockman prépare "
                        "un brouillon prêt : vous le créez sur la plateforme choisie, avec "
                        "votre budget payé directement là-bas. Rien n'est dépensé ici et "
                        "Stockman ne propose aucun montant."),
            "note_en": ("Choose where customers see you. At the end, Stockman prepares a "
                        "ready draft: you create it on the chosen platform, with your "
                        "budget paid directly there. Nothing is spent here and Stockman "
                        "suggests no amount.")}
