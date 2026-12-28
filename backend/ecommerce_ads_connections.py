"""Connexions publicitaires « un clic » du commerçant : Meta, Google, TikTok.

Le commerçant reste propriétaire de son compte publicitaire, de son pixel ou
dataset, de son catalogue et de son moyen de paiement. Stockman ne met aucun
pixel plateforme dans les boutiques. Les identifiants manuels restent le repli.

Sécurité : aucun secret plateforme dans le code ; les identifiants d'application
viennent de l'environnement serveur, les jetons commerçants sont chiffrés au
repos, l'état OAuth est aléatoire, expirant et à usage unique côté serveur,
PKCE est utilisé pour Google, et les vues ne sérialisent jamais un jeton.
Les interrupteurs admin sont fermés par défaut : rien ne démarre avant les
validations des plateformes et la pose des variables serveur par Stockman.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence
from urllib.parse import urlencode

PROVIDERS = ("meta", "google", "tiktok")
VERIFIED_AT = "2026-12-18"

PROVIDER_LABELS = {
    "meta": "Facebook et Instagram",
    "google": "Google (GA4, Google Ads et Merchant Center)",
    "tiktok": "TikTok",
}

# Portées Meta Marketing API : création et pilotage de vraies campagnes
# (Facebook, Instagram, Click-to-WhatsApp), mesure Pixel et synchronisation catalogue.
META_SCOPES = (
    "ads_management",
    "ads_read",
    "business_management",
    "catalog_management",
    "pages_show_list",
    "pages_read_engagement",
)
GOOGLE_SCOPES_SN = (
    "https://www.googleapis.com/auth/analytics.readonly",
    "https://www.googleapis.com/auth/adwords",
)
GOOGLE_SCOPES_FR = GOOGLE_SCOPES_SN + ("https://www.googleapis.com/auth/content",)
# Familles TikTok : Reporting 4, Measurement 5, Pixel Management 8,
# DPA Catalog Management 9. Pas Ads Management 2 en première phase.
TIKTOK_SCOPES = ("4", "5", "8", "9")

ENV_KEYS = {
    "meta": ("META_ADS_APP_ID", "META_ADS_APP_SECRET"),
    "google": ("GOOGLE_ADS_OAUTH_CLIENT_ID", "GOOGLE_ADS_OAUTH_CLIENT_SECRET"),
    "tiktok": ("TIKTOK_ADS_APP_ID", "TIKTOK_ADS_APP_SECRET"),
}

STATE_TTL_MINUTES = 10


class AdsConnectionError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class SecretBox:
    """Chiffrement versionné des jetons commerçants au repos.

    La clé dédiée est obligatoire : sans elle, la connexion refuse de démarrer
    plutôt que de stocker un jeton en clair ou de coupler la rotation à JWT.
    """

    VERSION = "v1"

    def __init__(self, secret: Optional[str] = None):
        secret = secret if secret is not None else os.environ.get("ADS_CONNECTIONS_ENCRYPTION_KEY", "")
        if not secret:
            raise AdsConnectionError(
                503, "ads_crypto_not_configured",
                "Le chiffrement des connexions publicitaires n'est pas configuré sur le serveur.")
        from cryptography.fernet import Fernet

        key = base64.urlsafe_b64encode(
            hashlib.sha256(b"stockman:ads-connections:" + secret.encode("utf-8")).digest())
        self._fernet = Fernet(key)

    def seal(self, value: str) -> str:
        return f"{self.VERSION}:" + self._fernet.encrypt(value.encode("utf-8")).decode("ascii")

    def open(self, token: str) -> str:
        text = str(token or "")
        if text.startswith(f"{self.VERSION}:"):
            text = text[len(self.VERSION) + 1:]
        return self._fernet.decrypt(text.encode("ascii")).decode("utf-8")


def provider_configured(provider: str, env: Optional[Mapping[str, str]] = None) -> bool:
    env = env if env is not None else os.environ
    keys = ENV_KEYS.get(provider) or ()
    return bool(keys) and all((env.get(key) or "").strip() for key in keys)


def normalize_oauth_policy(raw: Any) -> Dict[str, bool]:
    """Interrupteurs admin des connexions un clic : activés par défaut (sauf coupure explicite)."""
    raw = raw if isinstance(raw, dict) else {}
    providers = raw.get("providers") if isinstance(raw.get("providers"), dict) else raw
    return {provider: providers.get(provider) is not False for provider in PROVIDERS}


def oauth_availability(provider: str, shop_country: Any,
                       channel_availability: Mapping[str, Any]) -> Dict[str, Any]:
    """Disponibilité de l'ouverture un clic, plus stricte que le pixel manuel.

    TikTok Promote au Sénégal ne donne pas un compte Ads Manager ouvrable en
    direct : l'OAuth y reste fermé. Google Sénégal reste possible pour GA4 et
    Google Ads, sans Merchant Center. Meta Sénégal reste possible sans Shops.
    """
    result = dict(channel_availability)
    country = str(shop_country or "").strip().upper()[:2]
    if provider == "tiktok" and country == "SN":
        result["status"] = "unavailable"
        result["note_fr"] = ("TikTok n'ouvre pas directement de compte publicitaire complet "
                             "au Sénégal pour le moment : connexion un clic fermée, "
                             "identifiant manuel seulement si vous avez déjà un compte légitime.")
        result["note_en"] = ("TikTok does not directly open full ad accounts in Senegal "
                             "for now: one-click connection is closed; manual ID only if "
                             "you already have a legitimate account.")
    return result


def scopes_for(provider: str, shop_country: Any) -> List[str]:
    country = str(shop_country or "").strip().upper()[:2]
    if provider == "meta":
        return list(META_SCOPES)
    if provider == "google":
        # Merchant Center ne cible pas le Sénégal : le scope contenu n'est
        # demandé que là où le catalogue Google est réellement disponible.
        return list(GOOGLE_SCOPES_FR if country == "FR" else GOOGLE_SCOPES_SN)
    if provider == "tiktok":
        return list(TIKTOK_SCOPES)
    raise AdsConnectionError(422, "unknown_provider", "Plateforme publicitaire inconnue.")


def redirect_uri(provider: str, api_public_base_url: str) -> str:
    if provider not in PROVIDERS:
        raise AdsConnectionError(422, "unknown_provider", "Plateforme publicitaire inconnue.")
    return (f"{api_public_base_url.rstrip('/')}/api/public/ecommerce/marketing/"
            f"connections/{provider}/callback")


def new_state() -> str:
    return secrets.token_urlsafe(32)


def state_hash(state: str) -> str:
    return hashlib.sha256(str(state or "").encode("utf-8")).hexdigest()


def pkce_pair() -> Dict[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")
    return {"verifier": verifier, "challenge": challenge}


def authorization_url(provider: str, *, state: str, api_public_base_url: str,
                      shop_country: Any, code_challenge: Optional[str] = None,
                      env: Optional[Mapping[str, str]] = None) -> str:
    env = env if env is not None else os.environ
    if provider not in PROVIDERS:
        raise AdsConnectionError(422, "unknown_provider", "Plateforme publicitaire inconnue.")
    if not provider_configured(provider, env):
        raise AdsConnectionError(
            503, "ads_provider_not_configured",
            f"La connexion {PROVIDER_LABELS[provider]} n'est pas encore configurée par Stockman.")
    callback = redirect_uri(provider, api_public_base_url)
    scopes = scopes_for(provider, shop_country)
    if provider == "meta":
        version = (env.get("META_GRAPH_VERSION") or "v22.0").strip().lstrip("/")
        params = {
            "client_id": env["META_ADS_APP_ID"].strip(),
            "redirect_uri": callback,
            "state": state,
            "response_type": "code",
            "scope": ",".join(scopes),
        }
        config_id = (env.get("META_ADS_LOGIN_CONFIG_ID") or "").strip()
        if config_id:
            # Facebook Login for Business : la configuration figée porte les
            # permissions et les assets que le commerçant choisit de partager.
            params["config_id"] = config_id
        return f"https://www.facebook.com/{version}/dialog/oauth?{urlencode(params)}"
    if provider == "google":
        params = {
            "client_id": env["GOOGLE_ADS_OAUTH_CLIENT_ID"].strip(),
            "redirect_uri": callback,
            "response_type": "code",
            "scope": " ".join(scopes),
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "true",
            "state": state,
        }
        if code_challenge:
            params["code_challenge"] = code_challenge
            params["code_challenge_method"] = "S256"
        return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    params = {
        "app_id": env["TIKTOK_ADS_APP_ID"].strip(),
        "state": state,
        "redirect_uri": callback,
        "scope": ",".join(scopes),
    }
    return f"https://business-api.tiktok.com/portal/auth?{urlencode(params)}"


def _expires_at(payload: Mapping[str, Any], now: datetime) -> Optional[str]:
    seconds = payload.get("expires_in")
    if isinstance(seconds, (int, float)) and seconds > 0:
        return (now + timedelta(seconds=float(seconds))).isoformat()
    return None


def token_record(provider: str, payload: Mapping[str, Any], box: SecretBox,
                 now: Optional[datetime] = None) -> Dict[str, Any]:
    """Enregistrement chiffré d'un échange de code ; aucun jeton en clair."""
    now = now or datetime.now(timezone.utc)
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    access = str(data.get("access_token") or "").strip()
    if not access:
        raise AdsConnectionError(502, "ads_token_missing",
                                 "La plateforme n'a pas renvoyé de jeton d'accès.")
    refresh = str(data.get("refresh_token") or "").strip()
    granted = data.get("scope") or data.get("granted_scopes") or data.get("scopes")
    if isinstance(granted, str):
        granted_scopes = [item for item in granted.replace(",", " ").split() if item]
    elif isinstance(granted, (list, tuple)):
        granted_scopes = [str(item) for item in granted if str(item).strip()]
    else:
        granted_scopes = []
    record: Dict[str, Any] = {
        "provider": provider,
        "status": "connected",
        "sealed_access_token": box.seal(access),
        "sealed_refresh_token": box.seal(refresh) if refresh else None,
        "token_type": str(data.get("token_type") or "Bearer")[:40],
        "expires_at": _expires_at(data, now),
        "granted_scopes": granted_scopes[:30],
        "connected_at": now.isoformat(),
        "last_error_code": None,
    }
    advertiser_ids = data.get("advertiser_ids")
    if isinstance(advertiser_ids, (list, tuple)):
        record["advertiser_ids"] = [str(item)[:80] for item in advertiser_ids if str(item).strip()][:50]
    return record


