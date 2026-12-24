# -*- coding: utf-8 -*-
"""Routes FastAPI pour les paiements Orange Money Sénégal (Sonatel).

Trois flux distincts :
1. Abonnements Stockman (`POST /api/billing/orange-money/checkout`) -> code marchand Stockman.
2. Boutique en ligne e-commerce (`POST /api/public/shop/{slug}/orders/{order_id}/orange-money-qr`) -> code marchand du commerçant.
3. Caisse physique POS (`POST /api/pos/orange-money/qr`) -> code marchand du commerçant.

Webhook Sonatel idempotent (`POST /api/webhooks/orange-money`) + polling (`GET /api/orange-money/payments/{payment_ref}`)
+ simulateur strictement réservé au mode sandbox (`POST /api/orange-money/sandbox/simulate/{payment_ref}`).
"""

from __future__ import annotations

from datetime import datetime, timezone
import logging
import os
import uuid
from typing import Any, Awaitable, Callable, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, Field

import ecommerce_payment
import mobile_money_platform
from services import orange_money_service
from services.orange_money_service import OrangeMoneyError
from services.pricing import resolve_plan_amount

logger = logging.getLogger("stockman.orange_money.routes")


class SubscriptionOrangeMoneyRequest(BaseModel):
    plan: str = Field(..., min_length=2, max_length=32)


class MerchantCodeUpdateRequest(BaseModel):
    merchant_code: Optional[str] = Field(default=None, max_length=16)


class PosOrangeMoneyQrRequest(BaseModel):
    amount: float = Field(..., gt=0)
    reference_id: Optional[str] = Field(default=None, max_length=80)
    store_name: Optional[str] = Field(default=None, max_length=80)


class PublicOrderOrangeMoneyQrRequest(BaseModel):
    token: Optional[str] = Field(default=None, max_length=256)


class SandboxSimulateRequest(BaseModel):
    status: str = Field(default="SUCCESS", max_length=32)
    token: Optional[str] = Field(default=None, max_length=256)
    transaction_id: Optional[str] = Field(default=None, max_length=120)


class AdminRegisterCallbackRequest(BaseModel):
    merchant_code: Optional[str] = Field(default=None, max_length=16)
    callback_url: str = Field(..., min_length=8, max_length=300)
    name: str = Field(default="Stockman", max_length=60)
    api_key: Optional[str] = Field(default=None, max_length=200)


def _frontend_base_url(request: Request) -> str:
    env_url = (
        os.environ.get("PUBLIC_WEB_URL")
        or os.environ.get("FRONTEND_URL")
        or os.environ.get("APP_URL")
        or ""
    ).strip().rstrip("/")
    if env_url:
        return env_url
    return str(request.base_url).rstrip("/")


