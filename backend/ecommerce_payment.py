"""Paiement des commandes en ligne.

Le client paie le commerçant, une seule fois, le total de sa commande (articles et livraison).
Stockman ne reçoit et ne détient jamais cet argent : il affiche le compte Wave ou Orange Money
du commerçant, puis suit l'état du paiement.

    awaiting  -> le client n'a pas encore payé
    declared  -> le client dit avoir payé ; le commerçant vérifie sur son compte
    paid      -> le commerçant a confirmé avoir reçu le paiement

Seul le passage à « paid » dépend de la source de confirmation : aujourd'hui le geste
« Paiement reçu » du commerçant, plus tard une confirmation automatique de l'opérateur. Le reste du
parcours (commande, réservation du transport, « Prête ») ne change pas.
"""

import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Mapping, Optional
from urllib.parse import urlsplit

from pymongo import ReturnDocument

import ecommerce_denkma_customer
import mobile_money_platform

WAVE = "wave"
ORANGE_MONEY = "orange_money"
ON_DELIVERY = "on_delivery"
STRIPE = "stripe"
OTHER = "other"  # commande passée sans choix de paiement (boutique sans compte mobile, ancienne commande)

# Comptes de paiement mobile qu'un commerçant peut afficher, dans l'ordre proposé au client.
WALLETS: Dict[str, str] = {WAVE: "Wave", ORANGE_MONEY: "Orange Money"}

AWAITING = "awaiting"
DECLARED = "declared"
PAID = "paid"

CLOSED_WITHOUT_SALE = ("cancelled", "rejected")


class PaymentError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def wallet_phone(value: Optional[str]) -> Optional[str]:
    """Numéro du compte de paiement mobile au format international, sinon None."""
    raw = (value or "").strip()
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return None
    if raw.startswith("+"):
        number = digits
    elif digits.startswith("00"):
        number = digits[2:]
    elif len(digits) == 9 and digits.startswith("7"):
        number = "221" + digits
    else:
        number = digits
    if number.startswith("221"):
        return "+" + number if len(number) == 12 and number[3] == "7" else None
    # Autres pays : numéro international complet, saisi avec son indicatif.
    if (raw.startswith("+") or digits.startswith("00")) and 10 <= len(number) <= 15:
        return "+" + number
    return None


def wave_link(value: Optional[str]) -> Optional[str]:
    """Lien de paiement Wave du commerçant : uniquement une adresse https du domaine wave.com."""
    raw = (value or "").strip()
    if not raw:
        return None
    parts = urlsplit(raw)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or not (host == "wave.com" or host.endswith(".wave.com")):
        raise PaymentError(422, "wave_link_invalid", "Le lien de paiement doit être un lien Wave, qui commence par https:// et se termine par wave.com.")
    if len(raw) > 300:
        raise PaymentError(422, "wave_link_invalid", "Ce lien de paiement Wave est trop long.")
    return raw


def merchant_code(value: Optional[str]) -> Optional[str]:
    """Code marchand Orange Money Sénégal du commerçant : exactement 6 chiffres."""
    raw = re.sub(r"\s+", "", value or "")
    if not raw:
        return None
    if not re.fullmatch(r"\d{6}", raw):
        raise PaymentError(422, "orange_money_merchant_code_invalid", "Le code marchand Orange Money doit contenir exactement 6 chiffres.")
    return raw


def wallet_platform_enabled(wallet: str) -> bool:
    """Interrupteur admin du moyen ; ouvert par défaut."""
    return mobile_money_platform.enabled(wallet)


def mobile_money_offered(account: Mapping[str, Any], wallet: Optional[str] = None) -> bool:
    """Wave et Orange Money sont proposés aux commerces du Sénégal, en XOF, seulement si
    l'admin Stockman n'a pas coupé le moyen. Ailleurs, la boutique en ligne fonctionne
    sans eux : le client lit les consignes de paiement écrites par le commerçant.
    Un compte sans pays ni devise est un compte sénégalais d'origine."""
    if not (str(account.get("country_code") or "SN").upper() == "SN" and str(account.get("currency") or "XOF").upper() == "XOF"):
        return False
    if wallet is not None:
        return wallet_platform_enabled(wallet)
    return any(wallet_platform_enabled(item) for item in WALLETS)


