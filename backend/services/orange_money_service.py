"""Service d'intégration Orange Money Sénégal (API Sonatel).

Gère l'authentification OAuth2 client_credentials, la génération de QR codes
dynamiques (v4), l'enregistrement/consultation des callbacks marchands, le
suivi des intentions de paiement en base et le traitement idempotent des
notifications webhook pour les 3 flux Stockman :
  1. Abonnements Stockman (code marchand Stockman).
  2. Boutique en ligne e-commerce (code marchand du commerçant).
  3. Caisse physique POS web & mobile (code marchand du commerçant).
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Mapping, Optional

import httpx
from pymongo import ReturnDocument

logger = logging.getLogger("stockman.orange_money")

SANDBOX_BASE_URL = "https://api.sandbox.orange-sonatel.com"
PRODUCTION_BASE_URL = "https://api.orange-sonatel.com"

MERCHANT_CODE_RE = re.compile(r"^\d{6}$")

SUCCESS_STATUSES = frozenset({"SUCCESS", "SUCCEEDED", "COMPLETED", "PAID", "SUCCESSFUL"})
FAILURE_STATUSES = frozenset({"FAILED", "FAIL", "CANCELLED", "CANCELED", "EXPIRED", "REJECTED", "ERROR"})

_token_lock = asyncio.Lock()
_token_cache: Dict[str, Any] = {"token": None, "expires_at": 0.0, "env": None}


class OrangeMoneyError(Exception):
    """Erreur métier ou API liée à Orange Money."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def get_om_env() -> str:
    raw = os.environ.get("ORANGE_MONEY_ENV", "sandbox").strip().lower()
    return "production" if raw in {"prod", "production"} else "sandbox"


def get_om_base_url() -> str:
    return PRODUCTION_BASE_URL if get_om_env() == "production" else SANDBOX_BASE_URL


def get_om_client_id() -> str:
    return os.environ.get("ORANGE_MONEY_CLIENT_ID", "").strip()


def get_om_client_secret() -> str:
    return os.environ.get("ORANGE_MONEY_CLIENT_SECRET", "").strip()


def get_om_stockman_merchant_code() -> str:
    return os.environ.get("ORANGE_MONEY_MERCHANT_CODE", "").strip()


def get_om_webhook_secret() -> str:
    return os.environ.get("ORANGE_MONEY_WEBHOOK_SECRET", "").strip()


def is_om_configured() -> bool:
    return bool(get_om_client_id() and get_om_client_secret())


def is_stockman_om_configured() -> bool:
    code = get_om_stockman_merchant_code()
    return bool(is_om_configured() and MERCHANT_CODE_RE.fullmatch(code))


def validate_merchant_code(value: Any) -> str:
    code = re.sub(r"\s+", "", str(value or ""))
    if not MERCHANT_CODE_RE.fullmatch(code):
        raise OrangeMoneyError("Le code marchand Orange Money doit contenir exactement 6 chiffres.", status_code=400)
    return code


def reset_token_cache() -> None:
    _token_cache["token"] = None
    _token_cache["expires_at"] = 0.0
    _token_cache["env"] = None


