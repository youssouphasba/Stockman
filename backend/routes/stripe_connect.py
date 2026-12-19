# -*- coding: utf-8 -*-
"""Routes Stripe Connect : compte commerçant, Checkout public, remboursement, webhooks.

Aucun contrôle de plan et aucun blocage d'écriture web Starter/Pro : Stripe
Connect est ouvert à tous les plans. Les accès à l'argent (espace Stripe,
remboursement, déconnexion) sont réservés au propriétaire ou à un administrateur
de facturation.

Le routeur admin séparé (politique plateforme des moyens de paiement) est monté
par server.py derrière require_admin_access et le journal d'audit admin ; aucun
périmètre d'équipe ne couvre /admin/stripe-connect, donc superadmin uniquement.
"""

from __future__ import annotations

import logging
from typing import Any, Awaitable, Callable, Dict, Literal, Optional, Tuple

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Request, Response
from pydantic import BaseModel, Field

import ecommerce_payment
from services.stripe_connect_service import StripeConnectError, StripeConnectService

logger = logging.getLogger("stockman.stripe_connect.routes")
NO_STORE = {"Cache-Control": "no-store, max-age=0", "Pragma": "no-cache"}


class StripeEnabledRequest(BaseModel):
    enabled: bool


class StripeLinkRequest(BaseModel):
    # Origine fermée : le serveur construit seul l'URL de retour, le client
    # ne fournit jamais d'URL libre. Absent = ancien client, retour web.
    origin: Literal["mobile", "web"] = "web"


class StripeRefundRequest(BaseModel):
    amount_minor: Optional[int] = Field(default=None, gt=0)
    reason: Optional[str] = Field(default=None, max_length=200)


def _raise(exc: StripeConnectError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail=exc.message,
        headers={"X-Error-Code": exc.code, **NO_STORE},
    )


