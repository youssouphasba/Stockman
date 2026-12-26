# -*- coding: utf-8 -*-
"""Routes POS Stripe Terminal Tap to Pay NFC.

Accessible uniquement aux commerçants éligibles (Zone euro / EUR) et à leur
équipe disposant de la permission POS (lecture pour l'état, écriture pour
l'encaissement). La mise à jour de l'adresse de la boutique est réservée au
propriétaire ou à un administrateur de l'organisation.
"""

from __future__ import annotations

from typing import Any, Awaitable, Callable, Dict, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from services.stripe_connect_service import StripeConnectError
from services.tap_to_pay_service import TapToPayService

NO_STORE = {"Cache-Control": "no-store, max-age=0", "Pragma": "no-cache"}


class TapToPayLocationRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, max_length=100)
    line1: str = Field(..., min_length=3, max_length=120)
    postal_code: str = Field(..., min_length=4, max_length=16)
    city: str = Field(..., min_length=2, max_length=80)


class TapToPayPaymentIntentRequest(BaseModel):
    amount: float = Field(..., gt=0)
    currency: str = Field(default="EUR", max_length=8)
    description: Optional[str] = Field(default=None, max_length=120)
    reference: Optional[str] = Field(default=None, max_length=64)


class TapToPayVerifyRequest(BaseModel):
    payment_intent_id: str = Field(..., min_length=5, max_length=120)
    expected_amount: Optional[float] = Field(default=None, gt=0)


class TapToPayCancelRequest(BaseModel):
    payment_intent_id: str = Field(..., min_length=5, max_length=120)


class TapToPayEnabledRequest(BaseModel):
    enabled: bool


def _raise(exc: StripeConnectError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail=exc.message,
        headers={"X-Error-Code": exc.code, **NO_STORE},
    )