def stripe_connect_platform_enabled() -> bool:
    """Interrupteur serveur du pilote Stripe Connect ; fermé par défaut."""
    return os.environ.get("STRIPE_CONNECT_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


# Pays de la zone euro ouverts au paiement en ligne Stripe Connect (décision du 17 décembre 2026).
EUROZONE_COUNTRIES = frozenset({
    "DE", "AT", "BE", "BG", "CY", "HR", "ES", "EE", "FI", "FR", "GR",
    "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI",
})


def stripe_eligible(account: Mapping[str, Any]) -> bool:
    """Pays de la zone euro et devise euro, sans préjuger de la configuration du commerçant."""
    return (
        str(account.get("country_code") or "").upper() in EUROZONE_COUNTRIES
        and str(account.get("currency") or "").upper() == "EUR"
    )


# Alias historique : le paiement Stripe ne se limite plus à la carte.
stripe_card_eligible = stripe_eligible


# --- Mode pilote Stripe test ---------------------------------------------------
# Interrupteur global fermé, la boutique test autorisée depuis l'admin (fiche du
# compte, marque `ecommerce_stripe_test_pilot_allowed`) peut quand même connecter
# Stripe Connect en mode test uniquement, pour valider inscription, Checkout,
# webhook et remboursement sans ouvrir Stripe aux commerçants ni encaisser un
# vrai paiement. La clé test serveur est distincte de la clé réelle et le
# serveur refuse toute clé réelle pour le pilote (voir stripe_connect_service).


def stripe_test_pilot_allowed(account: Mapping[str, Any]) -> bool:
    """Boutique autorisée pilote Stripe test depuis l'admin (fiche du compte)."""
    return account.get("ecommerce_stripe_test_pilot_allowed") is True


def stripe_test_pilot(account: Mapping[str, Any]) -> bool:
    """Ce compte peut utiliser Stripe en mode test malgré l'interrupteur fermé."""
    return bool(
        stripe_eligible(account)
        and not stripe_connect_platform_enabled()
        and stripe_test_pilot_allowed(account)
    )


def stripe_offered(account: Mapping[str, Any]) -> bool:
    """Paiement en ligne proposé seulement si la plateforme est ouverte et si le propriétaire a activé
    un compte Stripe dont l'encaissement est actif. Les booléens miroirs ne contiennent aucun
    identifiant Stripe. Les moyens précis (carte, portefeuilles, Bancontact, iDEAL…) sont ceux que
    le commerçant a activés dans sa configuration Stripe : Stripe les affiche lui-même au client.

    Exception pilote : boutique autorisée depuis l'admin et compte Stripe de test
    connecté (miroir `ecommerce_stripe_livemode` à False) : le paiement de test
    est proposé sur sa seule vitrine, aucun vrai paiement n'est possible. Un
    compte de test ne devient jamais proposable en réel à l'ouverture globale :
    il faudra reconnecter un compte réel."""
    if not (
        stripe_eligible(account)
        and account.get("ecommerce_stripe_enabled") is True
        and account.get("ecommerce_stripe_charges_enabled") is True
    ):
        return False
    livemode = account.get("ecommerce_stripe_livemode")
    if stripe_connect_platform_enabled():
        # Miroir absent (compte connecté avant le pilote) : comportement historique.
        return livemode is not False
    return bool(stripe_test_pilot_allowed(account) and livemode is False)


# Alias historique, même règle que stripe_offered.
stripe_card_offered = stripe_offered


# Moyen de paiement de la vente enregistrée à la livraison, selon celui de la commande en ligne.
# Tout paiement en ligne Stripe (carte, portefeuille, Bancontact, prélèvement…) reste classé dans
# la rubrique « card » de la comptabilité des ventes ; le moyen précis est dans payment.method_type.
SALE_METHODS: Dict[str, str] = {WAVE: "mobile_money", ORANGE_MONEY: "mobile_money", ON_DELIVERY: "cash", OTHER: "cash", STRIPE: "card"}


def sale_payment_method(order: Mapping[str, Any]) -> str:
    payment = order.get("payment") if isinstance(order.get("payment"), dict) else {}
    return SALE_METHODS.get(str(payment.get("method") or ""), str(order.get("payment_method") or "cash"))


def settled(order: Mapping[str, Any]) -> bool:
    """Le commerçant a confirmé le paiement. Une commande d'avant le suivi du paiement n'a pas d'état :
    sa validation valait confirmation."""
    payment = order.get("payment")
    return not isinstance(payment, dict) or payment.get("status") == PAID


def wallet_label(method: Optional[str]) -> Optional[str]:
    return WALLETS.get(method or "")


def settings_updates(data: Mapping[str, Any], account: Optional[Mapping[str, Any]] = None) -> Dict[str, Any]:
    """Champs du compte à enregistrer à partir du réglage « Paiement » ; seuls les champs fournis changent."""
    updates: Dict[str, Any] = {}
    if account is not None and not mobile_money_offered(account) and (
        any(str(data.get(f"{wallet}_phone") or "").strip() for wallet in WALLETS)
        or str(data.get("orange_money_merchant_code") or "").strip()
    ):
        raise PaymentError(422, "mobile_money_unavailable", "Wave et Orange Money sont proposés aux boutiques du Sénégal. Écrivez vos consignes de paiement dans le champ prévu.")
    for wallet, label in WALLETS.items():
        if not wallet_platform_enabled(wallet):
            # Moyen coupé par l'admin : aucun numéro ni lien ne peut être créé ou
            # modifié, et la configuration déjà enregistrée est conservée telle
            # quelle pour le jour de la réouverture.
            continue
        if data.get(f"{wallet}_phone") is not None:
            raw = str(data[f"{wallet}_phone"]).strip()
            phone = wallet_phone(raw)
            if raw and not phone:
                raise PaymentError(422, "wallet_phone_invalid", f"Ce numéro {label} n'est pas reconnu. Saisissez-le comme dans {label}, par exemple 77 123 45 67.")
            updates[f"ecommerce_{wallet}_phone"] = phone
        if data.get(f"{wallet}_name") is not None:
            updates[f"ecommerce_{wallet}_name"] = str(data[f"{wallet}_name"]).strip()[:80] or None
    if data.get("wave_link") is not None and wallet_platform_enabled(WAVE):
        updates["ecommerce_wave_link"] = wave_link(str(data["wave_link"]))
    if data.get("orange_money_merchant_code") is not None and wallet_platform_enabled(ORANGE_MONEY):
        updates["ecommerce_orange_money_merchant_code"] = merchant_code(str(data["orange_money_merchant_code"]))
    if data.get("pay_on_delivery") is not None:
        updates["ecommerce_pay_on_delivery"] = bool(data["pay_on_delivery"])
    return updates


SETTINGS_FIELDS = frozenset({*(f"{wallet}_{part}" for wallet in WALLETS for part in ("phone", "name")), "wave_link", "orange_money_merchant_code", "pay_on_delivery"})


def settings_view(account: Mapping[str, Any]) -> Dict[str, Any]:
    """Réglage tel que le commerçant le voit et le modifie."""
    view: Dict[str, Any] = {}
    for wallet in WALLETS:
        platform_on = wallet_platform_enabled(wallet)
        view[f"{wallet}_platform_enabled"] = platform_on
        # Coupé par l'admin : aucun numéro, nom ni lien ne ressort, même en réglages.
        view[f"{wallet}_phone"] = account.get(f"ecommerce_{wallet}_phone") if platform_on else None
        view[f"{wallet}_name"] = account.get(f"ecommerce_{wallet}_name") if platform_on else None
    view["wave_link"] = account.get("ecommerce_wave_link") if wallet_platform_enabled(WAVE) else None
    view["orange_money_merchant_code"] = (
        account.get("ecommerce_orange_money_merchant_code") if wallet_platform_enabled(ORANGE_MONEY) else None
    )
    # Seulement si le commerçant l'a activé : aucun moyen n'est proposé à sa place.
    view["pay_on_delivery"] = account.get("ecommerce_pay_on_delivery") is True
    # Faux : l'écran de réglage ne montre pas les comptes Wave et Orange Money.
    view["mobile_money_available"] = mobile_money_offered(account)
    view["stripe_connect_eligible"] = stripe_eligible(account)
    view["stripe_platform_enabled"] = stripe_connect_platform_enabled()
    view["stripe_test_pilot"] = stripe_test_pilot(account)
    view["stripe_available"] = stripe_offered(account)
    # Frais Stripe chiffrés seulement là où ils sont vérifiés : tarifs publics
    # Stripe France (stripe.com/fr/payments/pricing, relevés le 20/12/2026).
    # Ailleurs, aucun chiffre deviné : l'écran renvoie aux tarifs du compte.
    if str(account.get("country_code") or "").upper() == "FR" and stripe_eligible(account):
        view["stripe_fees"] = {
            "country": "FR",
            "source_url": "https://stripe.com/fr/payments/pricing",
            "checked_at": "2026-12-20",
            "lines": [
                {"label": "Carte standard de l'Espace économique européen", "fee": "1,5 % + 0,25 € par paiement réussi"},
                {"label": "Carte premium de l'Espace économique européen", "fee": "2,8 % + 0,25 € par paiement réussi"},
                {"label": "Carte britannique", "fee": "2,5 % + 0,25 € par paiement réussi"},
                {"label": "Carte internationale", "fee": "3,15 % + 0,25 € par paiement réussi"},
                {"label": "Prélèvement SEPA", "fee": "0,35 € par prélèvement réussi"},
                {"label": "Conversion de devise", "fee": "+ 2 % quand Stripe convertit la monnaie"},
            ],
            "note": "Tarifs publics Stripe France : votre compte Stripe peut avoir des conditions "
                    "différentes, vérifiez-les dans votre espace Stripe. Stockman prend 0 %.",
        }
    else:
        view["stripe_fees"] = None
    # Alias historique pour les écrans qui lisent encore l'ancien nom.
    view["stripe_card_available"] = view["stripe_available"]
    return view


def public_options(account: Mapping[str, Any], *, denkma_delivery: bool = False, relay_delivery: bool = False) -> Optional[Dict[str, Any]]:
    """Moyens de paiement proposés au client : uniquement ceux que le commerçant a configurés
    ou activés. None : aucun moyen structuré n'est proposé, le client lit seulement les
    consignes écrites par le commerçant.

    Le paiement à la livraison n'existe que si le commerçant l'a activé, et seulement quand
    quelqu'un peut encaisser à la réception : denkma_delivery=True (le livreur Denkma
    n'encaisse jamais pour la boutique) et relay_delivery=True (personne n'encaisse pour le
    commerçant dans un point relais) le retirent, le colis se paie donc avant son départ."""
    stripe_available = stripe_offered(account)
    wallets = []
    if mobile_money_offered(account):
        wallets = [
            {
                "id": wallet,
                "label": label,
                "phone": account.get(f"ecommerce_{wallet}_phone"),
                "name": account.get(f"ecommerce_{wallet}_name"),
                "link": account.get("ecommerce_wave_link") if wallet == WAVE else None,
                **({"has_qr_api": True} if (wallet == ORANGE_MONEY and account.get("ecommerce_orange_money_merchant_code")) or (wallet == WAVE and account.get("ecommerce_wave_api_key_encrypted")) else {}),
            }
            for wallet, label in WALLETS.items()
            if wallet_platform_enabled(wallet)
            and (account.get(f"ecommerce_{wallet}_phone") or (wallet == ORANGE_MONEY and account.get("ecommerce_orange_money_merchant_code")) or (wallet == WAVE and account.get("ecommerce_wave_api_key_encrypted")))
        ]
    on_delivery = account.get("ecommerce_pay_on_delivery") is True and not denkma_delivery and not relay_delivery
    if not wallets and not stripe_available and not on_delivery:
        return None
    return {
        "wallets": wallets,
        # Aucun moyen précis n'est promis ici : la page Stripe affiche ceux du commerçant.
        "stripe": {"available": stripe_available},
        # Alias historique pour les vitrines qui lisent encore l'ancien nom.
        "card": {"available": stripe_available},
        "on_delivery": on_delivery,
    }


def wallet_account(account: Mapping[str, Any], method: Optional[str]) -> Optional[Dict[str, Any]]:
    """Compte du commerçant pour ce moyen de paiement, s'il est proposé."""
    return next((wallet for wallet in (public_options(account) or {}).get("wallets", []) if wallet["id"] == method), None)


def choose_method(account: Mapping[str, Any], requested: Optional[str], *, denkma_delivery: bool = False, relay_delivery: bool = False) -> str:
    options = public_options(account, denkma_delivery=denkma_delivery, relay_delivery=relay_delivery)
    if requested == STRIPE:
        if options and options["stripe"]["available"]:
            return STRIPE
        raise PaymentError(422, "payment_method_unavailable", "Cette boutique ne propose pas le paiement en ligne. Rechargez la page, puis choisissez un autre mode.")
    if not options:
        return OTHER
    offered = [wallet["id"] for wallet in options["wallets"]]
    if requested in offered:
        return str(requested)
    if requested == ON_DELIVERY and options["on_delivery"]:
        return ON_DELIVERY
    if requested is None:
        # En zone euro, le paiement en ligne est le moyen proposé en premier.
        if options["stripe"]["available"]:
            return STRIPE
        if options["on_delivery"]:
            return ON_DELIVERY
        return offered[0]
    if requested == ON_DELIVERY and relay_delivery:
        raise PaymentError(422, "payment_method_unavailable", "Une commande livrée en point relais se paie avant son départ : personne n'encaisse pour la boutique au point relais. Choisissez un autre mode de paiement.")
    if requested == ON_DELIVERY and denkma_delivery:
        raise PaymentError(422, "payment_method_unavailable", "Une commande livrée par Denkma se paie avant son départ : le livreur n'encaisse pas pour la boutique. Choisissez un autre mode de paiement.")
    raise PaymentError(422, "payment_method_unavailable", "Cette boutique ne propose pas ce mode de paiement. Rechargez la page, puis choisissez un autre mode.")


def new_payment(method: str) -> Dict[str, Any]:
    """Paiement d'une nouvelle commande et jeton remis au seul client, pour qu'il suive ce paiement."""
    token = secrets.token_urlsafe(24)
    return {"payment": {"method": method, "status": AWAITING, "refund_status": "none", "refunded_amount_minor": 0, "token_hash": _hash(token)}, "token": token}


def action_required_query() -> Dict[str, Any]:
    """Commandes qui attendent un geste du commerçant (même règle que « Prochaine étape » dans l'application) :
    paiement annoncé à vérifier, commande à confirmer ou à préparer, ou livraison à enregistrer hors Denkma.
    Une livraison Denkma en cours ne demande rien : la commande passe à « Livrée » toute seule.
    Même règle pour Boxtal une fois l'étiquette créée ; sans étiquette, le geste reste à faire."""
    return {
        "status": {"$nin": ["delivered", *CLOSED_WITHOUT_SALE]},
        "$or": [
            {"payment.status": DECLARED},
            {"status": {"$in": ["pending", "confirmed", "preparing"]}},
            {"delivery.provider": {"$nin": ["denkma", "boxtal"]}},
            # Boxtal sans étiquette (ou étiquette annulée) : l'expédition reste à créer.
            {"delivery.provider": "boxtal", "delivery.boxtal_order_id": None},
            {"delivery.provider": "boxtal", "delivery.status": "cancelled"},
        ],
    }


def merchant_view(order: Mapping[str, Any]) -> Dict[str, Any]:
    """Commande telle que le commerçant la reçoit : sans le condensat du jeton du client
    ni les compteurs internes de promotion."""
    view = {key: value for key, value in order.items() if key != "promo_usage_counter_ids"}
    payment = view.get("payment")
    if isinstance(payment, dict) and "token_hash" in payment:
        view["payment"] = {key: value for key, value in payment.items() if key != "token_hash"}
    return view


def public_delivery(order: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
    """Suivi visible par le client, selon le fournisseur de la commande :
    Denkma assaini (étape, code, lien, relais) au Sénégal, Boxtal (statut,
    numéro, lien, point relais) en France. Ni étiquette, ni prix
    transporteur, ni coordonnées internes."""
    delivery = order.get("delivery") if isinstance(order.get("delivery"), Mapping) else {}
    if delivery.get("provider") == "denkma":
        return ecommerce_denkma_customer.public_tracking(order)
    if not delivery or delivery.get("provider") != "boxtal":
        return None
    tracking_url = str(delivery.get("tracking_url") or "").strip()
    parts = urlsplit(tracking_url)
    if parts.scheme != "https" or not parts.netloc:
        tracking_url = None
    point = delivery.get("parcel_point") if isinstance(delivery.get("parcel_point"), Mapping) else {}
    return {
        "provider": delivery.get("provider"),
        "status": delivery.get("status"),
        "mode": delivery.get("mode"),
        "tracking_code": delivery.get("tracking_code"),
        "tracking_url": tracking_url,
        "parcel_point": {
            key: point.get(key) for key in ("name", "street", "postal_code", "city") if point.get(key)
        } or None,
    }


def public_state(order: Mapping[str, Any]) -> Dict[str, Any]:
    """Ce que le client voit de sa commande sur la page de paiement."""
    payment = order.get("payment") or {}
    return {
        "order_number": order.get("order_number"),
        "order_status": order.get("status"),
        "amount_due": order.get("amount_due") if order.get("amount_due") is not None else order.get("total_amount"),
        "currency": order.get("currency") or "XOF",
        "method": payment.get("method") or OTHER,
        # Moyen réellement utilisé chez Stripe (card, bancontact, sepa_debit…), une fois connu.
        "method_type": payment.get("method_type"),
        # open, processing (confirmation différée, par exemple un prélèvement SEPA), paid, failed…
        "checkout_status": payment.get("checkout_status"),
        "status": payment.get("status") or AWAITING,
        "refund_status": payment.get("refund_status") or "none",
        "refunded_amount_minor": int(payment.get("refunded_amount_minor") or 0),
        "amount_minor": payment.get("amount_minor"),
        "dispute_status": payment.get("dispute_status"),
        # Stock réservé pour ce client et échéance de paiement (None : pas d'expiration).
        "stock_reserved": bool(order.get("stock_reserved_at")),
        "reservation_expires_at": (
            order["stock_reservation_expires_at"].isoformat()
            if isinstance(order.get("stock_reservation_expires_at"), datetime)
            else order.get("stock_reservation_expires_at")
        ),
        "cancellation_reason": order.get("cancellation_reason"),
        "delivery": public_delivery(order),
    }


class EcommercePaymentService:
    def __init__(self, database: Any, *, clock: Callable[[], datetime] = _now):
        self.orders = database.ecommerce_orders
        self.clock = clock

    async def _customer_order(self, slug: str, order_id: str, token: str) -> Dict[str, Any]:
        order = await self.orders.find_one({"order_id": order_id, "site_slug": slug}, {"_id": 0})
        expected = ((order or {}).get("payment") or {}).get("token_hash")
        # Même réponse pour une commande inconnue et un mauvais jeton : rien ne se devine.
        if not order or not expected or not hmac.compare_digest(str(expected), _hash(token or "")):
            raise PaymentError(404, "order_not_found", "Commande introuvable.")
        return order

    async def state(self, slug: str, order_id: str, token: str) -> Dict[str, Any]:
        return public_state(await self._customer_order(slug, order_id, token))

    async def declare(self, slug: str, order_id: str, token: str) -> Dict[str, Any]:
        """Le client dit avoir payé. Renvoie l'état public et « changed » : vrai une seule fois,
        pour prévenir le commerçant une seule fois même si le client insiste."""
        order = await self._customer_order(slug, order_id, token)
        if order.get("status") in CLOSED_WITHOUT_SALE:
            raise PaymentError(409, "order_closed", "Cette commande a été annulée. Contactez la boutique avant de payer.")
        if (order.get("payment") or {}).get("method") == STRIPE:
            raise PaymentError(409, "stripe_payment_online", "Cette commande se paie en ligne sur la page sécurisée Stripe.")
        updated = await self.orders.find_one_and_update(
            {"order_id": order_id, "site_slug": slug, "payment.status": AWAITING, "status": {"$nin": list(CLOSED_WITHOUT_SALE)}},
            {"$set": {"payment.status": DECLARED, "payment.declared_at": self.clock(), "updated_at": self.clock()}},
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        if updated:
            return {"state": public_state(updated), "changed": True, "order": updated}
        fresh = await self.orders.find_one({"order_id": order_id, "site_slug": slug}, {"_id": 0}) or order
        return {"state": public_state(fresh), "changed": False, "order": fresh}

    async def cancel_unpaid(self, slug: str, order_id: str, token: str) -> Dict[str, Any]:
        """Le client modifie son panier : annule sa commande encore impayée.

        Seulement avant paiement ou déclaration, et avant prise en charge par
        le commerçant. Renvoie la commande annulée pour libérer stock et
        promotion côté serveur ; un paiement confirmé entre-temps gagne."""
        order = await self._customer_order(slug, order_id, token)
        if order.get("status") not in {"awaiting_payment", "pending"} or (order.get("payment") or {}).get("status") != AWAITING:
            raise PaymentError(409, "order_not_cancellable", "Cette commande ne peut plus être modifiée : elle est déjà payée ou prise en charge par la boutique.")
        updated = await self.orders.find_one_and_update(
            {"order_id": order_id, "site_slug": slug, "status": {"$in": ["awaiting_payment", "pending"]}, "payment.status": AWAITING},
            {"$set": {"status": "cancelled", "cancelled_at": self.clock(), "cancellation_reason": "customer_modified_cart", "updated_at": self.clock()}},
            projection={"_id": 0}, return_document=ReturnDocument.AFTER,
        )
        if not updated:
            raise PaymentError(409, "order_not_cancellable", "Cette commande ne peut plus être modifiée : elle est déjà payée ou prise en charge par la boutique.")
        return {"state": public_state(updated), "order": updated}

    async def mark(self, order: Mapping[str, Any], *, paid: bool, actor_id: str, confirmed_by: str = "merchant") -> Dict[str, Any]:
        """Le commerçant confirme avoir reçu le paiement, ou corrige une confirmation faite par erreur.
        Renvoie la commande à jour et « changed » (faux si elle était déjà dans cet état)."""
        status = order.get("status")
        if status in CLOSED_WITHOUT_SALE:
            raise PaymentError(409, "order_closed", "Cette commande est annulée : son paiement ne peut plus être modifié.")
        if not paid and status == "delivered":
            raise PaymentError(409, "order_closed", "Cette commande est livrée : son paiement ne peut plus être modifié.")
        current = dict(order.get("payment") or {})
        if current.get("method") == STRIPE and (not paid or confirmed_by != STRIPE):
            raise PaymentError(409, "stripe_payment_managed", "Un paiement en ligne est confirmé par Stripe et ne peut pas être modifié manuellement. Utilisez le remboursement Stripe si nécessaire.")
        was_paid = current.get("status") == PAID
        if paid == was_paid:
            return {"order": dict(order), "changed": False}
        now = self.clock()
        changes: Dict[str, Any] = {"updated_at": now}
        if "method" not in current:
            changes["payment.method"] = OTHER
        if paid:
            changes.update({"payment.status": PAID, "payment.paid_at": now, "payment.paid_by": actor_id, "payment.confirmed_by": confirmed_by})
            unset: Dict[str, Any] = {}
        else:
            # Retour à l'état précédent : le client garde sa déclaration s'il en avait fait une.
            changes["payment.status"] = DECLARED if current.get("declared_at") else AWAITING
            unset = {"payment.paid_at": "", "payment.paid_by": "", "payment.confirmed_by": ""}
        query: Dict[str, Any] = {"order_id": order["order_id"], "user_id": order.get("user_id"), "status": {"$nin": list(CLOSED_WITHOUT_SALE)}}
        query["payment.status"] = PAID if was_paid else {"$ne": PAID}
        update: Dict[str, Any] = {"$set": changes}
        if unset:
            update["$unset"] = unset
        updated = await self.orders.find_one_and_update(query, update, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
        if updated:
            return {"order": updated, "changed": True}
        fresh = await self.orders.find_one({"order_id": order["order_id"], "user_id": order.get("user_id")}, {"_id": 0}) or dict(order)
        return {"order": fresh, "changed": False}