def create_stripe_connect_router(
    *,
    db: Any,
    require_auth: Callable[..., Any],
    get_owner_id: Callable[[Any], str],
    ensure_business_account_for_user_doc: Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]],
    ecommerce_payment_service: Any,
    confirm_paid_cb: Callable[[Dict[str, Any]], Awaitable[None]],
    notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]] = None,
    limiter: Any = None,
    service: Optional[StripeConnectService] = None,
) -> APIRouter:
    router = APIRouter(tags=["Stripe Connect"])
    stripe_service = service or StripeConnectService(db)

    def limit(rule: str):
        if limiter is None:
            return lambda function: function
        return limiter.limit(rule)

    async def context(user: Any, *, money_access: bool = False) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        if getattr(user, "is_demo", False):
            raise HTTPException(status_code=403, detail="Le paiement réel est désactivé dans les comptes démo.")
        if getattr(user, "role", "") in {"supplier", "admin", "superadmin"}:
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")
        owner_id = get_owner_id(user)
        roles = getattr(user, "account_roles", None) or []
        is_owner = owner_id == getattr(user, "user_id", None)
        if money_access:
            if not is_owner and "billing_admin" not in roles:
                raise HTTPException(
                    status_code=403,
                    detail="Seuls le propriétaire ou un administrateur de facturation peuvent accéder à l'argent Stripe.",
                )
        elif not is_owner and "org_admin" not in roles:
            raise HTTPException(
                status_code=403,
                detail="Seuls le propriétaire ou un administrateur de la boutique peuvent gérer Stripe.",
            )
        owner_doc = await db.users.find_one({"user_id": owner_id}, {"_id": 0})
        if not owner_doc or owner_doc.get("role") in {"supplier", "staff", "admin", "superadmin"}:
            raise HTTPException(status_code=403, detail="Accès réservé aux commerçants.")
        account_doc = await ensure_business_account_for_user_doc(owner_doc)
        if not account_doc or account_doc.get("owner_user_id") != owner_id:
            raise HTTPException(status_code=404, detail="Compte commercial introuvable.")
        return account_doc, owner_doc

    @router.get("/api/ecommerce/stripe-connect/status")
    async def stripe_connect_status(response: Response, refresh: bool = False, user: Any = Depends(require_auth)):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user)
        try:
            return await stripe_service.status(account_doc, refresh=refresh)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/ecommerce/stripe-connect/account")
    async def stripe_connect_account(response: Response, user: Any = Depends(require_auth)):
        response.headers.update(NO_STORE)
        account_doc, owner_doc = await context(user)
        try:
            doc = await stripe_service.create_or_resume_account(account_doc, owner_doc)
            return stripe_service.status_view(account_doc, doc)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/ecommerce/stripe-connect/onboarding-link")
    async def stripe_connect_onboarding_link(
        response: Response,
        payload: Optional[StripeLinkRequest] = None,
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, owner_doc = await context(user)
        try:
            return await stripe_service.onboarding_link(
                account_doc, owner_doc, origin=payload.origin if payload else "web"
            )
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/ecommerce/stripe-connect/dashboard-link")
    async def stripe_connect_dashboard_link(
        response: Response,
        payload: Optional[StripeLinkRequest] = None,
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user, money_access=True)
        try:
            return await stripe_service.dashboard_link(
                account_doc, origin=payload.origin if payload else "web"
            )
        except StripeConnectError as exc:
            _raise(exc)

    @router.put("/api/ecommerce/stripe-connect/enabled")
    async def stripe_connect_enabled(
        payload: StripeEnabledRequest,
        response: Response,
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user)
        try:
            return await stripe_service.set_enabled(account_doc, payload.enabled)
        except StripeConnectError as exc:
            _raise(exc)

    @router.get("/api/ecommerce/stripe-connect/payment-methods")
    async def stripe_connect_payment_methods(response: Response, user: Any = Depends(require_auth)):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user, money_access=True)
        try:
            return await stripe_service.payment_methods(account_doc)
        except StripeConnectError as exc:
            _raise(exc)

    @router.put("/api/ecommerce/stripe-connect/payment-methods/{method}")
    async def stripe_connect_payment_method_update(
        payload: StripeEnabledRequest,
        response: Response,
        method: str = Path(..., pattern="^[a-z][a-z0-9_]{1,60}$"),
        user: Any = Depends(require_auth),
    ):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user, money_access=True)
        try:
            return await stripe_service.set_payment_method(account_doc, method, payload.enabled)
        except StripeConnectError as exc:
            _raise(exc)

    @router.delete("/api/ecommerce/stripe-connect")
    async def stripe_connect_disconnect(response: Response, user: Any = Depends(require_auth)):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user, money_access=True)
        try:
            return await stripe_service.disconnect(account_doc)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/public/ecommerce/{slug}/orders/{order_id}/stripe-checkout")
    @limit("10/minute")
    async def public_stripe_checkout(
        request: Request,
        response: Response,
        slug: str = Path(..., pattern="^[a-z0-9-]{2,80}$"),
        order_id: str = Path(..., pattern="^eord_[a-f0-9]{12}$"),
    ):
        response.headers.update(NO_STORE)
        token = request.headers.get("x-order-token") or ""
        try:
            order = await ecommerce_payment_service._customer_order(slug, order_id, token)
        except Exception as exc:
            raise HTTPException(
                status_code=getattr(exc, "status", 404),
                detail=getattr(exc, "message", "Commande introuvable."),
                headers=NO_STORE,
            )
        account_doc = await db.business_accounts.find_one(
            {"owner_user_id": order.get("user_id"), "ecommerce_slug": slug},
            {"_id": 0},
        )
        if not account_doc:
            raise HTTPException(status_code=404, detail="Boutique en ligne introuvable.", headers=NO_STORE)
        try:
            return await stripe_service.create_checkout(slug=slug, order=order, account_doc=account_doc)
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/ecommerce/orders/{order_id}/stripe-refund")
    async def stripe_refund_order(
        payload: StripeRefundRequest,
        response: Response,
        order_id: str,
        user: Any = Depends(require_auth),
        idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    ):
        response.headers.update(NO_STORE)
        account_doc, _owner_doc = await context(user, money_access=True)
        if not idempotency_key:
            raise HTTPException(
                status_code=422,
                detail="Une clé d'idempotence est requise pour éviter un double remboursement.",
                headers=NO_STORE,
            )
        owner_id = get_owner_id(user)
        order = await db.ecommerce_orders.find_one(
            {"order_id": order_id, "user_id": owner_id},
            {"_id": 0},
        )
        if not order:
            raise HTTPException(status_code=404, detail="Commande E-com introuvable.", headers=NO_STORE)
        try:
            result = await stripe_service.refund_order(
                order=order,
                account_doc=account_doc,
                amount_minor=payload.amount_minor,
                idempotency_key=idempotency_key.strip(),
                actor_id=str(getattr(user, "user_id", "")),
                reason=payload.reason,
            )
        except StripeConnectError as exc:
            _raise(exc)
        return {
            "refund": result["refund"],
            "order": ecommerce_payment.merchant_view(result["order"]),
            "idempotent": result.get("idempotent", False),
        }

    @router.post("/api/webhooks/stripe-connect")
    async def stripe_connect_webhook(request: Request):
        payload = await request.body()
        try:
            return await stripe_service.handle_webhook(
                scope="connected",
                payload=payload,
                signature=request.headers.get("stripe-signature") or "",
                confirm_paid_cb=confirm_paid_cb,
                notify_cb=notify_cb,
            )
        except StripeConnectError as exc:
            _raise(exc)

    @router.post("/api/webhooks/stripe-connect-platform")
    async def stripe_connect_platform_webhook(request: Request):
        payload = await request.body()
        try:
            return await stripe_service.handle_webhook(
                scope="platform",
                payload=payload,
                signature=request.headers.get("stripe-signature") or "",
                confirm_paid_cb=confirm_paid_cb,
                notify_cb=notify_cb,
            )
        except StripeConnectError as exc:
            _raise(exc)

    return router

def create_stripe_connect_admin_router(
    *,
    db: Any,
    require_admin_access: Callable[..., Any],
    service: Optional[StripeConnectService] = None,
) -> APIRouter:
    """Politique plateforme des moyens de paiement, réglée depuis l'admin Stockman.

    Un moyen coupé ici est coupé pour toutes les boutiques. La dépendance
    require_admin_access est passée par server.py, qui monte aussi ce routeur
    derrière le journal d'audit admin, comme le routeur admin Orange Money.
    """
    router = APIRouter(prefix="/api/admin/stripe-connect", tags=["Stripe Connect Admin"])
    stripe_service = service or StripeConnectService(db)

    @router.get("/payment-methods")
    async def admin_stripe_connect_payment_methods(
        response: Response,
        admin: Any = Depends(require_admin_access),
    ):
        response.headers.update(NO_STORE)
        try:
            return await stripe_service.platform_methods_admin_view()
        except StripeConnectError as exc:
            _raise(exc)

    @router.put("/payment-methods/{method}")
    async def admin_stripe_connect_payment_method_update(
        payload: StripeEnabledRequest,
        response: Response,
        method: str = Path(..., pattern="^[a-z][a-z0-9_]{1,60}$"),
        admin: Any = Depends(require_admin_access),
    ):
        response.headers.update(NO_STORE)
        try:
            return await stripe_service.set_platform_method(
                method, payload.enabled, str(getattr(admin, "user_id", "") or "")
            )
        except StripeConnectError as exc:
            _raise(exc)

    return router