async def get_access_token(force_refresh: bool = False) -> str:
    """Récupère et met en cache le jeton OAuth2 Sonatel."""
    client_id = get_om_client_id()
    client_secret = get_om_client_secret()
    if not client_id or not client_secret:
        raise OrangeMoneyError("Les identifiants Orange Money ne sont pas configurés sur le serveur.", status_code=503)

    env = get_om_env()
    now = time.monotonic()
    if (
        not force_refresh
        and _token_cache.get("token")
        and _token_cache.get("env") == env
        and float(_token_cache.get("expires_at") or 0) > now + 30
    ):
        return str(_token_cache["token"])

    async with _token_lock:
        now = time.monotonic()
        if (
            not force_refresh
            and _token_cache.get("token")
            and _token_cache.get("env") == env
            and float(_token_cache.get("expires_at") or 0) > now + 30
        ):
            return str(_token_cache["token"])

        url = f"{get_om_base_url()}/oauth/token"
        async with httpx.AsyncClient(timeout=20.0) as client:
            response = await client.post(
                url,
                data={
                    "grant_type": "client_credentials",
                    "client_id": client_id,
                    "client_secret": client_secret,
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        if response.status_code >= 400:
            logger.error("Échec OAuth2 Orange Money (%s): %s", response.status_code, response.text[:300])
            raise OrangeMoneyError(
                f"Échec d'authentification Orange Money (HTTP {response.status_code}).",
                status_code=502,
            )
        data = response.json()
        token = data.get("access_token")
        if not token:
            raise OrangeMoneyError("Réponse OAuth2 Orange Money invalide : jeton manquant.", status_code=502)
        expires_in = int(data.get("expires_in") or 600)
        _token_cache["token"] = token
        _token_cache["expires_at"] = time.monotonic() + max(60, expires_in)
        _token_cache["env"] = env
        return str(token)


async def _authorized_request(
    method: str,
    path: str,
    *,
    json_body: Optional[Dict[str, Any]] = None,
    params: Optional[Dict[str, Any]] = None,
) -> httpx.Response:
    url = f"{get_om_base_url()}{path}"
    for attempt in range(2):
        token = await get_access_token(force_refresh=(attempt == 1))
        headers = {
            "Authorization": f"Bearer {token}",
            # Sonatel exige Content-Type: application/json même sur GET /merchantcallback
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        async with httpx.AsyncClient(timeout=25.0) as client:
            response = await client.request(method, url, json=json_body, params=params, headers=headers)
        if response.status_code == 401 and attempt == 0:
            reset_token_cache()
            continue
        return response
    return response  # pragma: no cover


async def create_qr_payment(
    *,
    merchant_code: str,
    amount: int,
    name: str,
    callback_success_url: str,
    callback_cancel_url: str,
    metadata: Optional[Dict[str, Any]] = None,
    validity: int = 300,
) -> Dict[str, Any]:
    """Appelle POST /api/eWallet/v4/qrcode sur l'API Orange Money Sonatel."""
    code = validate_merchant_code(merchant_code)
    amount_int = int(round(float(amount)))
    if amount_int <= 0:
        raise OrangeMoneyError("Le montant Orange Money doit être supérieur à zéro.", status_code=400)

    safe_validity = max(60, min(3600, int(validity)))
    payload = {
        "amount": {"unit": "XOF", "value": amount_int},
        "callbackCancelUrl": callback_cancel_url,
        "callbackSuccessUrl": callback_success_url,
        "code": code,
        "metadata": metadata or {},
        "name": (name or "Stockman").strip()[:80],
        "validity": safe_validity,
    }
    response = await _authorized_request("POST", "/api/eWallet/v4/qrcode", json_body=payload)
    if response.status_code >= 400:
        detail = response.text[:300]
        logger.error("Erreur génération QR Orange Money (%s): %s", response.status_code, detail)
        raise OrangeMoneyError(
            f"Impossible de générer le QR Orange Money (HTTP {response.status_code}).",
            status_code=502,
        )
    return response.json()


async def get_merchant_callbacks(merchant_code: str) -> Any:
    """Consulte les webhooks enregistrés auprès de Sonatel pour un code marchand."""
    code = validate_merchant_code(merchant_code)
    response = await _authorized_request("GET", "/api/notification/v1/merchantcallback", params={"code": code})
    if response.status_code >= 400:
        raise OrangeMoneyError(
            f"Impossible de consulter les callbacks Orange Money (HTTP {response.status_code}).",
            status_code=502,
        )
    return response.json()


async def register_merchant_callback(
    *,
    merchant_code: str,
    callback_url: str,
    name: str = "Stockman",
    api_key: str = "",
) -> Any:
    """Enregistre explicitement une URL de callback marchand auprès de Sonatel."""
    code = validate_merchant_code(merchant_code)
    if not callback_url.startswith("https://") and not callback_url.startswith("http://"):
        raise OrangeMoneyError("L'URL de callback doit commencer par http:// ou https://.", status_code=400)
    payload: Dict[str, Any] = {
        "code": code,
        "name": (name or "Stockman").strip()[:60],
        "callbackUrl": callback_url.strip(),
    }
    if api_key.strip():
        payload["apiKey"] = api_key.strip()
    response = await _authorized_request("POST", "/api/notification/v1/merchantcallback", json_body=payload)
    if response.status_code >= 400:
        raise OrangeMoneyError(
            f"Impossible d'enregistrer le callback Orange Money (HTTP {response.status_code}).",
            status_code=502,
        )
    return response.json() if response.text else {"ok": True}


async def ensure_orange_money_indexes(db: Any) -> None:
    """Crée les index MongoDB pour la collection orange_money_payments."""
    coll = db.orange_money_payments
    await coll.create_index("payment_ref", unique=True)
    await coll.create_index([("flow_type", 1), ("reference_id", 1)])
    await coll.create_index([("owner_user_id", 1), ("created_at", -1)])
    await coll.create_index("qr_id", sparse=True)


def _public_intent_view(doc: Mapping[str, Any]) -> Dict[str, Any]:
    out = {k: v for k, v in doc.items() if k not in {"_id", "webhook_payload"}}
    for key in ("created_at", "updated_at", "paid_at", "completed_at", "expires_at"):
        val = out.get(key)
        if isinstance(val, datetime):
            if val.tzinfo is None:
                val = val.replace(tzinfo=timezone.utc)
            out[key] = val.isoformat()
    return out


async def create_payment_intent(
    db: Any,
    *,
    flow_type: str,
    merchant_code: str,
    amount: int,
    reference_id: str,
    owner_user_id: str = "",
    payer_user_id: str = "",
    title: str = "Stockman",
    callback_success_url: str,
    callback_cancel_url: str,
    extra_metadata: Optional[Dict[str, Any]] = None,
    validity: int = 300,
    currency: str = "XOF",
) -> Dict[str, Any]:
    """Crée un QR dynamique Sonatel et persiste l'intention de paiement dans MongoDB."""
    if flow_type not in {"subscription", "ecommerce", "pos"}:
        raise OrangeMoneyError("Type de flux Orange Money invalide.", status_code=400)
    code = validate_merchant_code(merchant_code)
    amount_int = int(round(float(amount)))
    if amount_int <= 0:
        raise OrangeMoneyError("Le montant du paiement doit être positif.", status_code=400)

    payment_ref = f"om_{flow_type[:3]}_{uuid.uuid4().hex[:16]}"
    metadata: Dict[str, Any] = {
        "payment_ref": payment_ref,
        "flow_type": flow_type,
        "reference_id": str(reference_id),
        "owner_user_id": str(owner_user_id or ""),
    }
    if extra_metadata:
        for k, v in extra_metadata.items():
            if v is not None:
                metadata[str(k)] = v

    qr_data = await create_qr_payment(
        merchant_code=code,
        amount=amount_int,
        name=title,
        callback_success_url=callback_success_url,
        callback_cancel_url=callback_cancel_url,
        metadata=metadata,
        validity=validity,
    )

    now = datetime.now(timezone.utc)
    safe_validity = max(60, min(3600, int(validity)))
    expires_at = now + timedelta(seconds=safe_validity)
    deep_links = qr_data.get("deepLinks") if isinstance(qr_data.get("deepLinks"), dict) else {}

    doc: Dict[str, Any] = {
        "payment_ref": payment_ref,
        "flow_type": flow_type,
        "merchant_code": code,
        "amount": amount_int,
        "currency": currency.upper(),
        "reference_id": str(reference_id),
        "owner_user_id": str(owner_user_id or ""),
        "payer_user_id": str(payer_user_id or ""),
        "title": title,
        "status": "pending",
        "qr_id": qr_data.get("qrId"),
        "qr_code": qr_data.get("qrCode"),
        "deep_link": qr_data.get("deepLink") or deep_links.get("MAXIT") or deep_links.get("OM"),
        "deep_links": deep_links,
        "valid_for": qr_data.get("validFor"),
        "validity_seconds": safe_validity,
        "expires_at": expires_at,
        "metadata": metadata,
        "transaction_id": None,
        "environment": get_om_env(),
        "created_at": now,
        "updated_at": now,
        "paid_at": None,
        "completed_at": None,
        "completion_error": None,
    }
    await db.orange_money_payments.insert_one(doc)
    return _public_intent_view(doc)


async def get_payment_intent(db: Any, payment_ref: str) -> Optional[Dict[str, Any]]:
    doc = await db.orange_money_payments.find_one({"payment_ref": payment_ref})
    if not doc:
        return None
    expires_at = doc.get("expires_at")
    if doc.get("status") == "pending" and isinstance(expires_at, datetime):
        exp = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
        if exp <= datetime.now(timezone.utc):
            updated = await db.orange_money_payments.find_one_and_update(
                {"payment_ref": payment_ref, "status": "pending"},
                {"$set": {"status": "expired", "updated_at": datetime.now(timezone.utc)}},
                return_document=ReturnDocument.AFTER,
            )
            doc = updated or doc
    return _public_intent_view(doc)


def verify_webhook_secret(headers: Mapping[str, str], payload: Mapping[str, Any]) -> bool:
    """Vérifie le secret/apiKey du webhook Orange Money."""
    secret = get_om_webhook_secret()
    if not secret:
        # En production, exiger explicitement ORANGE_MONEY_WEBHOOK_SECRET.
        return get_om_env() != "production"

    lowered = {str(k).lower(): str(v).strip() for k, v in headers.items() if v is not None}
    auth_header = lowered.get("authorization", "")
    bearer_val = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
    candidates = [
        lowered.get("x-api-key", ""),
        lowered.get("x-webhook-secret", ""),
        bearer_val,
        str(payload.get("apiKey") or "").strip(),
    ]
    return any(bool(candidate) and hmac.compare_digest(candidate, secret) for candidate in candidates)


def _extract_metadata(payload: Mapping[str, Any]) -> Dict[str, Any]:
    raw_meta = payload.get("metadata")
    if isinstance(raw_meta, Mapping):
        return dict(raw_meta)
    if isinstance(raw_meta, str) and raw_meta.strip():
        try:
            parsed = json.loads(raw_meta)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    return {}


async def handle_webhook_notification(
    db: Any,
    payload: Mapping[str, Any],
    *,
    activate_subscription_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
    confirm_ecommerce_order_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
    complete_pos_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
) -> Dict[str, Any]:
    """Traite de manière idempotente une notification Orange Money (webhook ou simulateur sandbox)."""
    metadata = _extract_metadata(payload)
    payment_ref = str(metadata.get("payment_ref") or payload.get("payment_ref") or "").strip()
    qr_id = str(payload.get("qrId") or payload.get("qr_id") or "").strip()
    raw_status = str(payload.get("status") or payload.get("transactionStatus") or "").strip().upper()
    tx_id = str(payload.get("transactionId") or payload.get("txnid") or payload.get("id") or "").strip() or None

    query: Dict[str, Any]
    if payment_ref:
        query = {"payment_ref": payment_ref}
    elif qr_id:
        query = {"qr_id": qr_id}
    else:
        raise OrangeMoneyError("Notification Orange Money sans payment_ref ni qrId.", status_code=400)

    existing = await db.orange_money_payments.find_one(query)
    if not existing:
        raise OrangeMoneyError("Intention de paiement Orange Money introuvable.", status_code=404)

    resolved_ref = str(existing["payment_ref"])
    now = datetime.now(timezone.utc)

    if raw_status in SUCCESS_STATUSES:
        transitioned = await db.orange_money_payments.find_one_and_update(
            {"payment_ref": resolved_ref, "status": {"$in": ["pending", "expired"]}},
            {
                "$set": {
                    "status": "paid",
                    "transaction_id": tx_id or existing.get("transaction_id"),
                    "paid_at": now,
                    "updated_at": now,
                    "webhook_payload": dict(payload),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        if transitioned is None:
            # Déjà traité ou déjà payé : garantir l'idempotence
            latest = await db.orange_money_payments.find_one({"payment_ref": resolved_ref}) or existing
            return {"ok": True, "idempotent": True, "payment": _public_intent_view(latest)}

        doc_for_cb = dict(transitioned)
        try:
            flow_type = doc_for_cb.get("flow_type")
            if flow_type == "subscription" and activate_subscription_cb is not None:
                await activate_subscription_cb(doc_for_cb)
            elif flow_type == "ecommerce" and confirm_ecommerce_order_cb is not None:
                await confirm_ecommerce_order_cb(doc_for_cb)
            elif flow_type == "pos" and complete_pos_cb is not None:
                await complete_pos_cb(doc_for_cb)
        except Exception as exc:
            logger.exception("Erreur lors de la finalisation Orange Money (%s): %s", resolved_ref, exc)
            await db.orange_money_payments.update_one(
                {"payment_ref": resolved_ref},
                {"$set": {"completion_error": str(exc)[:300], "updated_at": datetime.now(timezone.utc)}},
            )
            raise

        final_doc = await db.orange_money_payments.find_one_and_update(
            {"payment_ref": resolved_ref},
            {
                "$set": {
                    "completed_at": datetime.now(timezone.utc),
                    "completion_error": None,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        return {"ok": True, "idempotent": False, "payment": _public_intent_view(final_doc or transitioned)}

    if raw_status in FAILURE_STATUSES:
        mapped_status = "cancelled" if raw_status in {"CANCELLED", "CANCELED"} else (
            "expired" if raw_status == "EXPIRED" else "failed"
        )
        updated = await db.orange_money_payments.find_one_and_update(
            {"payment_ref": resolved_ref, "status": "pending"},
            {
                "$set": {
                    "status": mapped_status,
                    "transaction_id": tx_id or existing.get("transaction_id"),
                    "updated_at": now,
                    "webhook_payload": dict(payload),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        latest = updated or await db.orange_money_payments.find_one({"payment_ref": resolved_ref}) or existing
        return {"ok": True, "idempotent": updated is None, "payment": _public_intent_view(latest)}

    # Statut intermédiaire inconnu : on journalise sans changer l'état terminal
    await db.orange_money_payments.update_one(
        {"payment_ref": resolved_ref},
        {"$set": {"updated_at": now, "webhook_payload": dict(payload)}},
    )
    latest = await db.orange_money_payments.find_one({"payment_ref": resolved_ref}) or existing
    return {"ok": True, "idempotent": False, "payment": _public_intent_view(latest)}