def public_connection(provider: str, raw: Any, *, platform_enabled: bool,
                      configured: bool, availability: Mapping[str, Any]) -> Dict[str, Any]:
    """Vue commerçant : statut et assets choisis, jamais un jeton ni un secret."""
    raw = raw if isinstance(raw, dict) else {}
    status = raw.get("status") if raw.get("status") in {
        "connected", "needs_selection", "needs_reconnect", "error"} else "not_connected"
    candidates = []
    for item in raw.get("candidates") or []:
        if not isinstance(item, dict) or not item.get("id") or not item.get("type"):
            continue
        candidates.append({
            "type": str(item["type"])[:40],
            "id": str(item["id"])[:120],
            "name": str(item.get("name") or item["id"])[:160],
            "parent_id": str(item["parent_id"])[:120] if item.get("parent_id") else None,
            "measurement_id": str(item["measurement_id"])[:80] if item.get("measurement_id") else None,
        })
    selected = {}
    for key, value in (raw.get("selected") or {}).items():
        if value:
            selected[str(key)[:40]] = str(value)[:120]
    return {
        "provider": provider,
        "label_fr": PROVIDER_LABELS[provider],
        "status": status,
        "platform_enabled": bool(platform_enabled),
        "configured": bool(configured),
        "availability": dict(availability),
        "candidates": candidates[:200],
        "selected": selected,
        "granted_scopes": [str(item)[:160] for item in (raw.get("granted_scopes") or [])][:30],
        "connected_at": raw.get("connected_at"),
        "expires_at": raw.get("expires_at"),
        "last_error_code": raw.get("last_error_code"),
        "can_connect": bool(platform_enabled and configured
                            and availability.get("status") != "unavailable"),
        "blocked_reason_fr": (
            None if platform_enabled and configured and availability.get("status") != "unavailable"
            else "Connexion un clic temporairement désactivée par l’administrateur Stockman."
            if not platform_enabled
            else "Clés d’application OAuth non configurées sur le serveur pour cette plateforme. Utilisez le code Pixel & le flux catalogue ci-dessous en attendant."
            if not configured
            else "Plateforme indisponible en ouverture directe dans le pays de la boutique."),
    }


