"""Comptes clients et avis produits de la boutique en ligne.

Modèle retenu (benchmark Shopify, docs officielles consultées le 18/12/2026) :
connexion sans mot de passe par code e-mail à 6 chiffres, compte créé à la
première connexion réussie, historique de commandes et adresses enregistrées.
Les avis sont soumis par un client connecté, modérés par le commerçant avant
publication (sauf approbation automatique des achats vérifiés si le
commerçant l'active), avec badge « Achat vérifié » seulement quand une
commande livrée de ce client contient le produit.

Sécurité : codes et jetons de session stockés uniquement hachés (HMAC),
expiration courte des codes, nombre d'essais borné, renvoi espacé, une seule
session par jeton opaque révocable, aucune donnée personnelle dans les vues
publiques (ni e-mail, ni téléphone, ni adresse, ni identifiant de commande).
Un compte client est propre à une boutique : le même e-mail chez deux
commerçants donne deux comptes distincts, sans aucun partage entre boutiques.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Mapping, Optional
from ecommerce_payment import public_delivery

import ecommerce_denkma_customer

OTP_TTL = timedelta(minutes=10)
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN = timedelta(seconds=60)
OTP_MAX_PER_HOUR = 5
SESSION_TTL = timedelta(days=30)
MAX_ADDRESSES = 10
MAX_FAVORITES = 200
REVIEW_STATUSES = ("pending", "approved", "rejected")
# Une commande compte comme achat vérifié seulement une fois livrée.
VERIFIED_ORDER_STATUSES = ("delivered",)

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# Contenu refusé d'emblée dans un avis : liens et coordonnées personnelles.
_LINK_RE = re.compile(r"(https?://|www\.)", re.IGNORECASE)
_EMAIL_IN_TEXT_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
_PHONE_IN_TEXT_RE = re.compile(r"(?:\+?\d[\s.\-]?){8,}\d")


class CustomerAccountError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _now(value: Optional[datetime] = None) -> datetime:
    current = value or datetime.now(timezone.utc)
    return current if current.tzinfo else current.replace(tzinfo=timezone.utc)


def _iso(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        return _now(value).isoformat()
    return str(value) if value else None


def normalize_email(value: Any) -> str:
    email = str(value or "").strip().lower()
    if len(email) > 200 or not _EMAIL_RE.match(email):
        raise CustomerAccountError(422, "Indiquez une adresse e-mail valide.")
    return email


def settings_of(account_doc: Mapping[str, Any]) -> Dict[str, Any]:
    """Réglages commerçant ; activés par défaut, le commerçant peut couper."""
    raw = account_doc.get("ecommerce_customer_accounts")
    raw = raw if isinstance(raw, Mapping) else {}
    return {
        "enabled": raw.get("enabled") is not False,
        "reviews_enabled": raw.get("reviews_enabled") is not False,
        "reviews_require_verified": raw.get("reviews_require_verified") is True,
        "reviews_auto_approve_verified": raw.get("reviews_auto_approve_verified") is True,
    }


def normalize_settings(raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, Mapping) else {}
    return {
        "enabled": raw.get("enabled") is not False,
        "reviews_enabled": raw.get("reviews_enabled") is not False,
        "reviews_require_verified": raw.get("reviews_require_verified") is True,
        "reviews_auto_approve_verified": raw.get("reviews_auto_approve_verified") is True,
    }


def public_settings(account_doc: Mapping[str, Any]) -> Dict[str, Any]:
    settings = settings_of(account_doc)
    return {
        "enabled": settings["enabled"],
        "reviews_enabled": settings["enabled"] and settings["reviews_enabled"],
        "reviews_require_verified": settings["reviews_require_verified"],
    }


def _email_match(email: str) -> Dict[str, Any]:
    """Commandes anciennes parfois enregistrées avec des majuscules."""
    return {"$regex": f"^{re.escape(email)}$", "$options": "i"}


def display_name(name: Any, email: str = "") -> str:
    """Nom public d'un avis : prénom et initiale, jamais l'e-mail."""
    parts = [part for part in str(name or "").strip().split() if part]
    if not parts:
        return "Client de la boutique"
    if len(parts) == 1:
        return parts[0][:40]
    return f"{parts[0][:40]} {parts[-1][0].upper()}."


def clean_review_text(title: Any, body: Any) -> Dict[str, str]:
    clean_title = " ".join(str(title or "").split())[:120]
    clean_body = str(body or "").strip()[:1000]
    if len(clean_body) < 3:
        raise CustomerAccountError(422, "Écrivez votre avis avant de l'envoyer.")
    for text in (clean_title, clean_body):
        if _LINK_RE.search(text):
            raise CustomerAccountError(422, "Les liens ne sont pas autorisés dans un avis.")
        if _EMAIL_IN_TEXT_RE.search(text) or _PHONE_IN_TEXT_RE.search(text):
            raise CustomerAccountError(
                422, "Ne mettez pas vos coordonnées personnelles (e-mail, téléphone) dans un avis.")
    return {"title": clean_title, "body": clean_body}


def normalize_address(raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, Mapping) else {}

    def field(key: str, limit: int) -> str:
        return " ".join(str(raw.get(key) or "").split())[:limit]

    address = {
        "address_id": field("address_id", 80) or f"cadr_{uuid.uuid4().hex[:12]}",
        "label": field("label", 60),
        "name": field("name", 120),
        "phone": field("phone", 40),
        "street": field("street", 300),
        "city": field("city", 120),
        "postal_code": field("postal_code", 20),
        "country": (field("country", 2).upper() or ""),
        "is_default": raw.get("is_default") is True,
    }
    if not address["street"] and not address["city"]:
        raise CustomerAccountError(422, "Indiquez au moins la rue ou la ville de l'adresse.")
    return address


class CustomerAccountsService:
    def __init__(self, db: Any, *, secret: str):
        self.db = db
        self.secret = str(secret or "")

    # -- hachages ---------------------------------------------------------
    def _digest(self, purpose: str, value: str) -> str:
        return hmac.new(
            self.secret.encode("utf-8"),
            f"{purpose}:{value}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

    def _otp_digest(self, account_id: str, email: str, code: str) -> str:
        return self._digest("customer-otp", f"{account_id}:{email}:{code}")

    # -- index ------------------------------------------------------------
    async def ensure_indexes(self) -> None:
        await self.db.ecommerce_customer_accounts.create_index(
            [("account_id", 1), ("email", 1)], unique=True)
        await self.db.ecommerce_customer_accounts.create_index("customer_account_id", unique=True)
        await self.db.ecommerce_customer_otps.create_index(
            [("account_id", 1), ("email", 1), ("created_at", -1)])
        await self.db.ecommerce_customer_otps.create_index("expires_at", expireAfterSeconds=0)
        await self.db.ecommerce_customer_sessions.create_index("token_hash", unique=True)
        await self.db.ecommerce_customer_sessions.create_index("expires_at", expireAfterSeconds=0)
        await self.db.ecommerce_product_reviews.create_index("review_id", unique=True)
        await self.db.ecommerce_product_reviews.create_index(
            [("account_id", 1), ("product_id", 1), ("status", 1), ("created_at", -1)])
        await self.db.ecommerce_product_reviews.create_index(
            [("account_id", 1), ("customer_account_id", 1), ("product_id", 1)], unique=True)
        await self.db.ecommerce_orders.create_index(
            [("account_id", 1), ("customer_email", 1), ("created_at", -1)])

    # -- connexion par code ------------------------------------------------
    async def request_code(self, account_doc: Mapping[str, Any], email: Any,
                           *, now: Optional[datetime] = None) -> Optional[str]:
        """Prépare un code ; renvoie le code à envoyer, ou None si l'envoi doit
        être tu (délai de renvoi ou plafond horaire) pour ne rien révéler."""
        settings = settings_of(account_doc)
        if not settings["enabled"]:
            raise CustomerAccountError(403, "Les comptes clients sont désactivés sur cette boutique.")
        clean_email = normalize_email(email)
        current = _now(now)
        account_id = str(account_doc.get("account_id") or "")
        recent = await self.db.ecommerce_customer_otps.find(
            {"account_id": account_id, "email": clean_email,
             "created_at": {"$gte": current - timedelta(hours=1)}},
            {"_id": 0},
        ).sort("created_at", -1).to_list(OTP_MAX_PER_HOUR + 1)
        if len(recent) >= OTP_MAX_PER_HOUR:
            return None
        if recent:
            last = recent[0].get("created_at")
            if isinstance(last, datetime) and _now(last) > current - OTP_RESEND_COOLDOWN:
                return None
        code = f"{secrets.randbelow(1_000_000):06d}"
        await self.db.ecommerce_customer_otps.insert_one({
            "otp_id": f"cotp_{uuid.uuid4().hex[:12]}",
            "account_id": account_id,
            "email": clean_email,
            "code_digest": self._otp_digest(account_id, clean_email, code),
            "attempts": 0,
            "consumed_at": None,
            "created_at": current,
            "expires_at": current + OTP_TTL,
        })
        return code

    async def verify_code(self, account_doc: Mapping[str, Any], email: Any, code: Any,
                          *, name: Any = None, now: Optional[datetime] = None) -> Dict[str, Any]:
        settings = settings_of(account_doc)
        if not settings["enabled"]:
            raise CustomerAccountError(403, "Les comptes clients sont désactivés sur cette boutique.")
        clean_email = normalize_email(email)
        clean_code = str(code or "").strip()
        current = _now(now)
        account_id = str(account_doc.get("account_id") or "")
        invalid = CustomerAccountError(401, "Code incorrect ou expiré. Demandez un nouveau code.")
        if not re.fullmatch(r"\d{6}", clean_code):
            raise invalid
        otp = await self.db.ecommerce_customer_otps.find_one(
            {"account_id": account_id, "email": clean_email, "consumed_at": None},
            {"_id": 0},
        )
        # Le plus récent non consommé : la collection de test et Mongo trient
        # pareil via la requête ci-dessous quand plusieurs codes coexistent.
        candidates = await self.db.ecommerce_customer_otps.find(
            {"account_id": account_id, "email": clean_email, "consumed_at": None},
            {"_id": 0},
        ).sort("created_at", -1).to_list(5)
        otp = candidates[0] if candidates else otp
        if not otp:
            raise invalid
        expires_at = otp.get("expires_at")
        if not isinstance(expires_at, datetime) or _now(expires_at) <= current:
            raise invalid
        if int(otp.get("attempts") or 0) >= OTP_MAX_ATTEMPTS:
            raise invalid
        expected = str(otp.get("code_digest") or "")
        if not hmac.compare_digest(expected, self._otp_digest(account_id, clean_email, clean_code)):
            await self.db.ecommerce_customer_otps.update_one(
                {"otp_id": otp.get("otp_id")},
                {"$set": {"attempts": int(otp.get("attempts") or 0) + 1}},
            )
            raise invalid
        await self.db.ecommerce_customer_otps.update_many(
            {"account_id": account_id, "email": clean_email, "consumed_at": None},
            {"$set": {"consumed_at": current}},
        )
        customer = await self._get_or_create_customer(account_doc, clean_email, name=name, now=current)
        token = await self._create_session(customer, now=current)
        return {"token": token, "customer": self.customer_view(customer)}

    async def _get_or_create_customer(self, account_doc: Mapping[str, Any], email: str,
                                      *, name: Any = None, now: datetime) -> Dict[str, Any]:
        account_id = str(account_doc.get("account_id") or "")
        existing = await self.db.ecommerce_customer_accounts.find_one(
            {"account_id": account_id, "email": email}, {"_id": 0})
        clean_name = " ".join(str(name or "").split())[:120]
        if existing:
            updates: Dict[str, Any] = {"last_login_at": now, "updated_at": now}
            if clean_name and not existing.get("name"):
                updates["name"] = clean_name
            await self.db.ecommerce_customer_accounts.update_one(
                {"customer_account_id": existing["customer_account_id"]}, {"$set": updates})
            return {**existing, **updates}
        # Première connexion : le compte est créé, comme chez Shopify. Le nom
        # est repris de la dernière commande avec cet e-mail si elle existe.
        if not clean_name:
            order = await self.db.ecommerce_orders.find_one(
                {"account_id": account_id, "customer_email": _email_match(email)}, {"_id": 0})
            clean_name = " ".join(str((order or {}).get("customer_name") or "").split())[:120]
        customer = {
            "customer_account_id": f"ccust_{uuid.uuid4().hex[:16]}",
            "account_id": account_id,
            "owner_id": account_doc.get("owner_user_id"),
            "site_slug": account_doc.get("ecommerce_slug"),
            "email": email,
            "name": clean_name,
            "phone": "",
            "addresses": [],
            "favorites": [],
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        }
        await self.db.ecommerce_customer_accounts.insert_one(dict(customer))
        return customer

    async def _create_session(self, customer: Mapping[str, Any], *, now: datetime) -> str:
        token = f"ccsess_{secrets.token_urlsafe(32)}"
        await self.db.ecommerce_customer_sessions.insert_one({
            "token_hash": self._digest("customer-session", token),
            "customer_account_id": customer.get("customer_account_id"),
            "account_id": customer.get("account_id"),
            "created_at": now,
            "expires_at": now + SESSION_TTL,
            "revoked_at": None,
        })
        return token

    async def authenticate(self, account_doc: Mapping[str, Any], token: Any,
                           *, now: Optional[datetime] = None) -> Dict[str, Any]:
        current = _now(now)
        raw = token.strip() if isinstance(token, str) else ""
        if raw.lower().startswith("bearer "):
            raw = raw[7:].strip()
        unauthorized = CustomerAccountError(401, "Connectez-vous à votre compte client pour continuer.")
        if not raw:
            raise unauthorized
        session = await self.db.ecommerce_customer_sessions.find_one(
            {"token_hash": self._digest("customer-session", raw)}, {"_id": 0})
        if not session or session.get("revoked_at"):
            raise unauthorized
        expires_at = session.get("expires_at")
        if not isinstance(expires_at, datetime) or _now(expires_at) <= current:
            raise unauthorized
        # Le jeton ne vaut que pour la boutique qui l'a émis.
        if session.get("account_id") != account_doc.get("account_id"):
            raise unauthorized
        customer = await self.db.ecommerce_customer_accounts.find_one(
            {"customer_account_id": session.get("customer_account_id")}, {"_id": 0})
        if not customer or customer.get("account_id") != account_doc.get("account_id"):
            raise unauthorized
        return customer

    async def logout(self, token: Any, *, now: Optional[datetime] = None) -> None:
        raw = token.strip() if isinstance(token, str) else ""
        if raw.lower().startswith("bearer "):
            raw = raw[7:].strip()
        if raw:
            await self.db.ecommerce_customer_sessions.update_one(
                {"token_hash": self._digest("customer-session", raw)},
                {"$set": {"revoked_at": _now(now)}},
            )

    # -- vues --------------------------------------------------------------
    def customer_view(self, customer: Mapping[str, Any]) -> Dict[str, Any]:
        return {
            "customer_account_id": customer.get("customer_account_id"),
            "email": customer.get("email"),
            "name": customer.get("name") or "",
            "phone": customer.get("phone") or "",
            "addresses": list(customer.get("addresses") or []),
            "favorites": list(customer.get("favorites") or []),
            "created_at": _iso(customer.get("created_at")),
        }

    async def update_profile(self, customer: Mapping[str, Any], *, name: Any = None,
                             phone: Any = None, now: Optional[datetime] = None) -> Dict[str, Any]:
        updates: Dict[str, Any] = {"updated_at": _now(now)}
        if name is not None:
            updates["name"] = " ".join(str(name).split())[:120]
        if phone is not None:
            updates["phone"] = " ".join(str(phone).split())[:40]
        await self.db.ecommerce_customer_accounts.update_one(
            {"customer_account_id": customer.get("customer_account_id")}, {"$set": updates})
        return self.customer_view({**customer, **updates})

    async def save_address(self, customer: Mapping[str, Any], raw: Any,
                           *, now: Optional[datetime] = None) -> Dict[str, Any]:
        address = normalize_address(raw)
        addresses = [dict(item) for item in (customer.get("addresses") or [])]
        existing_ids = {item.get("address_id") for item in addresses}
        if address["address_id"] not in existing_ids and len(addresses) >= MAX_ADDRESSES:
            raise CustomerAccountError(422, f"{MAX_ADDRESSES} adresses au maximum.")
        if address["is_default"] or not addresses:
            for item in addresses:
                item["is_default"] = False
            address["is_default"] = True
        addresses = [item for item in addresses if item.get("address_id") != address["address_id"]]
        addresses.append(address)
        await self.db.ecommerce_customer_accounts.update_one(
            {"customer_account_id": customer.get("customer_account_id")},
            {"$set": {"addresses": addresses, "updated_at": _now(now)}},
        )
        return self.customer_view({**customer, "addresses": addresses})

    async def delete_address(self, customer: Mapping[str, Any], address_id: str,
                             *, now: Optional[datetime] = None) -> Dict[str, Any]:
        addresses = [dict(item) for item in (customer.get("addresses") or [])
                     if item.get("address_id") != address_id]
        if addresses and not any(item.get("is_default") for item in addresses):
            addresses[0]["is_default"] = True
        await self.db.ecommerce_customer_accounts.update_one(
            {"customer_account_id": customer.get("customer_account_id")},
            {"$set": {"addresses": addresses, "updated_at": _now(now)}},
        )
        return self.customer_view({**customer, "addresses": addresses})

    async def set_favorite(self, customer: Mapping[str, Any], product_id: str, favorite: bool,
                           *, now: Optional[datetime] = None) -> Dict[str, Any]:
        clean_id = str(product_id or "").strip()[:80]
        if not clean_id:
            raise CustomerAccountError(422, "Produit introuvable.")
        favorites = [str(item) for item in (customer.get("favorites") or [])]
        if favorite and clean_id not in favorites:
            if len(favorites) >= MAX_FAVORITES:
                raise CustomerAccountError(422, f"{MAX_FAVORITES} favoris au maximum.")
            favorites.append(clean_id)
        elif not favorite:
            favorites = [item for item in favorites if item != clean_id]
        await self.db.ecommerce_customer_accounts.update_one(
            {"customer_account_id": customer.get("customer_account_id")},
            {"$set": {"favorites": favorites, "updated_at": _now(now)}},
        )
        return self.customer_view({**customer, "favorites": favorites})

    async def merge_favorites(self, customer: Mapping[str, Any], product_ids: Any,
                              *, now: Optional[datetime] = None) -> Dict[str, Any]:
        """Reprend les favoris gardés sur l'appareil avant la connexion."""
        favorites = [str(item) for item in (customer.get("favorites") or [])]
        incoming = product_ids if isinstance(product_ids, list) else []
        for item in incoming[:MAX_FAVORITES]:
            clean_id = str(item or "").strip()[:80]
            if clean_id and clean_id not in favorites and len(favorites) < MAX_FAVORITES:
                favorites.append(clean_id)
        await self.db.ecommerce_customer_accounts.update_one(
            {"customer_account_id": customer.get("customer_account_id")},
            {"$set": {"favorites": favorites, "updated_at": _now(now)}},
        )
        return self.customer_view({**customer, "favorites": favorites})

    # -- commandes du client ------------------------------------------------
    async def customer_orders(self, account_doc: Mapping[str, Any],
                              customer: Mapping[str, Any], *, limit: int = 50) -> List[Dict[str, Any]]:
        """Commandes rattachées au compte ou passées avec le même e-mail.

        L'e-mail a été prouvé par le code : l'historique antérieur à la
        création du compte est donc visible, comme chez Shopify.
        """
        account_id = account_doc.get("account_id")
        email = str(customer.get("email") or "").strip().lower()
        orders = await self.db.ecommerce_orders.find(
            {"account_id": account_id,
             "$or": [{"customer_account_id": customer.get("customer_account_id")},
                     {"customer_email": _email_match(email)}]},
            {"_id": 0},
        ).sort("created_at", -1).to_list(max(1, min(limit, 100)))
        return [self.order_view(order) for order in orders]

    @staticmethod
    def order_view(order: Mapping[str, Any]) -> Dict[str, Any]:
        payment = order.get("payment") if isinstance(order.get("payment"), Mapping) else {}
        view = {
            "order_id": order.get("order_id"),
            "order_number": order.get("order_number"),
            "status": order.get("status"),
            "created_at": _iso(order.get("created_at")),
            "currency": order.get("currency"),
            "total_amount": order.get("total_amount"),
            "amount_due": order.get("amount_due"),
            "delivery_fee": order.get("delivery_fee") or 0,
            "discount_amount": order.get("discount_amount") or 0,
            "payment_status": payment.get("status"),
            "payment_method": payment.get("method"),
            "delivery": public_delivery(order),
            "items": [
                {
                    "product_id": item.get("product_id"),
                    "product_name": item.get("product_name") or item.get("name"),
                    "variant_name": item.get("variant_name"),
                    "quantity": item.get("quantity"),
                    "unit_price": item.get("unit_price"),
                    "total": item.get("total"),
                }
                for item in (order.get("items") or []) if isinstance(item, Mapping)
            ],
        }
        # Suivi Denkma assaini, comme sur la page commande sans compte ; hors
        # livraison Denkma, le suivi déjà présent est conservé.
        view["delivery"] = (
            ecommerce_denkma_customer.public_tracking(order) or view.get("delivery"))
        return view

    async def delete_account(self, customer: Mapping[str, Any]) -> None:
        """Effacement demandé par le client : compte, sessions et avis."""
        customer_id = customer.get("customer_account_id")
        await self.db.ecommerce_product_reviews.delete_many({"customer_account_id": customer_id})
        await self.db.ecommerce_customer_sessions.delete_many({"customer_account_id": customer_id})
        await self.db.ecommerce_customer_accounts.delete_one({"customer_account_id": customer_id})

    # -- avis ---------------------------------------------------------------
    async def verified_purchase(self, account_doc: Mapping[str, Any],
                                customer: Mapping[str, Any], product_id: str) -> Optional[str]:
        account_id = account_doc.get("account_id")
        email = str(customer.get("email") or "").strip().lower()
        orders = await self.db.ecommerce_orders.find(
            {"account_id": account_id, "status": {"$in": list(VERIFIED_ORDER_STATUSES)},
             "$or": [{"customer_account_id": customer.get("customer_account_id")},
                     {"customer_email": _email_match(email)}]},
            {"_id": 0},
        ).to_list(200)
        for order in orders:
            for item in order.get("items") or []:
                if isinstance(item, Mapping) and str(item.get("product_id")) == str(product_id):
                    return str(order.get("order_id") or "") or None
        return None

    async def submit_review(self, account_doc: Mapping[str, Any], customer: Mapping[str, Any],
                            *, product_id: str, product_name: str, rating: Any,
                            title: Any, body: Any,
                            now: Optional[datetime] = None) -> Dict[str, Any]:
        settings = settings_of(account_doc)
        if not settings["enabled"] or not settings["reviews_enabled"]:
            raise CustomerAccountError(403, "Les avis sont désactivés sur cette boutique.")
        try:
            clean_rating = int(rating)
        except (TypeError, ValueError):
            raise CustomerAccountError(422, "Choisissez une note de 1 à 5 étoiles.")
        if clean_rating < 1 or clean_rating > 5:
            raise CustomerAccountError(422, "Choisissez une note de 1 à 5 étoiles.")
        text = clean_review_text(title, body)
        order_id = await self.verified_purchase(account_doc, customer, product_id)
        verified = order_id is not None
        if settings["reviews_require_verified"] and not verified:
            raise CustomerAccountError(
                403, "Seuls les clients ayant reçu ce produit peuvent laisser un avis sur cette boutique.")
        current = _now(now)
        status = "approved" if verified and settings["reviews_auto_approve_verified"] else "pending"
        account_id = account_doc.get("account_id")
        existing = await self.db.ecommerce_product_reviews.find_one(
            {"account_id": account_id,
             "customer_account_id": customer.get("customer_account_id"),
             "product_id": product_id},
            {"_id": 0},
        )
        # Un avis par client et par produit : renvoyer modifie l'avis et le
        # remet en modération, sauf approbation automatique d'un achat vérifié.
        doc = {
            "review_id": (existing or {}).get("review_id") or f"crev_{uuid.uuid4().hex[:16]}",
            "account_id": account_id,
            "owner_id": account_doc.get("owner_user_id"),
            "site_slug": account_doc.get("ecommerce_slug"),
            "product_id": product_id,
            "product_name": str(product_name or "")[:200],
            "customer_account_id": customer.get("customer_account_id"),
            "author_name": display_name(customer.get("name"), str(customer.get("email") or "")),
            "rating": clean_rating,
            "title": text["title"],
            "body": text["body"],
            "status": status,
            "verified_purchase": verified,
            "order_id": order_id,
            "merchant_reply": None,
            "merchant_reply_at": None,
            "created_at": (existing or {}).get("created_at") or current,
            "updated_at": current,
            "moderated_at": current if status == "approved" else None,
            "moderated_by": "auto_verified" if status == "approved" else None,
        }
        if existing:
            await self.db.ecommerce_product_reviews.update_one(
                {"review_id": doc["review_id"]}, {"$set": doc})
        else:
            await self.db.ecommerce_product_reviews.insert_one(dict(doc))
        return self.own_review_view(doc)

    @staticmethod
    def public_review_view(review: Mapping[str, Any]) -> Dict[str, Any]:
        return {
            "review_id": review.get("review_id"),
            "product_id": review.get("product_id"),
            "author_name": review.get("author_name") or "Client de la boutique",
            "rating": review.get("rating"),
            "title": review.get("title") or "",
            "body": review.get("body") or "",
            "verified_purchase": review.get("verified_purchase") is True,
            "merchant_reply": review.get("merchant_reply"),
            "merchant_reply_at": _iso(review.get("merchant_reply_at")),
            "created_at": _iso(review.get("created_at")),
        }

    @staticmethod
    def own_review_view(review: Mapping[str, Any]) -> Dict[str, Any]:
        return {
            **CustomerAccountsService.public_review_view(review),
            "product_name": review.get("product_name"),
            "status": review.get("status"),
            "updated_at": _iso(review.get("updated_at")),
        }

    @staticmethod
    def merchant_review_view(review: Mapping[str, Any]) -> Dict[str, Any]:
        # Le commerçant voit l'avis et le produit, pas l'e-mail du client.
        return CustomerAccountsService.own_review_view(review)

    async def product_reviews(self, account_doc: Mapping[str, Any], product_id: str,
                              *, limit: int = 50) -> Dict[str, Any]:
        reviews = await self.db.ecommerce_product_reviews.find(
            {"account_id": account_doc.get("account_id"), "product_id": product_id,
             "status": "approved"},
            {"_id": 0},
        ).sort("created_at", -1).to_list(max(1, min(limit, 100)))
        return {
            "summary": self.summarize(reviews),
            "reviews": [self.public_review_view(review) for review in reviews],
        }

    @staticmethod
    def summarize(reviews: List[Mapping[str, Any]]) -> Dict[str, Any]:
        ratings = [int(review.get("rating") or 0) for review in reviews
                   if 1 <= int(review.get("rating") or 0) <= 5]
        if not ratings:
            return {"count": 0, "average": None,
                    "distribution": {str(star): 0 for star in range(1, 6)}}
        return {
            "count": len(ratings),
            "average": round(sum(ratings) / len(ratings), 1),
            "distribution": {str(star): ratings.count(star) for star in range(1, 6)},
        }

    async def rating_summaries(self, account_doc: Mapping[str, Any]) -> Dict[str, Dict[str, Any]]:
        reviews = await self.db.ecommerce_product_reviews.find(
            {"account_id": account_doc.get("account_id"), "status": "approved"},
            {"_id": 0, "product_id": 1, "rating": 1},
        ).to_list(5000)
        grouped: Dict[str, List[Mapping[str, Any]]] = {}
        for review in reviews:
            grouped.setdefault(str(review.get("product_id")), []).append(review)
        return {product_id: {"count": summary["count"], "average": summary["average"]}
                for product_id, summary in
                ((pid, self.summarize(items)) for pid, items in grouped.items())}

    async def own_reviews(self, account_doc: Mapping[str, Any],
                          customer: Mapping[str, Any]) -> List[Dict[str, Any]]:
        reviews = await self.db.ecommerce_product_reviews.find(
            {"account_id": account_doc.get("account_id"),
             "customer_account_id": customer.get("customer_account_id")},
            {"_id": 0},
        ).sort("created_at", -1).to_list(100)
        return [self.own_review_view(review) for review in reviews]

    async def merchant_reviews(self, account_doc: Mapping[str, Any],
                               *, status: Optional[str] = None,
                               limit: int = 100) -> Dict[str, Any]:
        query: Dict[str, Any] = {"account_id": account_doc.get("account_id")}
        if status in REVIEW_STATUSES:
            query["status"] = status
        reviews = await self.db.ecommerce_product_reviews.find(query, {"_id": 0}) \
            .sort("created_at", -1).to_list(max(1, min(limit, 200)))
        all_reviews = await self.db.ecommerce_product_reviews.find(
            {"account_id": account_doc.get("account_id")}, {"_id": 0, "status": 1, "rating": 1},
        ).to_list(5000)
        counts = {name: 0 for name in REVIEW_STATUSES}
        for review in all_reviews:
            if review.get("status") in counts:
                counts[review["status"]] += 1
        approved = [review for review in all_reviews if review.get("status") == "approved"]
        customers = await self.db.ecommerce_customer_accounts.count_documents(
            {"account_id": account_doc.get("account_id")})
        return {
            "settings": settings_of(account_doc),
            "counts": counts,
            "summary": self.summarize(approved),
            "customer_accounts": customers,
            "reviews": [self.merchant_review_view(review) for review in reviews],
        }

    async def moderate_review(self, account_doc: Mapping[str, Any], review_id: str,
                              *, status: Optional[str] = None, reply: Any = None,
                              actor_id: Optional[str] = None,
                              now: Optional[datetime] = None) -> Dict[str, Any]:
        review = await self.db.ecommerce_product_reviews.find_one(
            {"review_id": review_id, "account_id": account_doc.get("account_id")}, {"_id": 0})
        if not review:
            raise CustomerAccountError(404, "Avis introuvable.")
        current = _now(now)
        updates: Dict[str, Any] = {"updated_at": current}
        if status is not None:
            if status not in REVIEW_STATUSES:
                raise CustomerAccountError(422, "Statut d'avis invalide.")
            updates.update({"status": status, "moderated_at": current, "moderated_by": actor_id})
        if reply is not None:
            clean_reply = str(reply).strip()[:1000]
            if clean_reply and (_LINK_RE.search(clean_reply)
                                 or _EMAIL_IN_TEXT_RE.search(clean_reply)
                                 or _PHONE_IN_TEXT_RE.search(clean_reply)):
                raise CustomerAccountError(
                    422, "La réponse ne doit contenir ni lien ni coordonnées personnelles.")
            updates.update({
                "merchant_reply": clean_reply or None,
                "merchant_reply_at": current if clean_reply else None,
            })
        await self.db.ecommerce_product_reviews.update_one(
            {"review_id": review_id}, {"$set": updates})
        return self.merchant_review_view({**review, **updates})
