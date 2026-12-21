"""Connecteur IA de Stockman : serveur MCP distant et API équivalente.

Le commerçant autorise un client IA (Claude ou autre) par OAuth 2.1 avec PKCE.
L'autorisation est liée à une seule boutique et à des droits séparés en lecture
et en écriture. Les outils sont fermés : aucune mutation générique, aucun accès
aux mots de passe, aux clés Stripe, Boxtal, WhatsApp ou publicitaires, ni aux
données d'un autre commerçant. Chaque appel est journalisé sans secret.

L'interrupteur plateforme est fermé par défaut. Tant qu'il est fermé, aucun
client ne peut s'enregistrer, obtenir un jeton ou appeler un outil.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Mapping, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlparse

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

router = APIRouter(tags=["Connecteur IA"])

SETTINGS_KEY = "ai_connector"
ACCESS_TOKEN_SECONDS = 3600
REFRESH_TOKEN_DAYS = 30
CODE_SECONDS = 300
MAX_LIMIT = 100
RATE_LIMIT_PER_MINUTE = 120
WRITE_RATE_LIMIT_PER_MINUTE = 30
REGISTRATION_LIMIT_PER_HOUR = 20
MCP_PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26")

SCOPES: Dict[str, Dict[str, str]] = {
    "products:read": {"fr": "Lire les produits", "en": "Read products"},
    "products:write": {"fr": "Créer et modifier les produits", "en": "Create and update products"},
    "inventory:read": {"fr": "Lire le stock", "en": "Read inventory"},
    "inventory:write": {"fr": "Ajuster le stock", "en": "Adjust inventory"},
    "orders:read": {"fr": "Lire les commandes en ligne", "en": "Read online orders"},
    "orders:write": {"fr": "Changer le statut des commandes", "en": "Change order status"},
    "customers:read": {"fr": "Lire les clients", "en": "Read customers"},
    "customers:write": {"fr": "Créer et modifier les clients", "en": "Create and update customers"},
    "sales:read": {"fr": "Lire le résumé des ventes", "en": "Read sales summary"},
    "storefront:read": {"fr": "Lire les réglages publics de la boutique", "en": "Read public shop settings"},
    "storefront:write": {"fr": "Modifier les textes publics de la boutique", "en": "Update public shop texts"},
    "denkma:read": {"fr": "Lire le suivi de livraison Denkma", "en": "Read Denkma delivery tracking"},
    "denkma:write": {"fr": "Actualiser le suivi de livraison Denkma", "en": "Refresh Denkma delivery tracking"},
}

# Outil -> (droit exigé, écriture ?). La liste est fermée et versionnée ici.
TOOL_SCOPES: Dict[str, Tuple[str, bool]] = {
    "search_products": ("products:read", False),
    "get_product": ("products:read", False),
    "create_product": ("products:write", True),
    "update_product": ("products:write", True),
    "get_inventory": ("inventory:read", False),
    "adjust_inventory": ("inventory:write", True),
    "list_orders": ("orders:read", False),
    "get_order": ("orders:read", False),
    "update_order_status": ("orders:write", True),
    "search_customers": ("customers:read", False),
    "get_customer": ("customers:read", False),
    "create_customer": ("customers:write", True),
    "update_customer": ("customers:write", True),
    "sales_summary": ("sales:read", False),
    "get_storefront": ("storefront:read", False),
    "update_storefront": ("storefront:write", True),
    "get_denkma_delivery": ("denkma:read", False),
    "refresh_denkma_delivery": ("denkma:write", True),
}

_deps: Dict[str, Any] = {}


def configure(db: Any, **callbacks: Any) -> None:
    """Branche le module sur la base et les fonctions métier de server.py."""
    _deps.clear()
    _deps["db"] = db
    _deps.update(callbacks)


def _db() -> Any:
    return _deps["db"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return datetime.min.replace(tzinfo=timezone.utc)


def _iso(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat() if value.tzinfo else value.replace(tzinfo=timezone.utc).isoformat()
    return str(value) if value else None


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _new_secret(prefix: str) -> str:
    return f"{prefix}_{secrets.token_urlsafe(48)}"


def _clean_text(value: Any, limit: int = 500) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] or None


def _number(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _limit(value: Any, default: int = 25) -> int:
    try:
        return max(1, min(MAX_LIMIT, int(value)))
    except (TypeError, ValueError):
        return default


def _offset(value: Any) -> int:
    try:
        return max(0, min(10000, int(value)))
    except (TypeError, ValueError):
        return 0


def _origin(request: Request) -> str:
    configured = (os.environ.get("STOCKMAN_PUBLIC_ORIGIN") or "").strip().rstrip("/")
    if configured:
        return configured
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or "app.stockman.pro"
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    if host.startswith(("localhost", "127.0.0.1")):
        proto = request.url.scheme or "http"
    return f"{proto}://{host}"


def _issuer(request: Request) -> str:
    configured = (os.environ.get("STOCKMAN_AI_CONNECTOR_ISSUER") or "").strip().rstrip("/")
    return configured or f"{_origin(request)}/api/oauth"


def _resource(request: Request) -> str:
    configured = (os.environ.get("STOCKMAN_AI_CONNECTOR_RESOURCE") or "").strip().rstrip("/")
    return configured or f"{_origin(request)}/api/mcp"


def _web_origin(request: Request) -> str:
    configured = (os.environ.get("STOCKMAN_WEB_ORIGIN") or "").strip().rstrip("/")
    if configured:
        return configured
    origin = _origin(request)
    return origin if "stockman.pro" in origin or "localhost" in origin or "127.0.0.1" in origin else "https://app.stockman.pro"


async def platform_enabled() -> bool:
    doc = await _db().platform_settings.find_one({"key": SETTINGS_KEY}, {"_id": 0})
    return bool(doc and doc.get("enabled") is True)


async def _require_platform() -> None:
    if not await platform_enabled():
        raise HTTPException(status_code=503, detail="Les connexions IA ne sont pas encore ouvertes par Stockman.")


def _scope_list(raw: Any) -> List[str]:
    if isinstance(raw, (list, tuple)):
        values = [str(item).strip() for item in raw]
    else:
        values = str(raw or "").replace(",", " ").split()
    return [scope for scope in dict.fromkeys(values) if scope]


def _validate_scopes(scopes: List[str]) -> None:
    unknown = [scope for scope in scopes if scope not in SCOPES]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Droits inconnus : {', '.join(unknown)}")


def _valid_redirect_uri(uri: str) -> bool:
    if not uri or len(uri) > 1000 or "#" in uri:
        return False
    parsed = urlparse(uri)
    if parsed.username or parsed.password or not parsed.hostname:
        return False
    if parsed.scheme == "https":
        return True
    return parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"}


def _valid_client_uri(uri: Optional[str]) -> bool:
    if not uri:
        return True
    parsed = urlparse(uri)
    return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username and not parsed.password


def _oauth_error(error: str, description: str, status: int = 400) -> JSONResponse:
    return JSONResponse({"error": error, "error_description": description}, status_code=status)


def _redirect_error(redirect_uri: str, error: str, description: str, state: Optional[str]) -> RedirectResponse:
    params = {"error": error, "error_description": description}
    if state:
        params["state"] = state
    separator = "&" if "?" in redirect_uri else "?"
    return RedirectResponse(f"{redirect_uri}{separator}{urlencode(params)}", status_code=302)


async def _current_user(request: Request) -> Any:
    return await _deps["require_auth"](request)


async def _merchant_user(request: Request) -> Any:
    user = await _current_user(request)
    if getattr(user, "is_demo", False) or not _deps["is_org_admin"](user):
        raise HTTPException(status_code=403, detail="Seul le propriétaire ou un administrateur de la boutique peut gérer les connexions IA.")
    return user


def _owner_id(user: Any) -> str:
    return _deps["get_owner_id"](user)


async def _stores_for(user: Any) -> List[Dict[str, Any]]:
    owner_id = _owner_id(user)
    docs = await _db().stores.find({"user_id": owner_id}, {"_id": 0}).to_list(200)
    allowed = set(getattr(user, "store_ids", None) or [])
    stores = []
    for doc in docs:
        store_id = doc.get("store_id")
        if allowed and store_id not in allowed and getattr(user, "role", "") != "superadmin":
            continue
        stores.append({
            "store_id": store_id,
            "name": doc.get("name") or doc.get("store_name") or "Boutique",
            "city": doc.get("city"),
            "country": doc.get("country"),
            "currency": doc.get("currency"),
        })
    if not stores:
        stores.append({"store_id": None, "name": getattr(user, "business_name", None) or "Ma boutique", "city": None, "country": None, "currency": getattr(user, "currency", None)})
    return stores


async def _account_for(owner_id: str) -> Dict[str, Any]:
    return await _db().business_accounts.find_one({"owner_user_id": owner_id}, {"_id": 0}) or {}


def _denkma_linked(account: Mapping[str, Any]) -> bool:
    checker = _deps.get("denkma_is_connected")
    try:
        return bool(checker(account)) if checker else bool((account.get("ecommerce_denkma") or {}).get("connected"))
    except Exception:
        return False


def _scope_catalogue(denkma_linked: bool) -> List[Dict[str, Any]]:
    return [
        {"scope": scope, "label_fr": labels["fr"], "label_en": labels["en"],
         "write": scope.endswith(":write"), "available": denkma_linked or not scope.startswith("denkma:")}
        for scope, labels in SCOPES.items()
    ]


async def _connection_view(doc: Mapping[str, Any]) -> Dict[str, Any]:
    client = await _db().ai_oauth_clients.find_one({"client_id": doc.get("client_id")}, {"_id": 0}) or {}
    return {
        "connection_id": doc.get("connection_id"),
        "client_id": doc.get("client_id"),
        "client_name": client.get("client_name") or "Client IA",
        "client_uri": client.get("client_uri"),
        "store_id": doc.get("store_id"),
        "store_name": doc.get("store_name"),
        "scopes": doc.get("scopes") or [],
        "status": doc.get("status") or "active",
        "created_at": _iso(doc.get("created_at")),
        "last_used_at": _iso(doc.get("last_used_at")),
        "revoked_at": _iso(doc.get("revoked_at")),
    }


async def aggregates() -> Dict[str, Any]:
    """Agrégats admin : aucun nom de commerçant, aucune donnée de boutique."""
    db = _db()
    since = _now() - timedelta(days=30)
    connections = await db.ai_connections.find({}, {"_id": 0, "status": 1, "scopes": 1, "created_at": 1}).to_list(10000)
    calls = await db.ai_connector_calls.find({"created_at": {"$gte": since}}, {"_id": 0, "status": 1, "tool": 1, "write": 1}).to_list(50000)
    by_tool: Dict[str, int] = {}
    for call in calls:
        by_tool[str(call.get("tool") or "inconnu")] = by_tool.get(str(call.get("tool") or "inconnu"), 0) + 1
    return {
        "enabled": await platform_enabled(),
        "connections_active": sum(1 for item in connections if item.get("status") == "active"),
        "connections_revoked": sum(1 for item in connections if item.get("status") == "revoked"),
        "connections_30d": sum(1 for item in connections if isinstance(item.get("created_at"), datetime) and _aware(item["created_at"]) >= since),
        "calls_30d": len(calls),
        "writes_30d": sum(1 for call in calls if call.get("write")),
        "errors_30d": sum(1 for call in calls if call.get("status") == "error"),
        "denied_30d": sum(1 for call in calls if call.get("status") == "denied"),
        "top_tools_30d": [{"tool": tool, "calls": count} for tool, count in sorted(by_tool.items(), key=lambda item: -item[1])[:10]],
    }


async def ensure_indexes() -> None:
    db = _db()
    await db.ai_oauth_clients.create_index("client_id", unique=True)
    await db.ai_oauth_codes.create_index("code_hash", unique=True)
    await db.ai_oauth_codes.create_index("expires_at", expireAfterSeconds=0)
    await db.ai_oauth_tokens.create_index("token_hash", unique=True)
    await db.ai_oauth_tokens.create_index("connection_id")
    await db.ai_oauth_tokens.create_index("expires_at", expireAfterSeconds=0)
    await db.ai_connections.create_index("connection_id", unique=True)
    await db.ai_connections.create_index([("owner_id", 1), ("status", 1), ("created_at", -1)])
    await db.ai_connector_calls.create_index([("connection_id", 1), ("created_at", -1)])
    await db.ai_connector_calls.create_index([("owner_id", 1), ("created_at", -1)])
    await db.ai_connector_idempotency.create_index("key_hash", unique=True)
    await db.ai_connector_idempotency.create_index("expires_at", expireAfterSeconds=0)
    await db.ai_oauth_registrations.create_index("expires_at", expireAfterSeconds=0)


# ---------------------------------------------------------------------------
# Découverte OAuth et enregistrement dynamique des clients IA
# ---------------------------------------------------------------------------

@router.get("/.well-known/oauth-protected-resource/api/mcp")
@router.get("/.well-known/oauth-protected-resource")
async def protected_resource_metadata(request: Request):
    return {
        "resource": _resource(request),
        "authorization_servers": [_issuer(request)],
        "scopes_supported": list(SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "Stockman",
    }


@router.get("/.well-known/oauth-authorization-server")
@router.get("/.well-known/oauth-authorization-server/api/oauth")
async def authorization_server_metadata(request: Request):
    issuer = _issuer(request)
    return {
        "issuer": issuer,
        "authorization_endpoint": f"{issuer}/authorize",
        "token_endpoint": f"{issuer}/token",
        "registration_endpoint": f"{issuer}/register",
        "revocation_endpoint": f"{issuer}/revoke",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": list(SCOPES),
    }


class ClientRegistration(BaseModel):
    client_name: Optional[str] = Field(default=None, max_length=120)
    client_uri: Optional[str] = Field(default=None, max_length=500)
    logo_uri: Optional[str] = Field(default=None, max_length=500)
    redirect_uris: List[str] = Field(default_factory=list, max_length=10)
    grant_types: List[str] = Field(default_factory=lambda: ["authorization_code", "refresh_token"])
    response_types: List[str] = Field(default_factory=lambda: ["code"])
    token_endpoint_auth_method: str = "none"
    scope: Optional[str] = None


@router.post("/api/oauth/register", status_code=201)
async def register_client(data: ClientRegistration, request: Request):
    await _require_platform()
    if data.token_endpoint_auth_method != "none":
        return _oauth_error("invalid_client_metadata", "Seuls les clients publics avec PKCE sont acceptés.")
    if set(data.grant_types) - {"authorization_code", "refresh_token"} or set(data.response_types) - {"code"}:
        return _oauth_error("invalid_client_metadata", "Types d'autorisation non pris en charge.")
    if not data.redirect_uris or any(not _valid_redirect_uri(uri) for uri in data.redirect_uris):
        return _oauth_error("invalid_redirect_uri", "Adresse de retour invalide : HTTPS exigé, sauf boucle locale.")
    if not _valid_client_uri(data.client_uri) or not _valid_client_uri(data.logo_uri):
        return _oauth_error("invalid_client_metadata", "Adresse du client invalide.")
    scopes = _scope_list(data.scope) or list(SCOPES)
    try:
        _validate_scopes(scopes)
    except HTTPException as exc:
        return _oauth_error("invalid_scope", str(exc.detail))
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    ip = (
        request.headers.get("cf-connecting-ip", "").strip()
        or request.headers.get("x-real-ip", "").strip()
        or (forwarded[-1] if forwarded else "")
        or (request.client.host if request.client else "inconnue")
    )
    ip_hash = _hash(ip)
    since = _now() - timedelta(hours=1)
    recent = await _db().ai_oauth_registrations.count_documents({"ip_hash": ip_hash, "created_at": {"$gte": since}})
    if recent >= REGISTRATION_LIMIT_PER_HOUR:
        return _oauth_error("temporarily_unavailable", "Trop d'enregistrements. Réessayez plus tard.", 429)
    client_id = f"stockman_ai_{secrets.token_urlsafe(24)}"
    doc = {
        "client_id": client_id,
        "client_name": _clean_text(data.client_name, 120) or "Client IA",
        "client_uri": data.client_uri,
        "logo_uri": data.logo_uri,
        "redirect_uris": list(dict.fromkeys(data.redirect_uris)),
        "grant_types": data.grant_types,
        "response_types": data.response_types,
        "token_endpoint_auth_method": "none",
        "scopes": scopes,
        "created_at": _now(),
    }
    await _db().ai_oauth_clients.insert_one(doc)
    await _db().ai_oauth_registrations.insert_one({
        "ip_hash": ip_hash, "client_id": client_id, "created_at": _now(),
        "expires_at": _now() + timedelta(days=2),
    })
    return {
        "client_id": client_id,
        "client_name": doc["client_name"],
        "client_uri": doc["client_uri"],
        "logo_uri": doc["logo_uri"],
        "redirect_uris": doc["redirect_uris"],
        "grant_types": doc["grant_types"],
        "response_types": doc["response_types"],
        "token_endpoint_auth_method": "none",
        "scope": " ".join(scopes),
    }


async def _validate_authorize_params(request: Request, params: Mapping[str, str]) -> Tuple[Optional[Dict[str, Any]], Optional[Response]]:
    client_id = params.get("client_id") or ""
    redirect_uri = params.get("redirect_uri") or ""
    state = params.get("state")
    client = await _db().ai_oauth_clients.find_one({"client_id": client_id}, {"_id": 0})
    if not client:
        return None, _oauth_error("invalid_client", "Client IA inconnu.")
    if redirect_uri not in (client.get("redirect_uris") or []):
        return None, _oauth_error("invalid_redirect_uri", "Adresse de retour non enregistrée.")
    def fail(error: str, description: str) -> Tuple[None, Response]:
        return None, _redirect_error(redirect_uri, error, description, state)
    if not await platform_enabled():
        return fail("temporarily_unavailable", "Les connexions IA ne sont pas encore ouvertes par Stockman.")
    if params.get("response_type") != "code":
        return fail("unsupported_response_type", "Seul le code d'autorisation est accepté.")
    challenge = params.get("code_challenge") or ""
    if params.get("code_challenge_method") != "S256" or not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", challenge):
        return fail("invalid_request", "PKCE S256 est exigé.")
    scopes = _scope_list(params.get("scope"))
    if not scopes:
        return fail("invalid_scope", "Choisissez au moins un droit.")
    if any(scope not in SCOPES for scope in scopes):
        return fail("invalid_scope", "Un droit demandé est inconnu.")
    if not set(scopes).issubset(set(client.get("scopes") or list(SCOPES))):
        return fail("invalid_scope", "Un droit demandé n'a pas été enregistré pour ce client.")
    resource = params.get("resource") or _resource(request)
    if resource.rstrip("/") != _resource(request):
        return fail("invalid_target", "La ressource demandée n'est pas le connecteur Stockman.")
    return {
        "client": client, "client_id": client_id, "redirect_uri": redirect_uri,
        "state": state, "scopes": scopes, "code_challenge": challenge, "resource": resource,
    }, None


@router.get("/api/oauth/authorize")
async def authorize(request: Request):
    params = dict(request.query_params)
    _validated, error = await _validate_authorize_params(request, params)
    if error:
        return error
    query = urlencode(params)
    return RedirectResponse(f"{_web_origin(request)}/oauth/authorize?{query}", status_code=302)


class ConsentRequest(BaseModel):
    client_id: str
    redirect_uri: str
    response_type: str = "code"
    code_challenge: str
    code_challenge_method: str = "S256"
    scope: str
    state: Optional[str] = None
    resource: Optional[str] = None
    store_id: Optional[str] = None
    approved_scopes: List[str] = Field(default_factory=list)
    approved: bool = False


@router.post("/api/ai-connector/oauth/consent")
async def consent(data: ConsentRequest, request: Request):
    user = await _merchant_user(request)
    params = {
        "client_id": data.client_id, "redirect_uri": data.redirect_uri,
        "response_type": data.response_type, "code_challenge": data.code_challenge,
        "code_challenge_method": data.code_challenge_method, "scope": data.scope,
        "state": data.state or "", "resource": data.resource or _resource(request),
    }
    validated, error = await _validate_authorize_params(request, params)
    if error:
        # Le consentement est appelé par la page Stockman : on renvoie l'erreur en JSON.
        if isinstance(error, RedirectResponse):
            location = error.headers.get("location", "")
            query = dict(parse_qsl(urlparse(location).query))
            raise HTTPException(status_code=400, detail=query.get("error_description") or "Demande d'autorisation invalide.")
        return error
    assert validated is not None
    if not data.approved:
        return {"redirect_url": _redirect_error(data.redirect_uri, "access_denied", "Le commerçant a refusé l'accès.", data.state).headers["location"]}
    approved = _scope_list(data.approved_scopes)
    if not approved or not set(approved).issubset(set(validated["scopes"])):
        raise HTTPException(status_code=400, detail="Choisissez au moins un droit parmi ceux demandés.")
    stores = await _stores_for(user)
    chosen = next((store for store in stores if (store.get("store_id") or None) == (data.store_id or None)), None)
    if not chosen:
        raise HTTPException(status_code=400, detail="Boutique invalide pour ce compte.")
    owner_id = _owner_id(user)
    account = await _account_for(owner_id)
    if any(scope.startswith("denkma:") for scope in approved) and not _denkma_linked(account):
        raise HTTPException(status_code=400, detail="Denkma n'est pas connecté à cette boutique : ces droits ne peuvent pas être accordés.")
    code = _new_secret("stockman_code")
    await _db().ai_oauth_codes.insert_one({
        "code_hash": _hash(code),
        "client_id": data.client_id,
        "redirect_uri": data.redirect_uri,
        "code_challenge": data.code_challenge,
        "scopes": approved,
        "resource": validated["resource"],
        "user_id": user.user_id,
        "owner_id": owner_id,
        "account_id": getattr(user, "account_id", None) or account.get("account_id"),
        "store_id": chosen.get("store_id"),
        "store_name": chosen.get("name"),
        "created_at": _now(),
        "expires_at": _now() + timedelta(seconds=CODE_SECONDS),
        "used_at": None,
    })
    params_out = {"code": code}
    if data.state:
        params_out["state"] = data.state
    separator = "&" if "?" in data.redirect_uri else "?"
    return {"redirect_url": f"{data.redirect_uri}{separator}{urlencode(params_out)}"}


async def _issue_tokens(connection: Mapping[str, Any], family_id: str) -> Dict[str, Any]:
    access = _new_secret("stockman_at")
    refresh = _new_secret("stockman_rt")
    now = _now()
    base = {
        "connection_id": connection["connection_id"],
        "family_id": family_id,
        "client_id": connection["client_id"],
        "user_id": connection["user_id"],
        "owner_id": connection["owner_id"],
        "account_id": connection.get("account_id"),
        "store_id": connection.get("store_id"),
        "store_name": connection.get("store_name"),
        "scopes": connection.get("scopes") or [],
        "resource": connection.get("resource"),
        "created_at": now,
        "revoked_at": None,
    }
    await _db().ai_oauth_tokens.insert_many([
        {**base, "token_hash": _hash(access), "kind": "access", "expires_at": now + timedelta(seconds=ACCESS_TOKEN_SECONDS)},
        {**base, "token_hash": _hash(refresh), "kind": "refresh", "expires_at": now + timedelta(days=REFRESH_TOKEN_DAYS), "used_at": None},
    ])
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_SECONDS,
        "refresh_token": refresh,
        "scope": " ".join(connection.get("scopes") or []),
    }


async def _revoke_connection(connection_id: str, reason: str) -> None:
    now = _now()
    await _db().ai_connections.update_one(
        {"connection_id": connection_id},
        {"$set": {"status": "revoked", "revoked_at": now, "revocation_reason": reason}},
    )
    await _db().ai_oauth_tokens.update_many(
        {"connection_id": connection_id, "revoked_at": None},
        {"$set": {"revoked_at": now}},
    )


@router.post("/api/oauth/token")
async def token(request: Request):
    if not await platform_enabled():
        return _oauth_error("temporarily_unavailable", "Les connexions IA ne sont pas encore ouvertes par Stockman.", 503)
    form = await request.form()
    grant = str(form.get("grant_type") or "")
    client_id = str(form.get("client_id") or "")
    if grant == "authorization_code":
        code = str(form.get("code") or "")
        verifier = str(form.get("code_verifier") or "")
        redirect_uri = str(form.get("redirect_uri") or "")
        resource = str(form.get("resource") or _resource(request))
        doc = await _db().ai_oauth_codes.find_one({"code_hash": _hash(code)}, {"_id": 0}) if code else None
        if not doc or doc.get("used_at") or _aware(doc.get("expires_at")) <= _now():
            return _oauth_error("invalid_grant", "Code invalide, expiré ou déjà utilisé.")
        digest = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        if (
            doc.get("client_id") != client_id
            or doc.get("redirect_uri") != redirect_uri
            or doc.get("resource", "").rstrip("/") != resource.rstrip("/")
            or not hmac.compare_digest(digest, str(doc.get("code_challenge") or ""))
        ):
            return _oauth_error("invalid_grant", "Vérification PKCE ou paramètres invalides.")
        marked = await _db().ai_oauth_codes.update_one(
            {"code_hash": doc["code_hash"], "used_at": None},
            {"$set": {"used_at": _now()}},
        )
        if not getattr(marked, "modified_count", 0):
            return _oauth_error("invalid_grant", "Code déjà utilisé.")
        connection_id = f"ai_conn_{uuid.uuid4().hex}"
        connection = {
            "connection_id": connection_id,
            "client_id": client_id,
            "user_id": doc["user_id"],
            "owner_id": doc["owner_id"],
            "account_id": doc.get("account_id"),
            "store_id": doc.get("store_id"),
            "store_name": doc.get("store_name"),
            "scopes": doc.get("scopes") or [],
            "resource": doc.get("resource"),
            "status": "active",
            "created_at": _now(),
            "last_used_at": None,
            "revoked_at": None,
        }
        await _db().ai_connections.insert_one(connection)
        return await _issue_tokens(connection, uuid.uuid4().hex)
    if grant == "refresh_token":
        refresh = str(form.get("refresh_token") or "")
        doc = await _db().ai_oauth_tokens.find_one({"token_hash": _hash(refresh), "kind": "refresh"}, {"_id": 0}) if refresh else None
        if not doc or doc.get("revoked_at") or _aware(doc.get("expires_at")) <= _now() or doc.get("client_id") != client_id:
            return _oauth_error("invalid_grant", "Jeton de renouvellement invalide ou expiré.")
        if doc.get("used_at"):
            # Réutilisation d'un jeton déjà tourné : toute la connexion est coupée.
            await _revoke_connection(doc["connection_id"], "refresh_token_reuse")
            return _oauth_error("invalid_grant", "Jeton de renouvellement déjà utilisé : connexion révoquée.")
        connection = await _db().ai_connections.find_one({"connection_id": doc["connection_id"]}, {"_id": 0})
        if not connection or connection.get("status") != "active":
            return _oauth_error("invalid_grant", "Connexion révoquée.")
        requested = _scope_list(form.get("scope"))
        if requested and not set(requested).issubset(set(connection.get("scopes") or [])):
            return _oauth_error("invalid_scope", "Droits demandés supérieurs aux droits accordés.")
        marked = await _db().ai_oauth_tokens.update_one(
            {"token_hash": doc["token_hash"], "used_at": None},
            {"$set": {"used_at": _now()}},
        )
        if not getattr(marked, "modified_count", 0):
            await _revoke_connection(doc["connection_id"], "refresh_token_reuse")
            return _oauth_error("invalid_grant", "Jeton de renouvellement déjà utilisé : connexion révoquée.")
        narrowed = {**connection, "scopes": requested or connection.get("scopes") or []}
        return await _issue_tokens(narrowed, doc.get("family_id") or uuid.uuid4().hex)
    return _oauth_error("unsupported_grant_type", "Type d'autorisation non pris en charge.")


@router.post("/api/oauth/revoke")
async def revoke(request: Request):
    form = await request.form()
    raw = str(form.get("token") or "")
    client_id = str(form.get("client_id") or "")
    if raw:
        doc = await _db().ai_oauth_tokens.find_one({"token_hash": _hash(raw)}, {"_id": 0})
        if doc and (not client_id or doc.get("client_id") == client_id):
            await _revoke_connection(doc["connection_id"], "client_revoke")
    return Response(status_code=200)


# ---------------------------------------------------------------------------
# Écran commerçant : état, connexions, journal, révocation
# ---------------------------------------------------------------------------

@router.get("/api/ai-connector/status")
async def merchant_status(request: Request, client_id: Optional[str] = None):
    user = await _merchant_user(request)
    owner_id = _owner_id(user)
    account = await _account_for(owner_id)
    denkma_linked = _denkma_linked(account)
    client = None
    if client_id:
        found = await _db().ai_oauth_clients.find_one({"client_id": client_id}, {"_id": 0})
        if found:
            client = {
                "client_id": found.get("client_id"),
                "client_name": found.get("client_name"),
                "client_uri": found.get("client_uri"),
                "logo_uri": found.get("logo_uri"),
            }
    return {
        "enabled": await platform_enabled(),
        "mcp_url": _resource(request),
        "authorization_server": _issuer(request),
        "stores": await _stores_for(user),
        "active_store_id": getattr(user, "active_store_id", None),
        "denkma_linked": denkma_linked,
        "scopes": _scope_catalogue(denkma_linked),
        "client": client,
    }


@router.get("/api/ai-connector/connections")
async def merchant_connections(request: Request):
    user = await _merchant_user(request)
    docs = await _db().ai_connections.find({"owner_id": _owner_id(user)}, {"_id": 0}).to_list(200)
    docs.sort(key=lambda item: _aware(item.get("created_at")), reverse=True)
    return {"connections": [await _connection_view(doc) for doc in docs]}


@router.delete("/api/ai-connector/connections/{connection_id}")
async def merchant_revoke(connection_id: str, request: Request):
    user = await _merchant_user(request)
    doc = await _db().ai_connections.find_one({"connection_id": connection_id, "owner_id": _owner_id(user)}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Connexion IA introuvable.")
    await _revoke_connection(connection_id, "merchant_revoke")
    return {"revoked": True, "connection_id": connection_id}


@router.get("/api/ai-connector/activity")
async def merchant_activity(request: Request, limit: int = 50):
    user = await _merchant_user(request)
    docs = await _db().ai_connector_calls.find({"owner_id": _owner_id(user)}, {"_id": 0}).to_list(500)
    docs.sort(key=lambda item: _aware(item.get("created_at")), reverse=True)
    clients = {doc["client_id"]: doc.get("client_name") for doc in await _db().ai_oauth_clients.find({}, {"_id": 0, "client_id": 1, "client_name": 1}).to_list(1000)}
    return {"activity": [{
        "call_id": doc.get("call_id"),
        "connection_id": doc.get("connection_id"),
        "client_name": clients.get(doc.get("client_id")) or "Client IA",
        "store_id": doc.get("store_id"),
        "tool": doc.get("tool"),
        "write": bool(doc.get("write")),
        "status": doc.get("status"),
        "object_ids": doc.get("object_ids") or [],
        "created_at": _iso(doc.get("created_at")),
    } for doc in docs[:_limit(limit, 50)]]}


# ---------------------------------------------------------------------------
# Outils fermés
# ---------------------------------------------------------------------------

def _public_images(value: Any) -> List[str]:
    images = value if isinstance(value, list) else []
    return [str(item)[:1000] for item in images if isinstance(item, str) and item.startswith(("https://", "http://"))][:10]


def _product_view(doc: Mapping[str, Any]) -> Dict[str, Any]:
    variants = []
    for variant in doc.get("variants") or []:
        if not isinstance(variant, Mapping):
            continue
        variants.append({
            "variant_id": variant.get("variant_id") or variant.get("id"),
            "name": variant.get("name"),
            "sku": variant.get("sku"),
            "barcode": variant.get("barcode"),
            "selling_price": variant.get("selling_price", variant.get("price")),
            "purchase_price": variant.get("purchase_price", variant.get("cost")),
            "quantity": variant.get("quantity", variant.get("stock")),
            "options": variant.get("options") or variant.get("option_values"),
            "is_active": variant.get("is_active", True),
        })
    return {
        "product_id": doc.get("product_id"),
        "name": doc.get("name"),
        "description": doc.get("description"),
        "sku": doc.get("sku"),
        "category_id": doc.get("category_id"),
        "subcategory": doc.get("subcategory"),
        "quantity": doc.get("quantity"),
        "unit": doc.get("unit"),
        "measurement_type": doc.get("measurement_type"),
        "display_unit": doc.get("display_unit"),
        "purchase_price": doc.get("purchase_price"),
        "selling_price": doc.get("selling_price"),
        "compare_at_price": doc.get("compare_at_price"),
        "weight_kg": doc.get("weight_kg"),
        "min_stock": doc.get("min_stock"),
        "max_stock": doc.get("max_stock"),
        "is_active": doc.get("is_active", True),
        "images": _public_images(doc.get("images") or ([doc.get("image")] if doc.get("image") else [])),
        "has_variants": bool(doc.get("has_variants")),
        "options": doc.get("options") or [],
        "variants": variants,
        "store_id": doc.get("store_id"),
        "updated_at": _iso(doc.get("updated_at")),
    }


def _customer_view(doc: Mapping[str, Any]) -> Dict[str, Any]:
    return {
        "customer_id": doc.get("customer_id"),
        "name": doc.get("name"),
        "phone": doc.get("phone"),
        "email": doc.get("email"),
        "address": doc.get("address"),
        "billing_address": doc.get("billing_address"),
        "delivery_address": doc.get("delivery_address"),
        "notes": doc.get("notes"),
        "birthday": doc.get("birthday"),
        "category": doc.get("category"),
        "is_professional": doc.get("is_professional"),
        "debt": doc.get("debt", doc.get("balance")),
        "total_spent": doc.get("total_spent"),
        "store_id": doc.get("store_id"),
        "updated_at": _iso(doc.get("updated_at")),
    }


def _order_view(doc: Mapping[str, Any]) -> Dict[str, Any]:
    payment = doc.get("payment") or {}
    delivery = doc.get("delivery") or {}
    items = []
    for item in doc.get("items") or []:
        if not isinstance(item, Mapping):
            continue
        items.append({
            "product_id": item.get("product_id"),
            "variant_id": item.get("variant_id"),
            "name": item.get("name") or item.get("product_name"),
            "quantity": item.get("quantity"),
            "unit_price": item.get("unit_price", item.get("selling_price", item.get("price"))),
            "total": item.get("total", item.get("line_total")),
        })
    return {
        "order_id": doc.get("order_id"),
        "order_number": doc.get("order_number"),
        "status": doc.get("status"),
        "created_at": _iso(doc.get("created_at")),
        "updated_at": _iso(doc.get("updated_at")),
        "customer": {
            "name": doc.get("customer_name"),
            "phone": doc.get("customer_phone"),
            "email": doc.get("customer_email"),
            "address": doc.get("customer_address") or doc.get("delivery_address"),
        },
        "items": items,
        "subtotal": doc.get("subtotal", doc.get("products_total")),
        "delivery_fee": doc.get("delivery_fee"),
        "discount_amount": doc.get("discount_amount"),
        "total_amount": doc.get("total_amount"),
        "amount_due": doc.get("amount_due"),
        "currency": doc.get("currency"),
        "payment": {"method": payment.get("method"), "status": payment.get("status")},
        "delivery": {
            "provider": delivery.get("provider"),
            "mode": delivery.get("mode") or delivery.get("type"),
            "status": delivery.get("status"),
            "tracking_number": delivery.get("tracking_number"),
            "tracking_url": delivery.get("tracking_url"),
        },
        "notes": doc.get("notes") or doc.get("customer_note"),
        "store_id": doc.get("store_id"),
    }


def _storefront_view(account: Mapping[str, Any]) -> Dict[str, Any]:
    slug = account.get("ecommerce_public_slug") or account.get("ecommerce_slug")
    return {
        "enabled": bool(account.get("ecommerce_enabled")),
        "slug": slug,
        "public_url": f"https://app.stockman.pro/shop/{slug}" if slug else None,
        "site_name": account.get("ecommerce_site_name"),
        "hero_title": account.get("ecommerce_hero_title"),
        "welcome_message": account.get("ecommerce_welcome_message"),
        "seo_title": account.get("ecommerce_seo_title"),
        "seo_description": account.get("ecommerce_seo_description"),
        "brand_color": account.get("ecommerce_brand_color"),
        "contact_email": account.get("ecommerce_contact_email"),
        "contact_phone": account.get("ecommerce_contact_phone"),
        "contact_address": account.get("ecommerce_contact_address"),
        "delivery_info": account.get("ecommerce_delivery_info"),
        "whatsapp_phone": account.get("ecommerce_whatsapp_phone"),
        "show_out_of_stock_products": bool(account.get("ecommerce_show_out_of_stock_products")),
        "show_stock_quantity": account.get("ecommerce_show_stock_quantity") is not False,
    }


def _scoped_query(token: Mapping[str, Any], extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    query: Dict[str, Any] = {"user_id": token["owner_id"]}
    if token.get("store_id"):
        query["store_id"] = token["store_id"]
    if extra:
        query.update(extra)
    return query


async def _search_docs(collection: Any, token: Mapping[str, Any], fields: List[str], args: Mapping[str, Any]) -> Tuple[List[Dict[str, Any]], int]:
    query = _scoped_query(token)
    search = _clean_text(args.get("query"), 120)
    if search:
        pattern = {"$regex": re.escape(search), "$options": "i"}
        query["$or"] = [{field: pattern} for field in fields]
    total = await collection.count_documents(query)
    docs = await collection.find(query, {"_id": 0}).to_list(5000)
    docs.sort(key=lambda item: _aware(item.get("updated_at") or item.get("created_at")), reverse=True)
    offset = _offset(args.get("offset"))
    return docs[offset:offset + _limit(args.get("limit"))], total


async def _execute_tool(token: Mapping[str, Any], user: Any, tool: str, args: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    db = _db()
    owner_id = token["owner_id"]
    if tool == "search_products":
        docs, total = await _search_docs(db.products, token, ["name", "sku", "subcategory"], args)
        if args.get("active_only", True):
            docs = [doc for doc in docs if doc.get("is_active", True)]
        return {"products": [_product_view(doc) for doc in docs], "total": total}, [str(doc.get("product_id")) for doc in docs if doc.get("product_id")]
    if tool == "get_product":
        doc = await db.products.find_one(_scoped_query(token, {"product_id": str(args.get("product_id") or "")}), {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Produit introuvable dans cette boutique.")
        return {"product": _product_view(doc)}, [str(doc["product_id"])]
    if tool == "create_product":
        payload = {key: args[key] for key in (
            "name", "description", "sku", "category_id", "subcategory", "quantity", "unit",
            "purchase_price", "selling_price", "compare_at_price", "weight_kg", "min_stock",
            "max_stock", "is_active",
        ) if key in args}
        if not _clean_text(payload.get("name"), 200):
            raise HTTPException(status_code=400, detail="Le nom du produit est exigé.")
        created = await _deps["create_product"](user, payload)
        doc = created if isinstance(created, Mapping) else {}
        return {"product": _product_view(doc)}, [str(doc.get("product_id"))] if doc.get("product_id") else []
    if tool == "update_product":
        product_id = str(args.get("product_id") or "")
        payload = {key: args[key] for key in (
            "name", "description", "sku", "category_id", "subcategory", "unit",
            "purchase_price", "selling_price", "compare_at_price", "weight_kg", "min_stock",
            "max_stock", "is_active",
        ) if key in args}
        if not payload:
            raise HTTPException(status_code=400, detail="Aucune modification fournie.")
        updated = await _deps["update_product"](user, product_id, payload)
        doc = updated if isinstance(updated, Mapping) else {}
        return {"product": _product_view(doc)}, [product_id]
    if tool == "get_inventory":
        query = _scoped_query(token)
        if args.get("product_id"):
            query["product_id"] = str(args["product_id"])
        docs = await db.products.find(query, {"_id": 0}).to_list(5000)
        if args.get("low_stock_only"):
            docs = [doc for doc in docs if _number(doc.get("quantity")) <= _number(doc.get("min_stock"))]
        docs.sort(key=lambda item: _number(item.get("quantity")))
        offset = _offset(args.get("offset"))
        page = docs[offset:offset + _limit(args.get("limit"))]
        return {
            "inventory": [{
                "product_id": doc.get("product_id"), "name": doc.get("name"), "sku": doc.get("sku"),
                "quantity": doc.get("quantity"), "unit": doc.get("unit"), "min_stock": doc.get("min_stock"),
                "variants": _product_view(doc)["variants"],
            } for doc in page],
            "total": len(docs),
        }, [str(doc.get("product_id")) for doc in page if doc.get("product_id")]
    if tool == "adjust_inventory":
        product_id = str(args.get("product_id") or "")
        if "actual_quantity" not in args:
            raise HTTPException(status_code=400, detail="La quantité réelle comptée est exigée.")
        updated = await _deps["adjust_inventory"](user, product_id, {
            "actual_quantity": _number(args.get("actual_quantity")),
            "reason": _clean_text(args.get("reason"), 300) or "Ajustement demandé par le client IA autorisé",
        })
        doc = updated if isinstance(updated, Mapping) else {}
        return {"product": _product_view(doc)}, [product_id]
    if tool == "list_orders":
        query = _scoped_query(token)
        if args.get("status"):
            if args["status"] not in {"pending", "confirmed", "preparing", "ready", "delivered", "cancelled", "rejected"}:
                raise HTTPException(status_code=400, detail="Statut de commande invalide.")
            query["status"] = args["status"]
        total = await db.ecommerce_orders.count_documents(query)
        docs = await db.ecommerce_orders.find(query, {"_id": 0}).to_list(5000)
        docs.sort(key=lambda item: _aware(item.get("created_at")), reverse=True)
        offset = _offset(args.get("offset"))
        page = docs[offset:offset + _limit(args.get("limit"))]
        return {"orders": [_order_view(doc) for doc in page], "total": total}, [str(doc.get("order_id")) for doc in page if doc.get("order_id")]
    if tool == "get_order":
        doc = await db.ecommerce_orders.find_one(_scoped_query(token, {"order_id": str(args.get("order_id") or "")}), {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Commande introuvable dans cette boutique.")
        return {"order": _order_view(doc)}, [str(doc["order_id"])]
    if tool == "update_order_status":
        order_id = str(args.get("order_id") or "")
        status = str(args.get("status") or "")
        if status not in {"confirmed", "preparing", "ready", "delivered", "cancelled", "rejected"}:
            raise HTTPException(status_code=400, detail="Statut de commande invalide.")
        result = await _deps["update_order_status"](user, order_id, status, args.get("paid"))
        order = (result or {}).get("order") if isinstance(result, Mapping) else {}
        return {"message": (result or {}).get("message"), "order": _order_view(order or {})}, [order_id]
    if tool == "search_customers":
        docs, total = await _search_docs(db.customers, token, ["name", "phone", "email"], args)
        return {"customers": [_customer_view(doc) for doc in docs], "total": total}, [str(doc.get("customer_id")) for doc in docs if doc.get("customer_id")]
    if tool == "get_customer":
        doc = await db.customers.find_one(_scoped_query(token, {"customer_id": str(args.get("customer_id") or "")}), {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Client introuvable dans cette boutique.")
        return {"customer": _customer_view(doc)}, [str(doc["customer_id"])]
    if tool in {"create_customer", "update_customer"}:
        fields = ("name", "phone", "email", "address", "billing_address", "delivery_address", "notes", "birthday", "category", "is_professional")
        payload = {key: args[key] for key in fields if key in args}
        if tool == "create_customer":
            if not _clean_text(payload.get("name"), 200):
                raise HTTPException(status_code=400, detail="Le nom du client est exigé.")
            created = await _deps["create_customer"](user, payload)
            doc = created if isinstance(created, Mapping) else {}
            return {"customer": _customer_view(doc)}, [str(doc.get("customer_id"))] if doc.get("customer_id") else []
        customer_id = str(args.get("customer_id") or "")
        existing = await db.customers.find_one(_scoped_query(token, {"customer_id": customer_id}), {"_id": 0})
        if not existing:
            raise HTTPException(status_code=404, detail="Client introuvable dans cette boutique.")
        merged = {key: existing.get(key) for key in fields}
        merged.update(payload)
        updated = await _deps["update_customer"](user, customer_id, merged)
        doc = updated if isinstance(updated, Mapping) else {}
        return {"customer": _customer_view(doc)}, [customer_id]
    if tool == "sales_summary":
        days = max(1, min(365, int(args.get("days") or 30)))
        since = _now() - timedelta(days=days)
        query = _scoped_query(token, {"created_at": {"$gte": since}})
        docs = await db.sales.find(query, {"_id": 0}).to_list(20000)
        docs = [doc for doc in docs if doc.get("status") in (None, "completed")]
        revenue = sum(_number(doc.get("total_amount", doc.get("total"))) for doc in docs)
        by_payment: Dict[str, Dict[str, float]] = {}
        by_source: Dict[str, Dict[str, float]] = {}
        products: Dict[str, Dict[str, Any]] = {}
        for doc in docs:
            method = str(doc.get("payment_method") or "inconnu")
            source = str(doc.get("source") or "caisse")
            amount = _number(doc.get("total_amount", doc.get("total")))
            for bucket, key in ((by_payment, method), (by_source, source)):
                row = bucket.setdefault(key, {"count": 0, "revenue": 0.0})
                row["count"] += 1
                row["revenue"] = round(row["revenue"] + amount, 2)
            for item in doc.get("items") or []:
                if not isinstance(item, Mapping):
                    continue
                key = str(item.get("product_id") or item.get("name") or item.get("product_name") or "inconnu")
                row = products.setdefault(key, {"product_id": item.get("product_id"), "name": item.get("name") or item.get("product_name"), "quantity": 0.0, "revenue": 0.0})
                row["quantity"] += _number(item.get("quantity"))
                row["revenue"] = round(row["revenue"] + _number(item.get("total", item.get("line_total"))), 2)
        account = await _account_for(owner_id)
        return {
            "days": days,
            "since": _iso(since),
            "sales_count": len(docs),
            "revenue": round(revenue, 2),
            "average_sale": round(revenue / len(docs), 2) if docs else 0,
            "currency": account.get("currency") or getattr(user, "currency", None),
            "by_payment_method": by_payment,
            "by_source": by_source,
            "top_products": sorted(products.values(), key=lambda item: -item["revenue"])[:10],
        }, []
    if tool == "get_storefront":
        account = await _account_for(owner_id)
        return {"storefront": _storefront_view(account)}, []
    if tool == "update_storefront":
        payload = {key: args[key] for key in (
            "hero_title", "site_name", "welcome_message", "seo_title", "seo_description",
            "brand_color", "contact_email", "contact_phone", "contact_address",
            "delivery_info", "whatsapp_phone", "show_out_of_stock_products", "show_stock_quantity",
        ) if key in args}
        if not payload:
            raise HTTPException(status_code=400, detail="Aucune modification fournie.")
        await _deps["update_storefront"](user, payload)
        account = await _account_for(owner_id)
        return {"storefront": _storefront_view(account)}, []
    if tool in {"get_denkma_delivery", "refresh_denkma_delivery"}:
        account = await _account_for(owner_id)
        if not _denkma_linked(account):
            raise HTTPException(status_code=400, detail="Denkma n'est pas connecté à cette boutique.")
        order_id = str(args.get("order_id") or "")
        if tool == "refresh_denkma_delivery":
            doc = await _deps["refresh_denkma"](user, order_id)
        else:
            doc = await db.ecommerce_orders.find_one(_scoped_query(token, {"order_id": order_id}), {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Commande introuvable dans cette boutique.")
        view = _order_view(doc)
        return {"order_id": view["order_id"], "order_number": view["order_number"], "status": view["status"], "delivery": view["delivery"]}, [order_id]
    raise HTTPException(status_code=404, detail="Outil inconnu.")


def _tool_definitions(scopes: List[str]) -> List[Dict[str, Any]]:
    def schema(properties: Dict[str, Any], required: Optional[List[str]] = None) -> Dict[str, Any]:
        return {"type": "object", "properties": properties, "required": required or [], "additionalProperties": False}
    text = {"type": "string"}
    number = {"type": "number"}
    integer = {"type": "integer"}
    boolean = {"type": "boolean"}
    confirm = {"confirm": {"type": "boolean", "description": "Doit valoir true après confirmation du commerçant."},
               "idempotency_key": {"type": "string", "description": "Clé unique pour éviter une double écriture."}}
    definitions = {
        "search_products": ("Rechercher les produits de la boutique autorisée.", schema({"query": text, "limit": integer, "offset": integer, "active_only": boolean})),
        "get_product": ("Lire un produit par son identifiant.", schema({"product_id": text}, ["product_id"])),
        "create_product": ("Créer un produit après confirmation du commerçant.", schema({"name": text, "description": text, "sku": text, "category_id": text, "subcategory": text, "quantity": number, "unit": text, "purchase_price": number, "selling_price": number, "compare_at_price": number, "weight_kg": number, "min_stock": number, "max_stock": number, **confirm}, ["name", "confirm"])),
        "update_product": ("Modifier un produit, sans changer sa quantité.", schema({"product_id": text, "name": text, "description": text, "sku": text, "category_id": text, "subcategory": text, "unit": text, "purchase_price": number, "selling_price": number, "compare_at_price": number, "weight_kg": number, "min_stock": number, "max_stock": number, "is_active": boolean, **confirm}, ["product_id", "confirm"])),
        "get_inventory": ("Lire les quantités en stock.", schema({"product_id": text, "low_stock_only": boolean, "limit": integer, "offset": integer})),
        "adjust_inventory": ("Enregistrer la quantité réellement comptée, avec une raison.", schema({"product_id": text, "actual_quantity": number, "reason": text, **confirm}, ["product_id", "actual_quantity", "reason", "confirm"])),
        "list_orders": ("Lister les commandes en ligne.", schema({"status": {"type": "string", "enum": ["pending", "confirmed", "preparing", "ready", "delivered", "cancelled", "rejected"]}, "limit": integer, "offset": integer})),
        "get_order": ("Lire une commande en ligne.", schema({"order_id": text}, ["order_id"])),
        "update_order_status": ("Changer le statut d'une commande selon les règles Stockman.", schema({"order_id": text, "status": {"type": "string", "enum": ["confirmed", "preparing", "ready", "delivered", "cancelled", "rejected"]}, "paid": boolean, **confirm}, ["order_id", "status", "confirm"])),
        "search_customers": ("Rechercher les clients de la boutique autorisée.", schema({"query": text, "limit": integer, "offset": integer})),
        "get_customer": ("Lire un client par son identifiant.", schema({"customer_id": text}, ["customer_id"])),
        "create_customer": ("Créer un client après confirmation du commerçant.", schema({"name": text, "phone": text, "email": text, "address": text, "billing_address": text, "delivery_address": text, "notes": text, "birthday": text, "category": text, "is_professional": boolean, **confirm}, ["name", "confirm"])),
        "update_customer": ("Modifier un client après confirmation du commerçant.", schema({"customer_id": text, "name": text, "phone": text, "email": text, "address": text, "billing_address": text, "delivery_address": text, "notes": text, "birthday": text, "category": text, "is_professional": boolean, **confirm}, ["customer_id", "confirm"])),
        "sales_summary": ("Résumer les ventes sur une période en jours.", schema({"days": integer})),
        "get_storefront": ("Lire les réglages publics de la boutique en ligne.", schema({})),
        "update_storefront": ("Modifier les textes publics de la boutique, jamais le domaine ni les paiements.", schema({"hero_title": text, "site_name": text, "welcome_message": text, "seo_title": text, "seo_description": text, "brand_color": text, "contact_email": text, "contact_phone": text, "contact_address": text, "delivery_info": text, "whatsapp_phone": text, "show_out_of_stock_products": boolean, "show_stock_quantity": boolean, **confirm}, ["confirm"])),
        "get_denkma_delivery": ("Lire le suivi Denkma d'une commande.", schema({"order_id": text}, ["order_id"])),
        "refresh_denkma_delivery": ("Actualiser le suivi Denkma d'une commande.", schema({"order_id": text, **confirm}, ["order_id", "confirm"])),
    }
    result = []
    for name, (scope, write) in TOOL_SCOPES.items():
        if scope not in scopes:
            continue
        description, input_schema = definitions[name]
        result.append({
            "name": name,
            "description": description,
            "inputSchema": input_schema,
            "annotations": {
                "readOnlyHint": not write,
                "destructiveHint": name in {"adjust_inventory", "update_order_status"},
                "idempotentHint": not write,
                "openWorldHint": False,
            },
        })
    return result


async def _authenticate_tool(request: Request) -> Dict[str, Any]:
    await _require_platform()
    header = request.headers.get("authorization") or ""
    if not header.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Jeton d'accès IA manquant.", headers={"WWW-Authenticate": f'Bearer resource_metadata="{_origin(request)}/.well-known/oauth-protected-resource/api/mcp"'})
    raw = header[7:].strip()
    token = await _db().ai_oauth_tokens.find_one({"token_hash": _hash(raw), "kind": "access"}, {"_id": 0})
    if not token or token.get("revoked_at") or _aware(token.get("expires_at")) <= _now():
        raise HTTPException(status_code=401, detail="Jeton d'accès IA invalide ou expiré.", headers={"WWW-Authenticate": 'Bearer error="invalid_token"'})
    if str(token.get("resource") or "").rstrip("/") != _resource(request):
        raise HTTPException(status_code=401, detail="Jeton émis pour une autre ressource.")
    connection = await _db().ai_connections.find_one({"connection_id": token["connection_id"]}, {"_id": 0})
    if not connection or connection.get("status") != "active":
        raise HTTPException(status_code=401, detail="Connexion IA révoquée.")
    return token


async def _journal(token: Mapping[str, Any], tool: str, write: bool, status: str, object_ids: List[str], error: Optional[str] = None) -> None:
    await _db().ai_connector_calls.insert_one({
        "call_id": f"ai_call_{uuid.uuid4().hex}",
        "connection_id": token.get("connection_id"),
        "client_id": token.get("client_id"),
        "user_id": token.get("user_id"),
        "owner_id": token.get("owner_id"),
        "store_id": token.get("store_id"),
        "tool": tool,
        "write": write,
        "scopes": token.get("scopes") or [],
        "status": status,
        "object_ids": object_ids[:100],
        "error": _clean_text(error, 300),
        "created_at": _now(),
    })


async def _call_tool(request: Request, tool: str, args: Any) -> Dict[str, Any]:
    token = await _authenticate_tool(request)
    if tool not in TOOL_SCOPES:
        await _journal(token, tool, False, "denied", [], "Outil inconnu")
        raise HTTPException(status_code=404, detail="Outil inconnu.")
    scope, write = TOOL_SCOPES[tool]
    if not isinstance(args, dict):
        args = {}
    since = _now() - timedelta(minutes=1)
    recent = await _db().ai_connector_calls.count_documents({"connection_id": token["connection_id"], "created_at": {"$gte": since}})
    recent_writes = await _db().ai_connector_calls.count_documents({"connection_id": token["connection_id"], "write": True, "created_at": {"$gte": since}})
    if recent >= RATE_LIMIT_PER_MINUTE or (write and recent_writes >= WRITE_RATE_LIMIT_PER_MINUTE):
        await _journal(token, tool, write, "denied", [], "Limite de débit")
        raise HTTPException(status_code=429, detail="Limite d'appels atteinte. Réessayez dans une minute.")
    if scope not in (token.get("scopes") or []):
        await _journal(token, tool, write, "denied", [], f"Droit manquant : {scope}")
        raise HTTPException(status_code=403, detail=f"Droit manquant : {SCOPES[scope]['fr']}.")
    if write and args.get("confirm") is not True:
        await _journal(token, tool, write, "denied", [], "Confirmation manquante")
        raise HTTPException(status_code=400, detail="Demandez d'abord la confirmation du commerçant, puis renvoyez confirm=true.")
    idempotency_key = _clean_text(args.get("idempotency_key"), 200) if write else None
    key_hash = _hash(f"{token['connection_id']}:{tool}:{idempotency_key}") if idempotency_key else None
    if key_hash:
        existing = await _db().ai_connector_idempotency.find_one({"key_hash": key_hash}, {"_id": 0})
        if existing and _aware(existing.get("expires_at")) > _now():
            await _journal(token, tool, write, "success", existing.get("object_ids") or [])
            return existing.get("result") or {}
    try:
        user = await _deps["rebuild_user"](token["user_id"], token.get("store_id"), token["owner_id"])
        clean_args = {key: value for key, value in args.items() if key not in {"confirm", "idempotency_key"}}
        result, object_ids = await _execute_tool(token, user, tool, clean_args)
    except HTTPException as exc:
        await _journal(token, tool, write, "error", [], str(exc.detail))
        raise
    except Exception as exc:  # Le journal ne contient jamais les arguments ni un secret.
        await _journal(token, tool, write, "error", [], type(exc).__name__)
        raise HTTPException(status_code=500, detail="L'outil Stockman n'a pas pu terminer cette demande.")
    await _journal(token, tool, write, "success", object_ids)
    await _db().ai_connections.update_one({"connection_id": token["connection_id"]}, {"$set": {"last_used_at": _now()}})
    if key_hash:
        try:
            await _db().ai_connector_idempotency.insert_one({
                "key_hash": key_hash, "connection_id": token["connection_id"], "tool": tool,
                "result": result, "object_ids": object_ids, "created_at": _now(),
                "expires_at": _now() + timedelta(hours=24),
            })
        except Exception:
            pass
    return result


@router.get("/api/ai-connector/tools")
async def rest_tools(request: Request):
    token = await _authenticate_tool(request)
    return {"tools": _tool_definitions(token.get("scopes") or [])}


@router.post("/api/ai-connector/tools/{tool}")
async def rest_call(tool: str, request: Request):
    try:
        args = await request.json()
    except Exception:
        args = {}
    return await _call_tool(request, tool, args)


def _rpc_error(request_id: Any, code: int, message: str) -> Dict[str, Any]:
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


@router.post("/api/mcp")
async def mcp(request: Request):
    origin = request.headers.get("origin")
    if origin and urlparse(origin).hostname not in {"app.stockman.pro", "stockman.pro", "localhost", "127.0.0.1"}:
        return JSONResponse(_rpc_error(None, -32000, "Origine refusée."), status_code=403)
    try:
        payload = await request.json()
    except Exception:
        return JSONResponse(_rpc_error(None, -32700, "JSON invalide."), status_code=400)
    if not isinstance(payload, dict):
        return JSONResponse(_rpc_error(None, -32600, "Requête MCP invalide."), status_code=400)
    request_id = payload.get("id")
    method = payload.get("method")
    params = payload.get("params") or {}
    if method == "notifications/initialized":
        return Response(status_code=202)
    try:
        token = await _authenticate_tool(request)
    except HTTPException as exc:
        return JSONResponse(_rpc_error(request_id, -32001, str(exc.detail)), status_code=exc.status_code, headers=exc.headers or {})
    if method == "initialize":
        requested = str(params.get("protocolVersion") or MCP_PROTOCOL_VERSIONS[0])
        version = requested if requested in MCP_PROTOCOL_VERSIONS else MCP_PROTOCOL_VERSIONS[0]
        result = {
            "protocolVersion": version,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "Stockman", "version": "1.0.0"},
            "instructions": "Utilisez uniquement les outils fournis, pour la boutique autorisée. Demandez la confirmation du commerçant avant toute écriture.",
        }
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": _tool_definitions(token.get("scopes") or [])}
    elif method == "tools/call":
        tool = str(params.get("name") or "")
        try:
            structured = await _call_tool(request, tool, params.get("arguments") or {})
        except HTTPException as exc:
            structured = {"error": str(exc.detail), "status": exc.status_code}
            return {"jsonrpc": "2.0", "id": request_id, "result": {
                "content": [{"type": "text", "text": json.dumps(structured, ensure_ascii=False)}],
                "structuredContent": structured,
                "isError": True,
            }}
        result = {
            "content": [{"type": "text", "text": json.dumps(structured, ensure_ascii=False)}],
            "structuredContent": structured,
            "isError": False,
        }
    elif method == "resources/list":
        result = {"resources": []}
    elif method == "prompts/list":
        result = {"prompts": []}
    else:
        return JSONResponse(_rpc_error(request_id, -32601, "Méthode MCP inconnue."), status_code=404)
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


@router.get("/api/mcp")
async def mcp_get():
    return JSONResponse(_rpc_error(None, -32000, "Utilisez POST pour le serveur MCP Stockman."), status_code=405)


# ---------------------------------------------------------------------------
# Interrupteur plateforme admin, fermé par défaut
# ---------------------------------------------------------------------------

class AdminSwitchRequest(BaseModel):
    enabled: bool


@router.get("/api/admin/ai-connector")
async def admin_status(request: Request):
    user = await _current_user(request)
    await _deps["require_superadmin"](user)
    doc = await _db().platform_settings.find_one({"key": SETTINGS_KEY}, {"_id": 0}) or {}
    return {
        **await aggregates(),
        "mcp_url": _resource(request),
        "authorization_server": _issuer(request),
        "updated_at": _iso(doc.get("updated_at")),
        "updated_by": doc.get("updated_by"),
    }


@router.put("/api/admin/ai-connector")
async def admin_switch(data: AdminSwitchRequest, request: Request):
    user = await _current_user(request)
    await _deps["require_superadmin"](user)
    await _db().platform_settings.update_one(
        {"key": SETTINGS_KEY},
        {"$set": {"key": SETTINGS_KEY, "enabled": bool(data.enabled), "updated_at": _now(), "updated_by": getattr(user, "email", None) or user.user_id}},
        upsert=True,
    )
    audit = _deps.get("admin_audit")
    if audit:
        await audit(user, "ai_connector_switch", {"enabled": bool(data.enabled)})
    return await admin_status(request)
