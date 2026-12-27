"""Wave Checkout Sénégal : compte marchand du commerçant, fonds chez Wave."""
from __future__ import annotations
import base64, hashlib, hmac, logging, os, time, uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Mapping, Optional
import httpx
from pymongo import ReturnDocument
logger=logging.getLogger("stockman.wave")
BASE_URL="https://api.wave.com"
class WaveError(Exception):
    def __init__(self,message:str,status_code:int=400): super().__init__(message);self.message=message;self.status_code=status_code
class SecretBox:
    def __init__(self):
        secret=os.environ.get("WAVE_ENCRYPTION_KEY") or os.environ.get("JWT_SECRET","")
        if not secret: raise WaveError("Le chiffrement Wave n'est pas configuré sur le serveur.",503)
        from cryptography.fernet import Fernet
        self._f=Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"stockman:wave:"+secret.encode()).digest()))
    def seal(self,v:str)->str: return self._f.encrypt(v.encode()).decode()
    def open(self,v:str)->str: return self._f.decrypt(v.encode()).decode()
def connected(account:Mapping[str,Any])->bool: return bool(account.get("ecommerce_wave_api_key_encrypted"))
def credentials(account:Mapping[str,Any])->tuple[str,str]:
    if not connected(account): raise WaveError("Connectez votre compte Wave Business dans Réglages boutique > Paiement.",400)
    box=SecretBox(); return box.open(str(account["ecommerce_wave_api_key_encrypted"])), box.open(str(account["ecommerce_wave_webhook_secret_encrypted"])) if account.get("ecommerce_wave_webhook_secret_encrypted") else ""
async def ensure_indexes(db:Any)->None:
    await db.wave_payments.create_index("payment_ref",unique=True); await db.wave_payments.create_index("session_id",sparse=True); await db.wave_payments.create_index([("owner_user_id",1),("created_at",-1)])
def public(doc:Mapping[str,Any])->Dict[str,Any]:
    out={k:v for k,v in doc.items() if k not in {"_id","webhook_payload"}}
    for k in ("created_at","updated_at","paid_at","expires_at"):
        if isinstance(out.get(k),datetime): out[k]=out[k].isoformat()
    out["provider"]="wave"; return out
async def create_intent(db:Any,*,account:Mapping[str,Any],flow_type:str,amount:int,reference_id:str,owner_user_id:str,success_url:str,error_url:str,metadata:Optional[Dict[str,Any]]=None)->Dict[str,Any]:
    if flow_type not in {"ecommerce","pos"}: raise WaveError("Type de flux Wave invalide.")
    amount=int(round(float(amount)))
    if amount<=0: raise WaveError("Le montant Wave doit être supérieur à zéro.")
    api_key,_=credentials(account); ref=f"wave_{flow_type[:3]}_{uuid.uuid4().hex[:16]}"
    payload={"amount":str(amount),"currency":"XOF","success_url":success_url,"error_url":error_url,"client_reference":ref}
    async with httpx.AsyncClient(timeout=25) as c: r=await c.post(f"{BASE_URL}/v1/checkout/sessions",json=payload,headers={"Authorization":f"Bearer {api_key}","Content-Type":"application/json"})
    if r.status_code>=400: logger.error("Wave checkout %s %s",r.status_code,r.text[:300]); raise WaveError(f"Impossible de créer le paiement Wave (HTTP {r.status_code}).",502)
    data=r.json(); link=data.get("wave_launch_url") or data.get("checkout_url") or data.get("url")
    if not link: raise WaveError("Réponse Wave invalide : lien de paiement manquant.",502)
    now=datetime.now(timezone.utc); doc={"payment_ref":ref,"flow_type":flow_type,"amount":amount,"currency":"XOF","reference_id":str(reference_id),"owner_user_id":str(owner_user_id),"status":"pending","session_id":data.get("id"),"qr_code":link,"deep_link":link,"expires_at":now+timedelta(minutes=30),"metadata":metadata or {},"transaction_id":None,"created_at":now,"updated_at":now,"paid_at":None}
    await db.wave_payments.insert_one(doc); return public(doc)
async def get_intent(db:Any,ref:str,account:Optional[Mapping[str,Any]]=None)->Optional[Dict[str,Any]]:
    doc=await db.wave_payments.find_one({"payment_ref":ref})
    if not doc: return None
    if doc.get("status")=="pending" and account and connected(account) and doc.get("session_id"):
        try:
            api_key,_=credentials(account)
            async with httpx.AsyncClient(timeout=15) as c: r=await c.get(f"{BASE_URL}/v1/checkout/sessions/{doc['session_id']}",headers={"Authorization":f"Bearer {api_key}"})
            if r.status_code<400: doc=await apply_status(db,doc,r.json()) or doc
        except Exception: logger.exception("Wave polling failed")
    if doc.get("status")=="pending" and isinstance(doc.get("expires_at"),datetime) and doc["expires_at"]<=datetime.now(timezone.utc):
        doc=await db.wave_payments.find_one_and_update({"payment_ref":ref,"status":"pending"},{"$set":{"status":"expired","updated_at":datetime.now(timezone.utc)}},return_document=ReturnDocument.AFTER) or doc
    return public(doc)
async def apply_status(db:Any,doc:Mapping[str,Any],data:Mapping[str,Any],confirm_cb:Optional[Callable[[Dict[str,Any]],Awaitable[None]]]=None)->Optional[Dict[str,Any]]:
    ps=str(data.get("payment_status") or "").lower(); cs=str(data.get("checkout_status") or "").lower(); ref=str(doc["payment_ref"]); now=datetime.now(timezone.utc)
    if ps=="succeeded" or cs=="complete":
        # Vérifier montant/devise/référence si fournis.
        if data.get("amount") is not None and int(float(data["amount"]))!=int(doc["amount"]): raise WaveError("Montant Wave différent du montant attendu.",400)
        if data.get("currency") and str(data["currency"]).upper()!="XOF": raise WaveError("Devise Wave invalide.",400)
        if data.get("client_reference") and data["client_reference"]!=ref: raise WaveError("Référence Wave invalide.",400)
        updated=await db.wave_payments.find_one_and_update({"payment_ref":ref,"status":{"$in":["pending","expired"]}},{"$set":{"status":"paid","paid_at":now,"updated_at":now,"transaction_id":data.get("transaction_id"),"webhook_payload":dict(data)}},return_document=ReturnDocument.AFTER)
        if updated and confirm_cb and updated.get("flow_type")=="ecommerce": await confirm_cb(dict(updated))
        return updated or await db.wave_payments.find_one({"payment_ref":ref})
    if ps in {"cancelled","failed"} or cs=="expired":
        return await db.wave_payments.find_one_and_update({"payment_ref":ref,"status":"pending"},{"$set":{"status":"expired" if cs=="expired" else "failed","updated_at":now,"webhook_payload":dict(data)}},return_document=ReturnDocument.AFTER) or await db.wave_payments.find_one({"payment_ref":ref})
    return await db.wave_payments.find_one({"payment_ref":ref})
def verify_signature(secret:str,header:str,raw:bytes)->bool:
    if not secret: return False
    parts=dict(p.split("=",1) for p in header.split(",") if "=" in p); t=parts.get("t",""); sig=parts.get("v1","")
    if not t or not sig: return False
    try:
        if abs(time.time()-int(t))>300: return False
    except ValueError: return False
    expected=hmac.new(secret.encode(),t.encode()+raw,hashlib.sha256).hexdigest(); return hmac.compare_digest(expected,sig)