def create_orange_money_routers(
    *,
    db: Any,
    require_auth: Callable[..., Any],
    get_current_user: Callable[..., Any],
    get_owner_id: Callable[[Any], str],
    is_billable_owner_doc: Callable[[Dict[str, Any]], bool],
    ensure_business_account_for_user_doc: Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]],
    merge_billing_user_payload: Callable[[Dict[str, Any], Dict[str, Any]], Dict[str, Any]],
    log_subscription_event: Callable[..., Awaitable[None]],
    ecommerce_payment_service: Any,
    activate_subscription_cb: Callable[[Dict[str, Any]], Awaitable[None]],
    confirm_ecommerce_order_cb: Callable[[Dict[str, Any]], Awaitable[None]],
) -> tuple[APIRouter, APIRouter]:
    router = APIRouter(tags=["Orange Money"])
    admin_om_router = APIRouter(prefix="/api/admin/orange-money", tags=["Orange Money Admin"])

    @router.get("/api/orange-money/status")
    async def get_orange_money_status(
        request: Request,
        user: Optional[Any] = Depends(get_current_user),
    ):
        merchant_code = None
        account_doc = {}
        if user is not None:
            owner_id = get_owner_id(user)
            account_doc = await db.business_accounts.find_one(
                {"owner_user_id": owner_id},
                {"_id": 0},
            ) or {}
            merchant_code = account_doc.get("ecommerce_orange_money_merchant_code") or None
        # Règle absolue : Wave/Orange Money uniquement Sénégal (XOF) + compte du propriétaire configuré.
        await mobile_money_platform.get_settings(db)
        offered = bool(user is not None and ecommerce_payment.mobile_money_offered(account_doc))
        wave_offered = bool(user is not None and ecommerce_payment.mobile_money_offered(account_doc, "wave"))
        orange_offered = bool(user is not None and ecommerce_payment.mobile_money_offered(account_doc, "orange_money"))
        wave_configured = bool(wave_offered and (account_doc.get("ecommerce_wave_phone") or account_doc.get("ecommerce_wave_link")))
        orange_configured = bool(orange_offered and (account_doc.get("ecommerce_orange_money_phone") or merchant_code))

        return {
            "environment": orange_money_service.get_om_env(),
            "api_configured": orange_money_service.is_om_configured(),
            "stockman_configured": orange_money_service.is_stockman_om_configured(),
            "mobile_money_available": offered,
            "wave_configured": wave_configured,
            "orange_money_configured": orange_configured,
            "merchant_code_configured": bool(orange_offered and merchant_code),
            "merchant_code": merchant_code if orange_offered else None,
            "wave_platform_enabled": mobile_money_platform.enabled("wave"),
            "orange_money_platform_enabled": mobile_money_platform.enabled("orange_money"),
        }

    @router.put("/api/orange-money/merchant-code")
    async def update_merchant_orange_money_code(
        payload: MerchantCodeUpdateRequest,
        user: Any = Depends(require_auth),
    ):
        if getattr(user, "role", "") == "supplier":
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")
        owner_id = get_owner_id(user)
        account_roles = getattr(user, "account_roles", None) or []
        if (
            owner_id != user.user_id
            and getattr(user, "role", "") not in {"admin", "superadmin"}
            and "org_admin" not in account_roles
        ):
            raise HTTPException(
                status_code=403,
                detail="Seuls le propriétaire ou un administrateur de la boutique peuvent modifier le code marchand.",
            )
        account_doc = await db.business_accounts.find_one({"owner_user_id": owner_id}, {"_id": 0})
        if not account_doc:
            owner_doc = await db.users.find_one({"user_id": owner_id}, {"_id": 0}) or {"user_id": owner_id}
            account_doc = await ensure_business_account_for_user_doc(owner_doc)
        if not ecommerce_payment.mobile_money_offered(account_doc, "orange_money"):
            raise HTTPException(
                status_code=422,
                detail="Orange Money Sénégal est disponible uniquement pour les boutiques au Sénégal en XOF.",
            )
        try:
            code = ecommerce_payment.merchant_code(payload.merchant_code)
        except ecommerce_payment.PaymentError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.message)

        await db.business_accounts.update_one(
            {"owner_user_id": owner_id},
            {"$set": {"ecommerce_orange_money_merchant_code": code, "updated_at": datetime.now(timezone.utc)}},
        )
        return {
            "ok": True,
            "merchant_code": code,
            "merchant_code_configured": bool(code),
        }

    @router.post("/api/billing/orange-money/checkout")
    async def create_subscription_orange_money_checkout(
        request: Request,
        payload: SubscriptionOrangeMoneyRequest,
        user: Any = Depends(require_auth),
    ):
        plan = str(payload.plan or "").strip().lower()
        if plan not in {"starter", "pro", "enterprise"}:
            raise HTTPException(status_code=400, detail="Plan invalide. Valeurs : starter, pro, enterprise.")
        if getattr(user, "is_demo", False):
            raise HTTPException(status_code=403, detail="Le paiement réel est désactivé dans les comptes démo.")
        if getattr(user, "role", "") == "supplier":
            raise HTTPException(status_code=403, detail="Les comptes fournisseurs ne sont pas facturés.")
        owner_id = get_owner_id(user)
        if owner_id != user.user_id and getattr(user, "role", "") != "superadmin" and "billing_admin" not in (getattr(user, "account_roles", None) or []):
            raise HTTPException(status_code=403, detail="Seuls les responsables facturation peuvent gérer l'abonnement.")

        owner_doc = await db.users.find_one({"user_id": owner_id}, {"_id": 0})
        if not owner_doc:
            raise HTTPException(status_code=404, detail="Utilisateur introuvable.")
        if not is_billable_owner_doc(owner_doc):
            raise HTTPException(status_code=403, detail="Les comptes fournisseurs ne sont pas facturés.")

        await mobile_money_platform.get_settings(db)
        if not mobile_money_platform.enabled("orange_money"):
            raise HTTPException(status_code=403, detail="Orange Money est temporairement désactivé sur Stockman.")
        stockman_code = orange_money_service.get_om_stockman_merchant_code()
        if not stockman_code or not orange_money_service.is_om_configured():
            raise HTTPException(status_code=503, detail="Orange Money n'est pas encore configuré pour les abonnements Stockman.")

        account_doc = await ensure_business_account_for_user_doc(owner_doc)
        user_doc = merge_billing_user_payload(owner_doc, account_doc)
        currency = str(user_doc.get("currency") or "XOF").upper()
        country_code = str(user_doc.get("country_code") or "SN").upper()
        if currency != "XOF" or country_code != "SN":
            raise HTTPException(
                status_code=400,
                detail="Orange Money Sénégal est disponible uniquement pour les comptes au Sénégal facturés en XOF (FCFA).",
            )

        quote = resolve_plan_amount(plan, currency, country_code=country_code)
        amount = int(round(float(quote["amount"])))
        base = _frontend_base_url(request)

        try:
            intent = await orange_money_service.create_payment_intent(
                db,
                flow_type="subscription",
                merchant_code=stockman_code,
                amount=amount,
                reference_id=plan,
                owner_user_id=owner_id,
                payer_user_id=user.user_id,
                title=f"Stockman {plan.capitalize()}",
                callback_success_url=f"{base}/?om_status=success&om_flow=subscription#subscription",
                callback_cancel_url=f"{base}/?om_status=cancelled&om_flow=subscription#subscription",
                extra_metadata={"plan": plan, "account_id": (account_doc or {}).get("account_id")},
                validity=300,
                currency="XOF",
            )
        except OrangeMoneyError as exc:
            await log_subscription_event(
                event_type="checkout_failed",
                provider="orange_money",
                source="web",
                owner_user_id=owner_id,
                account_id=(account_doc or {}).get("account_id"),
                plan=plan,
                status="failed",
                currency="XOF",
                country_code=country_code,
                message=exc.message,
            )
            raise HTTPException(status_code=exc.status_code, detail=exc.message)

        await log_subscription_event(
            event_type="checkout_initiated",
            provider="orange_money",
            source="web",
            owner_user_id=owner_id,
            account_id=(account_doc or {}).get("account_id"),
            plan=plan,
            status="pending",
            currency="XOF",
            country_code=country_code,
            provider_reference=intent["payment_ref"],
            message="Paiement Orange Money initié",
        )
        return intent

    async def _create_ecommerce_qr_impl(
        request: Request,
        slug: str,
        order_id: str,
        body: Optional[PublicOrderOrangeMoneyQrRequest],
    ) -> Dict[str, Any]:
        token = (body.token if body and body.token else None) or request.headers.get("x-order-token") or ""
        try:
            order = await ecommerce_payment_service._customer_order(slug, order_id, token)
        except Exception as exc:
            status_code = getattr(exc, "status", 404)
            detail = getattr(exc, "message", "Commande introuvable.")
            raise HTTPException(status_code=status_code, detail=detail)

        payment = order.get("payment") or {}
        if payment.get("status") == "paid":
            raise HTTPException(status_code=409, detail="Cette commande est déjà payée.")
        if order.get("status") in {"cancelled", "rejected"}:
            raise HTTPException(status_code=409, detail="Cette commande est annulée.")

        owner_id = order.get("user_id")
        account_doc = await db.business_accounts.find_one({"owner_user_id": owner_id}, {"_id": 0}) or {}
        if not ecommerce_payment.mobile_money_offered(account_doc, "orange_money"):
            raise HTTPException(
                status_code=400,
                detail="Orange Money est disponible uniquement pour les boutiques au Sénégal en XOF.",
            )
        merchant_code = account_doc.get("ecommerce_orange_money_merchant_code")
        if not merchant_code:
            raise HTTPException(
                status_code=400,
                detail="Cette boutique n'a pas encore configuré son code marchand Orange Money pour le paiement par QR code.",
            )
        currency = str(order.get("currency") or account_doc.get("currency") or "XOF").upper()
        if currency != "XOF":
            raise HTTPException(status_code=400, detail="Le QR Orange Money est disponible uniquement pour les commandes en XOF.")

        amount_due = order.get("amount_due") if order.get("amount_due") is not None else order.get("total_amount")
        amount = int(round(float(amount_due or 0)))
        if amount <= 0:
            raise HTTPException(status_code=400, detail="Montant de commande invalide pour Orange Money.")

        base = _frontend_base_url(request)
        order_number = order.get("order_number") or order_id
        shop_name = account_doc.get("ecommerce_site_name") or account_doc.get("business_name") or slug
        try:
            intent = await orange_money_service.create_payment_intent(
                db,
                flow_type="ecommerce",
                merchant_code=merchant_code,
                amount=amount,
                reference_id=order_id,
                owner_user_id=str(owner_id or ""),
                title=f"{shop_name} #{order_number}",
                callback_success_url=f"{base}/shop/{slug}?om_status=success&om_order={order_id}",
                callback_cancel_url=f"{base}/shop/{slug}?om_status=cancelled&om_order={order_id}",
                extra_metadata={
                    "site_slug": slug,
                    "order_id": order_id,
                    "order_number": order_number,
                    "delivery_provider": (order.get("delivery") or {}).get("provider"),
                },
                validity=300,
                currency="XOF",
            )
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)
        return intent

    @router.post("/api/public/shop/{slug}/orders/{order_id}/orange-money-qr")
    async def public_shop_order_orange_money_qr(
        request: Request,
        slug: str = Path(..., pattern="^[a-z0-9-]{2,80}$"),
        order_id: str = Path(..., pattern="^eord_[a-f0-9]{12}$"),
        body: Optional[PublicOrderOrangeMoneyQrRequest] = None,
    ):
        return await _create_ecommerce_qr_impl(request, slug, order_id, body)

    @router.post("/api/public/ecommerce/{slug}/orders/{order_id}/orange-money-qr")
    async def public_ecommerce_order_orange_money_qr(
        request: Request,
        slug: str = Path(..., pattern="^[a-z0-9-]{2,80}$"),
        order_id: str = Path(..., pattern="^eord_[a-f0-9]{12}$"),
        body: Optional[PublicOrderOrangeMoneyQrRequest] = None,
    ):
        return await _create_ecommerce_qr_impl(request, slug, order_id, body)

    @router.post("/api/pos/orange-money/qr")
    async def create_pos_orange_money_qr(
        request: Request,
        payload: PosOrangeMoneyQrRequest,
        user: Any = Depends(require_auth),
    ):
        if getattr(user, "is_demo", False):
            raise HTTPException(status_code=403, detail="Le paiement réel est désactivé dans les comptes démo.")
        if getattr(user, "role", "") == "supplier":
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")

        owner_id = get_owner_id(user)
        account_doc = await db.business_accounts.find_one({"owner_user_id": owner_id}, {"_id": 0}) or {}
        if not ecommerce_payment.mobile_money_offered(account_doc, "orange_money"):
            raise HTTPException(status_code=400, detail="L'encaissement Orange Money est disponible uniquement pour les commerces au Sénégal en XOF.")
        merchant_code = account_doc.get("ecommerce_orange_money_merchant_code")
        if not merchant_code:
            raise HTTPException(
                status_code=400,
                detail="Configurez votre code marchand Orange Money (6 chiffres) dans Paramètres > Paiement pour encaisser par QR code.",
            )

        base = _frontend_base_url(request)
        ref = (payload.reference_id or f"pos_{uuid.uuid4().hex[:10]}").strip()
        title = (payload.store_name or account_doc.get("business_name") or "Caisse Stockman").strip()

        try:
            intent = await orange_money_service.create_payment_intent(
                db,
                flow_type="pos",
                merchant_code=merchant_code,
                amount=int(round(float(payload.amount))),
                reference_id=ref,
                owner_user_id=owner_id,
                payer_user_id=user.user_id,
                title=title,
                callback_success_url=f"{base}/?om_status=success&om_flow=pos#pos",
                callback_cancel_url=f"{base}/?om_status=cancelled&om_flow=pos#pos",
                extra_metadata={"store_id": getattr(user, "active_store_id", None)},
                validity=300,
                currency="XOF",
            )
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)
        return intent

    async def _authorize_intent_access(request: Request, intent: Dict[str, Any], user: Optional[Any], token: Optional[str]) -> None:
        flow_type = intent.get("flow_type")
        if user is not None:
            owner_id = get_owner_id(user)
            if getattr(user, "role", "") == "superadmin" or owner_id == intent.get("owner_user_id"):
                return
        if flow_type == "ecommerce":
            meta = intent.get("metadata") or {}
            slug = str(meta.get("site_slug") or "")
            order_id = str(intent.get("reference_id") or "")
            order_token = (token or request.headers.get("x-order-token") or "").strip()
            if slug and order_id and order_token:
                try:
                    await ecommerce_payment_service._customer_order(slug, order_id, order_token)
                    return
                except Exception:
                    pass
        raise HTTPException(status_code=403, detail="Accès refusé à cette intention de paiement Orange Money.")

    @router.get("/api/orange-money/payments/{payment_ref}")
    async def get_orange_money_payment_status(
        request: Request,
        payment_ref: str = Path(..., min_length=6, max_length=64),
        token: Optional[str] = None,
        user: Optional[Any] = Depends(get_current_user),
    ):
        # Le jeton du client voyage dans l'en-tête X-Order-Token, jamais dans
        # l'adresse ; le paramètre reste accepté pour les anciens clients.
        token = request.headers.get("x-order-token") or token
        intent = await orange_money_service.get_payment_intent(db, payment_ref)
        if not intent:
            raise HTTPException(status_code=404, detail="Intention de paiement Orange Money introuvable.")
        await _authorize_intent_access(request, intent, user, token)
        return intent

    @router.post("/api/webhooks/orange-money")
    async def orange_money_webhook(request: Request):
        try:
            payload = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Charge utile JSON invalide.")
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Charge utile webhook invalide.")

        if not orange_money_service.verify_webhook_secret(request.headers, payload):
            raise HTTPException(status_code=401, detail="Signature ou clé API webhook Orange Money invalide.")

        try:
            return await orange_money_service.handle_webhook_notification(
                db,
                payload,
                activate_subscription_cb=activate_subscription_cb,
                confirm_ecommerce_order_cb=confirm_ecommerce_order_cb,
            )
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)

    @router.post("/api/orange-money/sandbox/simulate/{payment_ref}")
    async def simulate_orange_money_sandbox_payment(
        request: Request,
        payment_ref: str = Path(..., min_length=6, max_length=64),
        payload: Optional[SandboxSimulateRequest] = None,
        user: Optional[Any] = Depends(get_current_user),
    ):
        if orange_money_service.get_om_env() != "sandbox":
            raise HTTPException(status_code=403, detail="La simulation Orange Money est disponible uniquement en environnement sandbox.")

        intent = await orange_money_service.get_payment_intent(db, payment_ref)
        if not intent:
            raise HTTPException(status_code=404, detail="Intention de paiement Orange Money introuvable.")

        body = payload or SandboxSimulateRequest()
        await _authorize_intent_access(request, intent, user, body.token)

        simulated_payload = {
            "status": (body.status or "SUCCESS").strip().upper(),
            "transactionId": body.transaction_id or f"SBX_{uuid.uuid4().hex[:12].upper()}",
            "qrId": intent.get("qr_id"),
            "amount": {"unit": "XOF", "value": intent.get("amount")},
            "metadata": {
                "payment_ref": payment_ref,
                "flow_type": intent.get("flow_type"),
                "reference_id": intent.get("reference_id"),
            },
            "simulated": True,
        }
        try:
            return await orange_money_service.handle_webhook_notification(
                db,
                simulated_payload,
                activate_subscription_cb=activate_subscription_cb,
                confirm_ecommerce_order_cb=confirm_ecommerce_order_cb,
            )
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)

    @admin_om_router.get("/callbacks")
    async def admin_list_orange_money_callbacks(merchant_code: Optional[str] = None):
        code = (merchant_code or orange_money_service.get_om_stockman_merchant_code()).strip()
        try:
            callbacks = await orange_money_service.get_merchant_callbacks(code)
            return {"merchant_code": code, "callbacks": callbacks}
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)

    @admin_om_router.post("/register-callback")
    async def admin_register_orange_money_callback(body: AdminRegisterCallbackRequest):
        code = (body.merchant_code or orange_money_service.get_om_stockman_merchant_code()).strip()
        try:
            result = await orange_money_service.register_merchant_callback(
                merchant_code=code,
                callback_url=body.callback_url,
                name=body.name,
                api_key=body.api_key or orange_money_service.get_om_webhook_secret(),
            )
            return {"ok": True, "merchant_code": code, "result": result}
        except OrangeMoneyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)

    return router, admin_om_router