def validate_selection(raw: Any, selection: Mapping[str, Any]) -> Dict[str, str]:
    """Sélection explicite du commerçant, seulement parmi les assets découverts."""
    raw = raw if isinstance(raw, dict) else {}
    candidates = {(str(item.get("type")), str(item.get("id")))
                  for item in (raw.get("candidates") or []) if isinstance(item, dict)}
    selected: Dict[str, str] = {}
    for asset_type, asset_id in (selection or {}).items():
        if not asset_id:
            continue
        key = (str(asset_type), str(asset_id))
        if key not in candidates:
            raise AdsConnectionError(
                422, "ads_asset_not_discovered",
                "Choisissez un compte, un pixel ou un catalogue parmi ceux découverts dans votre compte.")
        selected[key[0]] = key[1]
    return selected


def pixel_id_from_selection(provider: str, raw: Any, selected: Mapping[str, str]) -> Optional[str]:
    """Identifiant à brancher sur la vitrine, depuis l'asset choisi seulement."""
    raw = raw if isinstance(raw, dict) else {}
    for item in raw.get("candidates") or []:
        if not isinstance(item, dict):
            continue
        if provider in {"meta", "tiktok"} and item.get("type") == "pixel" \
                and str(item.get("id")) == str(selected.get("pixel") or ""):
            return str(item["id"])
        if provider == "google" and item.get("type") == "ga4_property" \
                and str(item.get("id")) == str(selected.get("ga4_property") or "") \
                and item.get("measurement_id"):
            return str(item["measurement_id"])
    return None


