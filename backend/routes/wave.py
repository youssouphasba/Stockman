"""Routes Wave Checkout dynamique Sénégal."""
from __future__ import annotations
import json, os, uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, Field
import ecommerce_payment, mobile_money_platform
from services import wave_service
from services.wave_service import WaveError
class Connection(BaseModel): api_key:str=Field(...,min_length=8,max_length=300); webhook_secret:Optional[str]=Field(default=None,max_length=300)
class PosQr(BaseModel): amount:float=Field(...,gt=0); reference_id:Optional[str]=Field(default=None,max_length=80); store_name:Optional[str]=Field(default=None,max_length=80)
class PublicQr(BaseModel): token:Optional[str]=Field(default=None,max_length=256)
def base_url(request:Request)->str: return (os.environ.get("PUBLIC_WEB_URL") or os.environ.get("FRONTEND_URL") or os.environ.get("APP_URL") or str(request.base_url)).rstrip("/")
def create_wave_router(*,db:Any,require_auth:Callable[...,Any],get_current_user:Callable[...,Any],get_owner_id:Callable[[Any],str],ecommerce_payment_service:Any,confirm_ecommerce_order_cb:Callable[[Dict[str,Any]],Awaitable[None]])->APIRouter:
    router=APIRouter(tags=["Wave"])
    async def account(owner_id:str)->Dict[str,Any]: return await db.business_accounts.find_one({"owner_user_id":owner_id},{"_id":0}) or {}
    def offered(acc:Dict[str,Any])->bool: return ecommerce_payment.mobile_money_offered(acc,"wave")
    @router.get("/api/wave/status")
    async def status(user:Optional[Any]=Depends(get_current_user)):
        await mobile_money_platform.get_settings(db); acc=await account(get_owner_id(user)) if user else {}; on=bool(user and offered(acc)); conn=bool(on and wave_service.connected(acc))
        webhook_base=(
            os.environ.get("WAVE_WEBHOOK_BASE_URL")
            or os.environ.get("API_PUBLIC_BASE_URL")
            or os.environ.get("PUBLIC_WEB_URL")
            or "https://app.stockman.pro"
        ).rstrip("/")
        return {"connected":conn,"configured":conn,"api_key_configured":conn,"webhook_secret_configured":bool(on and acc.get("ecommerce_wave_webhook_secret_encrypted")),"mobile_money_available":on,"wave_platform_enabled":mobile_money_platform.enabled("wave"),"webhook_url":f"{webhook_base}/api/webhooks/wave"}
    @router.put("/api/wave/connection")
    async def connect(payload:Connection,user:Any=Depends(require_auth)):
        if getattr(user,"role","")=="supplier": raise HTTPException(403,"Accès réservé aux commerçants.")
        owner=get_owner_id(user); roles=getattr(user,"account_roles",None) or []
        if owner!=user.user_id and getattr(user,"role","") not in {"admin","superadmin"} and "org_admin" not in roles: raise HTTPException(403,"Seuls le propriétaire ou un administrateur peuvent connecter Wave.")
        acc=await account(owner)
        if not offered(acc): raise HTTPException(422,"Wave est disponible uniquement pour les boutiques au Sénégal en XOF.")
        try:
            box=wave_service.SecretBox(); updates={"ecommerce_wave_api_key_encrypted":box.seal(payload.api_key.strip()),"updated_at":datetime.now(timezone.utc)}
            if payload.webhook_secret and payload.webhook_secret.strip(): updates["ecommerce_wave_webhook_secret_encrypted"]=box.seal(payload.webhook_secret.strip())
        except WaveError as e: raise HTTPException(e.status_code,e.message)
        await db.business_accounts.update_one({"owner_user_id":owner},{"$set":updates}); return {"ok":True,"connected":True,"configured":True}
    @router.delete("/api/wave/connection")
    async def disconnect(user:Any=Depends(require_auth)):
        owner=get_owner_id(user)
        if owner!=user.user_id and getattr(user,"role","") not in {"admin","superadmin"}: raise HTTPException(403,"Seul le propriétaire peut déconnecter Wave.")
        await db.business_accounts.update_one({"owner_user_id":owner},{"$unset":{"ecommerce_wave_api_key_encrypted":"","ecommerce_wave_webhook_secret_encrypted":""},"$set":{"updated_at":datetime.now(timezone.utc)}}); return {"ok":True,"connected":False}
    @router.post("/api/pos/wave/qr")
    async def pos_qr(request:Request,payload:PosQr,user:Any=Depends(require_auth)):
        if getattr(user,"is_demo",False): raise HTTPException(403,"Le paiement réel est désactivé dans les comptes démo.")
        owner=get_owner_id(user); acc=await account(owner)
        if not offered(acc): raise HTTPException(400,"L'encaissement Wave est disponible uniquement pour les commerces au Sénégal en XOF.")
        try: return await wave_service.create_intent(db,account=acc,flow_type="pos",amount=int(round(payload.amount)),reference_id=payload.reference_id or f"pos_{uuid.uuid4().hex[:10]}",owner_user_id=owner,success_url=f"{base_url(request)}/?wave_status=success#pos",error_url=f"{base_url(request)}/?wave_status=cancelled#pos",metadata={"store_name":payload.store_name})
        except WaveError as e: raise HTTPException(e.status_code,e.message)
    async def ecommerce_qr(request:Request,slug:str,order_id:str,body:Optional[PublicQr]):
        token=(body.token if body else None) or request.headers.get("x-order-token") or ""
        try: order=await ecommerce_payment_service._customer_order(slug,order_id,token)
        except Exception as e: raise HTTPException(getattr(e,"status",404),getattr(e,"message","Commande introuvable."))
        if (order.get("payment") or {}).get("status")=="paid": raise HTTPException(409,"Cette commande est déjà payée.")
        owner=str(order.get("user_id") or ""); acc=await account(owner)
        if not offered(acc): raise HTTPException(400,"Wave est disponible uniquement pour les boutiques au Sénégal en XOF.")
        amount=int(round(float(order.get("amount_due") if order.get("amount_due") is not None else order.get("total_amount") or 0)))
        try: return await wave_service.create_intent(db,account=acc,flow_type="ecommerce",amount=amount,reference_id=order_id,owner_user_id=owner,success_url=f"{base_url(request)}/shop/{slug}?wave_status=success&wave_order={order_id}",error_url=f"{base_url(request)}/shop/{slug}?wave_status=cancelled&wave_order={order_id}",metadata={"site_slug":slug,"order_id":order_id})
        except WaveError as e: raise HTTPException(e.status_code,e.message)
    @router.post("/api/public/shop/{slug}/orders/{order_id}/wave-qr")
    async def public_shop(request:Request,slug:str=Path(...,pattern="^[a-z0-9-]{2,80}$"),order_id:str=Path(...,pattern="^eord_[a-f0-9]{12}$"),body:Optional[PublicQr]=None): return await ecommerce_qr(request,slug,order_id,body)
    @router.post("/api/public/ecommerce/{slug}/orders/{order_id}/wave-qr")
    async def public_ecommerce(request:Request,slug:str=Path(...,pattern="^[a-z0-9-]{2,80}$"),order_id:str=Path(...,pattern="^eord_[a-f0-9]{12}$"),body:Optional[PublicQr]=None): return await ecommerce_qr(request,slug,order_id,body)
    @router.get("/api/wave/payments/{payment_ref}")
    async def payment_status(request:Request,payment_ref:str,user:Optional[Any]=Depends(get_current_user)):
        doc=await db.wave_payments.find_one({"payment_ref":payment_ref})
        if not doc: raise HTTPException(404,"Paiement Wave introuvable.")
        acc=await account(str(doc.get("owner_user_id") or ""))
        authorized=bool(user and (getattr(user,"role","")=="superadmin" or get_owner_id(user)==doc.get("owner_user_id")))
        if not authorized and doc.get("flow_type")=="ecommerce":
            meta=doc.get("metadata") or {}; token=request.headers.get("x-order-token") or ""
            try: await ecommerce_payment_service._customer_order(str(meta.get("site_slug") or ""),str(doc.get("reference_id") or ""),token); authorized=True
            except Exception: pass
        if not authorized: raise HTTPException(403,"Accès refusé à ce paiement Wave.")
        return await wave_service.get_intent(db,payment_ref,acc)
    @router.post("/api/webhooks/wave")
    async def webhook(request:Request):
        raw=await request.body()
        try: payload=json.loads(raw or b"{}")
        except Exception: raise HTTPException(400,"Charge utile JSON invalide.")
        data=payload.get("data") if isinstance(payload.get("data"),dict) else payload
        ref=str(data.get("client_reference") or payload.get("client_reference") or "")
        doc=await db.wave_payments.find_one({"payment_ref":ref}) if ref else await db.wave_payments.find_one({"session_id":data.get("id")})
        if not doc: raise HTTPException(404,"Paiement Wave introuvable.")
        acc=await account(str(doc.get("owner_user_id") or ""))
        try: _,secret=wave_service.credentials(acc)
        except WaveError as e: raise HTTPException(e.status_code,e.message)
        if not wave_service.verify_signature(secret,request.headers.get("wave-signature",""),raw): raise HTTPException(401,"Signature Wave invalide.")
        # Normaliser événement vers statuts session.
        event=str(payload.get("type") or "")
        if event=="checkout.session.completed": data={**data,"payment_status":"succeeded","checkout_status":"complete"}
        elif event=="checkout.session.payment_failed": data={**data,"payment_status":"failed"}
        try: updated=await wave_service.apply_status(db,doc,data,confirm_ecommerce_order_cb)
        except WaveError as e: raise HTTPException(e.status_code,e.message)
        return {"ok":True,"payment":wave_service.public(updated or doc)}
    return router