def create_tap_to_pay_router(
    *,
    db: Any,
    service: TapToPayService,
    require_auth: Callable[..., Any],
    require_permission: Callable[[str, str], Any],
    get_owner_id: Callable[[Any], str],
    ensure_business_account_for_user_doc: Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]],
    limiter: Any = None,
) -> APIRouter:
    router = APIRouter(tags=["Tap to Pay NFC"])

    def limit(rule: str):
        if limiter is None:
            return lambda function: function
        return limiter.limit(rule)

    async def resolve_context(
        user: Any,
        *,
        admin_only: bool = False,
    ) -> Tuple[Dict[str, Any], Optional[Dict[str, Any]]]:
        if getattr(user, "is_demo", False):
            raise HTTPException(
                status_code=403,
                detail="Le paiement sans contact réel est désactivé dans les comptes démo.",
            )
        if getattr(user, "role", "") in {"supplier", "admin", "superadmin"}:
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")
        owner_id = get_owner_id(user)
        roles = getattr(user, "account_roles", None) or []
        is_owner = owner_id == getattr(user, "user_id", None)
        if admin_only and not is_owner and "org_admin" not in roles:
            raise HTTPException(
                status_code=403,
                detail="Seuls le propriétaire ou un administrateur peuvent modifier l'adresse du terminal.",
            )
        owner_doc = await db.users.find_one({"user_id": owner_id}, {"_id": 0})
        if not owner_doc or owner_doc.get("role") in {"supplier", "staff", "admin", "superadmin"}:
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")
        account_doc = await ensure_business_account_for_user_doc(owner_doc)
        if not account_doc or account_doc.get("owner_user_id") != owner_id:
            raise HTTPException(status_code=404, detail="Compte commercial introuvable.")
        store_id = getattr(user, "active_store_id", None)
        store_doc = None
        if store_id:
            store_doc = await db.stores.find_one(
                {"store_id": store_id, "user_id": owner_id}, {"_id": 0}
            )
        if not store_doc:
            store_doc = await db.stores.find_one({"user_id": owner_id}, {"_id": 0})
        return account_doc, store_doc

    @router.get("/api/pos/tap-to-pay/status")
    async def tap_to_pay_status(
        response: Response,
        user: Any = Depends(require_permission("pos", "read")),
    ):
        response.headers.update(NO_STORE)
        account_doc, store_doc = await resolve_context(user)
        return await service.status(account_doc, store_doc)

    @router.put("/api/pos/tap-to-pay/location")
    async def tap_to_pay_save_location(
        payload: TapToPayLocationRequest,
        response: Response,
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, store_doc = await resolve_context(user, admin_only=True)
        eligible, country, _currency = service.is_eligible(account_doc)
        if not eligible:
            raise HTTPException(
                status_code=422,
                detail="Tap to Pay NFC est réservé aux boutiques de la zone euro en euros (EUR).",
                headers=NO_STORE,
            )
        if not store_doc:
            raise HTTPException(status_code=404, detail="Boutique active introuvable.", headers=NO_STORE)
        try:
            updated_store = await service.save_store_location_address(
                store_doc,
                display_name=payload.display_name,
                line1=payload.line1,
                postal_code=payload.postal_code,
                city=payload.city,
                country_code=country,
            )
            return await service.status(account_doc, updated_store)
        except StripeConnectError as exc:
            _raise(exc)

    @router.put("/api/pos/tap-to-pay/enabled")
    async def tap_to_pay_set_enabled(
        payload: TapToPayEnabledRequest,
        response: Response,
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, store_doc = await resolve_context(user, admin_only=True)
        eligible, _country, _currency = service.is_eligible(account_doc)
        if not eligible:
            raise HTTPException(
                status_code=422,
                detail="Tap to Pay NFC est réservé aux boutiques de la zone euro en euros (EUR).",
                headers=NO_STORE,
            )
        if not store_doc:
            raise HTTPException(status_code=404, detail="Boutique active introuvable.", headers=NO_STORE)
        try:
            updated_store = await service.set_merchant_enabled(store_doc, payload.enabled)
            return await service.status(account_doc, updated_store)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/pos/tap-to-pay/connection-token")
    @limit("30/minute")
    async def tap_to_pay_connection_token(
        request: Request,
        response: Response,
        user: Any = Depends(require_permission("pos", "write")),
    ):
        response.headers.update(NO_STORE)
        account_doc, store_doc = await resolve_context(user)
        try:
            return await service.create_connection_token(account_doc, store_doc)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/pos/tap-to-pay/payment-intent")
    @limit("30/minute")
    async def tap_to_pay_payment_intent(
        request: Request,
        payload: TapToPayPaymentIntentRequest,
        response: Response,
        user: Any = Depends(require_permission("pos", "write")),
    ):
        response.headers.update(NO_STORE)
        account_doc, store_doc = await resolve_context(user)
        try:
            return await service.create_payment_intent(
                account_doc,
                store_doc,
                amount=payload.amount,
                currency=payload.currency,
                description=payload.description,
                reference=payload.reference,
                operator_user_id=getattr(user, "user_id", None),
            )
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/pos/tap-to-pay/verify")
    @limit("60/minute")
    async def tap_to_pay_verify(
        request: Request,
        payload: TapToPayVerifyRequest,
        response: Response,
        user: Any = Depends(require_permission("pos", "write")),
    ):
        response.headers.update(NO_STORE)
        account_doc, _store_doc = await resolve_context(user)
        try:
            return await service.verify_payment_intent(
                account_doc,
                payload.payment_intent_id,
                expected_amount=payload.expected_amount,
            )
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/pos/tap-to-pay/cancel")
    @limit("60/minute")
    async def tap_to_pay_cancel(
        request: Request,
        payload: TapToPayCancelRequest,
        response: Response,
        user: Any = Depends(require_permission("pos", "write")),
    ):
        response.headers.update(NO_STORE)
        account_doc, _store_doc = await resolve_context(user)
        try:
            return await service.cancel_payment_intent(account_doc, payload.payment_intent_id)
        except StripeConnectError as exc:
            _raise(exc)

    return router


def create_tap_to_pay_admin_router(
    *,
    db: Any,
    service: TapToPayService,
    require_admin_access: Callable[..., Any],
) -> APIRouter:
    """Politique plateforme et suivi opérationnel Tap to Pay NFC (superadmin)."""
    router = APIRouter(prefix="/api/admin/tap-to-pay", tags=["Tap to Pay Admin"])

    @router.get("/overview")
    async def admin_tap_to_pay_overview(
        response: Response,
        admin: Any = Depends(require_admin_access),
    ):
        response.headers.update(NO_STORE)
        return await service.admin_overview()

    @router.put("/policy")
    async def admin_tap_to_pay_policy(
        payload: TapToPayEnabledRequest,
        response: Response,
        admin: Any = Depends(require_admin_access),
    ):
        response.headers.update(NO_STORE)
        await service.set_platform_policy(payload.enabled, str(getattr(admin, "user_id", "") or ""))
        return await service.admin_overview()

    return router