def admin_aggregates(accounts: Sequence[Mapping[str, Any]]) -> Dict[str, Any]:
    """Comptes connectés par plateforme et pays, sans asset ni jeton."""
    result: Dict[str, Any] = {}
    for provider in PROVIDERS:
        connected = needs_reconnect = needs_selection = 0
        by_country: Dict[str, int] = {}
        for account in accounts:
            connections = account.get("ecommerce_ads_connections") or {}
            entry = connections.get(provider) if isinstance(connections, dict) else None
            if not isinstance(entry, dict):
                continue
            status = entry.get("status")
            if status == "connected":
                connected += 1
                country = str(account.get("country_code") or "inconnu").upper()[:2]
                by_country[country] = by_country.get(country, 0) + 1
            elif status == "needs_reconnect":
                needs_reconnect += 1
            elif status == "needs_selection":
                needs_selection += 1
        result[provider] = {
            "connected": connected,
            "needs_selection": needs_selection,
            "needs_reconnect": needs_reconnect,
            "by_country": dict(sorted(by_country.items())),
        }
    return result


def state_expired(expires_at: Any, now: Optional[datetime] = None) -> bool:
    now = now or datetime.now(timezone.utc)
    if isinstance(expires_at, datetime):
        parsed = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
    elif isinstance(expires_at, str):
        try:
            parsed = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
        except ValueError:
            return True
        if not parsed.tzinfo:
            parsed = parsed.replace(tzinfo=timezone.utc)
    else:
        return True
    return parsed <= now


def safe_error_code(exc: Exception) -> str:
    if isinstance(exc, AdsConnectionError):
        return exc.code
    return "ads_provider_error"
