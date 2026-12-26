"""Stripe Connect pour les commandes des boutiques Stockman.

Modèle retenu : paiements directs sur le compte Express du commerçant, frais et
pertes chez Stripe, aucune commission Stockman. Stockman ne détient jamais les
fonds. La confirmation d'une commande vient uniquement d'un webhook signé.
"""

from __future__ import annotations

import asyncio
import hashlib
import inspect
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Awaitable, Callable, Dict, Mapping, Optional
from urllib.parse import urlsplit

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

import ecommerce_payment

logger = logging.getLogger("stockman.stripe_connect")

API_VERSION = "2026-11-18.endive"
ACCOUNT_INCLUDE = ["configuration.merchant", "requirements", "defaults", "identity"]
CHECKOUT_TTL_SECONDS = 30 * 60
CLAIM_TTL_SECONDS = 2 * 60

# Langue du compte Stripe selon le pays de la boutique ; repli en anglais.
COUNTRY_LOCALES: Dict[str, str] = {
    "FR": "fr-FR",
    "BE": "fr-FR",
    "LU": "fr-FR",
    "DE": "de-DE",
    "AT": "de-AT",
    "ES": "es-ES",
    "IT": "it-IT",
    "PT": "pt-PT",
    "NL": "nl-NL",
    "IE": "en-IE",
}

# Moyens de paiement Stripe connus, dans l'ordre d'affichage souhaité côté commerçant.
# Tout autre moyen présent dans la configuration Stripe du commerçant est aussi renvoyé,
# pour qu'il puisse le couper : seuls les libellés connus sont traduits.
PAYMENT_METHOD_LABELS: Dict[str, str] = {
    "card": "Carte bancaire (Visa, Mastercard…)",
    "cartes_bancaires": "Cartes Bancaires (réseau CB français)",
    "apple_pay": "Apple Pay",
    "google_pay": "Google Pay",
    "link": "Link",
    "revolut_pay": "Revolut Pay",
    "bancontact": "Bancontact",
    "ideal": "iDEAL | Wero",
    "eps": "EPS",
    "giropay": "giropay",
    "bizum": "Bizum",
    "blik": "BLIK",
    "mb_way": "MB WAY",
    "multibanco": "Multibanco",
    "p24": "Przelewy24",
    "satispay": "Satispay",
    "paypal": "PayPal",
    "amazon_pay": "Amazon Pay",
    "alma": "Alma",
    "sepa_debit": "Prélèvement SEPA",
    "klarna": "Klarna",
}
PAYMENT_METHOD_ORDER = list(PAYMENT_METHOD_LABELS)
# Regroupement commerçant : les essentiels visibles, le reste replié. Un moyen
# local du pays de la boutique rejoint les essentiels ; les moyens locaux des
# autres pays restent accessibles dans leur groupe, pays indiqué. L'admin
# garde la matrice complète, sans regroupement.
PAYMENT_METHOD_COUNTRIES: Dict[str, str] = {
    "cartes_bancaires": "FR",
    "bancontact": "BE",
    "ideal": "NL",
    "eps": "AT",
    "giropay": "DE",
    "bizum": "ES",
    "blik": "PL",
    "mb_way": "PT",
    "multibanco": "PT",
    "p24": "PL",
    "satispay": "IT",
}
PAYMENT_METHOD_GROUPS: Dict[str, str] = {
    "card": "essentials",
    "apple_pay": "essentials",
    "google_pay": "essentials",
    "link": "essentials",
    "paypal": "essentials",
    "klarna": "deferred",
    "alma": "deferred",
    "sepa_debit": "bank",
}


def payment_method_group(method: str, country_code: str = "") -> str:
    country = PAYMENT_METHOD_COUNTRIES.get(method)
    if country:
        return "essentials" if country == str(country_code or "").strip().upper() else "local"
    return PAYMENT_METHOD_GROUPS.get(method, "other")
# Moyens que Stripe refuse dans ``excluded_payment_method_types`` d'une session Checkout :
# Apple Pay et Google Pay suivent la carte en Checkout hébergé, Link se masque via
# ``wallet_options``. Les couper au niveau plateforme verrouille donc l'écran commerçant,
# mais ne les retire du Checkout que pour Link.
CHECKOUT_NON_EXCLUDABLE_METHODS = frozenset({"apple_pay", "google_pay", "link"})

PAYMENT_METHOD_WARNINGS: Dict[str, str] = {
    "sepa_debit": (
        "Confirmation différée de plusieurs jours : la commande ne passe « payée » qu'après la "
        "confirmation de Stripe, et un prélèvement peut encore être rejeté ensuite. "
        "N'expédiez pas avant la confirmation."
    ),
    "klarna": (
        "Klarna coûte nettement plus cher que la carte : les frais sont prélevés par Stripe sur "
        "chaque commande. Activez-le seulement si vos clients le demandent."
    ),
}


class StripeConnectError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "stripe_connect_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Any) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _iso(value: Any) -> Optional[str]:
    parsed = _aware(value)
    return parsed.isoformat() if parsed else None


def _as_dict(value: Any) -> Dict[str, Any]:
    if isinstance(value, dict):
        return dict(value)
    if hasattr(value, "to_dict"):
        converted = value.to_dict()
        return dict(converted) if isinstance(converted, dict) else {}
    if hasattr(value, "__dict__"):
        return {key: item for key, item in vars(value).items() if not key.startswith("_")}
    return {}


def _nested(data: Mapping[str, Any], *keys: str) -> Any:
    current: Any = data
    for key in keys:
        if not isinstance(current, Mapping):
            return None
        current = current.get(key)
    return current


def _clean_text(value: Any, limit: int = 160) -> Optional[str]:
    text = str(value or "").strip()
    return text[:limit] or None


def amount_to_minor(value: Any, currency: str = "EUR") -> int:
    """Convertit un montant serveur en centimes, sans passer par un flottant binaire."""
    if str(currency or "").upper() != "EUR":
        raise StripeConnectError("Le paiement en ligne Stripe est proposé en euros.", 422, "currency_not_supported")
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise StripeConnectError("Montant de commande invalide.", 422, "amount_invalid")
    if not amount.is_finite() or amount <= 0:
        raise StripeConnectError("Montant de commande invalide.", 422, "amount_invalid")
    minor = int((amount * Decimal(100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if minor <= 0:
        raise StripeConnectError("Montant de commande invalide.", 422, "amount_invalid")
    return minor


def minor_to_amount(value: Any) -> float:
    return float((Decimal(int(value or 0)) / Decimal(100)).quantize(Decimal("0.01")))


class StripeGateway:
    """Passerelle Stripe isolée : aucun état global, version d'API épinglée."""

    def __init__(self, secret_key: str):
        self.secret_key = secret_key

    def _client(self):
        import stripe

        return stripe.StripeClient(self.secret_key, stripe_version=API_VERSION)

    async def _call(self, operation: Callable[[Any], Any]) -> Dict[str, Any]:
        def run() -> Any:
            return operation(self._client())

        try:
            return _as_dict(await asyncio.to_thread(run))
        except Exception as exc:  # L'erreur Stripe est traduite sans exposer de secret.
            raise _translate_stripe_error(exc) from exc

    async def create_account(self, params: Dict[str, Any], *, idempotency_key: str) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v2.core.accounts.create(params, {"idempotency_key": idempotency_key})
        )

    async def retrieve_account(self, stripe_account_id: str) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v2.core.accounts.retrieve(stripe_account_id, {"include": ACCOUNT_INCLUDE})
        )

    async def create_account_link(self, params: Dict[str, Any]) -> Dict[str, Any]:
        return await self._call(lambda client: client.v2.core.account_links.create(params))

    async def create_checkout_session(
        self, params: Dict[str, Any], *, stripe_account_id: str, idempotency_key: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.checkout.sessions.create(
                params,
                {"stripe_account": stripe_account_id, "idempotency_key": idempotency_key},
            )
        )

    async def retrieve_checkout_session(self, session_id: str, *, stripe_account_id: str) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.checkout.sessions.retrieve(
                session_id, options={"stripe_account": stripe_account_id}
            )
        )

    async def expire_checkout_session(self, session_id: str, *, stripe_account_id: str) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.checkout.sessions.expire(
                session_id, options={"stripe_account": stripe_account_id}
            )
        )

    async def create_refund(
        self, params: Dict[str, Any], *, stripe_account_id: str, idempotency_key: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.refunds.create(
                params,
                {"stripe_account": stripe_account_id, "idempotency_key": idempotency_key},
            )
        )

    async def list_payment_method_configurations(self, *, stripe_account_id: str) -> Dict[str, Any]:
        """Configurations des moyens de paiement du compte connecté (configuration enfant)."""
        return await self._call(
            lambda client: client.v1.payment_method_configurations.list(
                {"limit": 100}, {"stripe_account": stripe_account_id}
            )
        )

    async def update_payment_method_configuration(
        self, configuration_id: str, params: Dict[str, Any], *, stripe_account_id: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.payment_method_configurations.update(
                configuration_id, params, {"stripe_account": stripe_account_id}
            )
        )

    async def create_terminal_connection_token(
        self, *, stripe_account_id: str, location: Optional[str] = None
    ) -> Dict[str, Any]:
        params: Dict[str, Any] = {"location": location} if location else {}
        return await self._call(
            lambda client: client.v1.terminal.connection_tokens.create(
                params, {"stripe_account": stripe_account_id}
            )
        )

    async def list_terminal_locations(
        self, *, stripe_account_id: str, limit: int = 20
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.terminal.locations.list(
                {"limit": limit}, {"stripe_account": stripe_account_id}
            )
        )

    async def create_terminal_location(
        self, params: Dict[str, Any], *, stripe_account_id: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.terminal.locations.create(
                params, {"stripe_account": stripe_account_id}
            )
        )

    async def create_terminal_payment_intent(
        self, params: Dict[str, Any], *, stripe_account_id: str, idempotency_key: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.payment_intents.create(
                params,
                {"stripe_account": stripe_account_id, "idempotency_key": idempotency_key},
            )
        )

    async def retrieve_payment_intent(
        self, payment_intent_id: str, *, stripe_account_id: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.payment_intents.retrieve(
                payment_intent_id,
                {"expand": ["latest_charge"]},
                {"stripe_account": stripe_account_id},
            )
        )

    async def cancel_payment_intent(
        self, payment_intent_id: str, *, stripe_account_id: str
    ) -> Dict[str, Any]:
        return await self._call(
            lambda client: client.v1.payment_intents.cancel(
                payment_intent_id, {}, {"stripe_account": stripe_account_id}
            )
        )

    def construct_event(self, payload: bytes, signature: str, secret: str) -> Dict[str, Any]:
        import stripe

        try:
            return _as_dict(stripe.Webhook.construct_event(payload, signature, secret))
        except Exception as exc:
            raise StripeConnectError("Signature webhook Stripe invalide.", 400, "webhook_signature_invalid") from exc


def _translate_stripe_error(exc: Exception) -> StripeConnectError:
    if isinstance(exc, StripeConnectError):
        return exc
    code = str(getattr(exc, "code", "") or "")
    message = str(getattr(exc, "user_message", "") or str(exc) or "")
    lowered = f"{code} {message}".lower()
    if "account_token" in lowered or "account token" in lowered:
        return StripeConnectError(
            "Stripe demande une étape d'identité supplémentaire pour ce compte. "
            "L'activation ne peut pas continuer tant qu'elle n'est pas terminée.",
            422,
            "stripe_account_token_required",
        )
    status = int(getattr(exc, "http_status", 0) or 0)
    if status in {400, 401, 403, 404, 409, 422, 429}:
        return StripeConnectError(
            "Stripe a refusé cette demande. Vérifiez la configuration Connect, puis réessayez.",
            502 if status in {401, 403} else status,
            code or "stripe_request_refused",
        )
    logger.warning("Erreur Stripe Connect (%s): %s", type(exc).__name__, message[:240])
    return StripeConnectError(
        "Stripe est momentanément indisponible. Réessayez dans quelques instants.",
        502,
        code or "stripe_unavailable",
    )


async def _maybe_await(value: Any) -> Any:
    return await value if inspect.isawaitable(value) else value


class StripeConnectService:
    def __init__(
        self,
        db: Any,
        *,
        gateway_factory: Optional[Callable[[str], Any]] = None,
        clock: Callable[[], datetime] = _now,
        admin_alert: Optional[Callable[[str, str, str], Any]] = None,
        signed_link_builder: Optional[Callable[[str, str], str]] = None,
    ):
        self.db = db
        self.gateway_factory = gateway_factory or (lambda secret: StripeGateway(secret))
        self.clock = clock
        self.admin_alert = admin_alert
        self.signed_link_builder = signed_link_builder

    async def _alert_admin(self, event_type: str, detail: str, dedupe: str) -> None:
        if not self.admin_alert:
            return
        try:
            outcome = self.admin_alert(event_type, detail, dedupe)
            if outcome is not None and hasattr(outcome, "__await__"):
                await outcome
        except Exception:
            pass

    # ------------------------------------------------------------------ config
    # Deux modes, jamais mélangés. Plateforme ouverte : la clé serveur principale
    # (STRIPE_SECRET_KEY, réelle en production). Interrupteur global fermé et
    # boutique autorisée pilote depuis l'admin : la clé test dédiée
    # (STRIPE_CONNECT_TEST_SECRET_KEY), refusée si ce n'est pas une clé de test,
    # pour qu'aucun vrai paiement ne soit possible en pilote. Repli pilote : si
    # la clé principale est elle-même une clé de test (environnement de test),
    # elle sert aussi au pilote.
    @property
    def platform_enabled(self) -> bool:
        return ecommerce_payment.stripe_connect_platform_enabled()

    @property
    def secret_key(self) -> str:
        return os.environ.get("STRIPE_SECRET_KEY", "").strip()

    @staticmethod
    def _livemode_of(secret: str) -> Optional[bool]:
        if secret.startswith(("sk_live_", "rk_live_")):
            return True
        if secret.startswith(("sk_test_", "rk_test_")):
            return False
        return None

    @property
    def expected_livemode(self) -> Optional[bool]:
        return self._livemode_of(self.secret_key)

    @property
    def configured(self) -> bool:
        return bool(self.secret_key and self.expected_livemode is not None)

    @property
    def test_secret_key(self) -> str:
        dedicated = os.environ.get("STRIPE_CONNECT_TEST_SECRET_KEY", "").strip()
        if dedicated:
            # Une clé réelle collée ici ne doit jamais servir au pilote.
            return dedicated if self._livemode_of(dedicated) is False else ""
        return self.secret_key if self.expected_livemode is False else ""

    @property
    def test_configured(self) -> bool:
        return bool(self.test_secret_key)

    @staticmethod
    def test_pilot_allowed(account_doc: Mapping[str, Any]) -> bool:
        return ecommerce_payment.stripe_test_pilot_allowed(account_doc)

    def test_pilot(self, account_doc: Mapping[str, Any]) -> bool:
        """Pilote actif pour cette boutique : interrupteur fermé, marque admin posée."""
        return ecommerce_payment.stripe_test_pilot(account_doc)

    def _mode(self, account_doc: Mapping[str, Any]) -> Optional[bool]:
        """Mode Stripe des nouveaux appels pour cette boutique (True réel, False test).

        None : ni plateforme ouverte ni pilote, aucun appel Stripe pour elle."""
        if self.platform_enabled:
            return self.expected_livemode
        if self.test_pilot(account_doc):
            return False
        return None

    def _gateway_for_livemode(self, livemode: Optional[bool]) -> Any:
        if livemode is False:
            if not self.test_configured:
                raise StripeConnectError(
                    "Mode pilote Stripe test : la clé test Stripe n'est pas encore "
                    "configurée sur le serveur. Contactez Stockman.",
                    503,
                    "test_pilot_not_configured",
                )
            return self.gateway_factory(self.test_secret_key)
        if not self.configured:
            raise StripeConnectError("Stripe Connect n'est pas encore configuré sur le serveur.", 503, "not_configured")
        return self.gateway_factory(self.secret_key)

    def _gateway_for(
        self,
        account_doc: Mapping[str, Any],
        connect_doc: Optional[Mapping[str, Any]] = None,
        *,
        existing_only: bool = False,
    ) -> Any:
        """Passerelle du bon mode pour cette boutique.

        existing_only : clore un compte ou un paiement de test déjà existant
        (synchronisation, remboursement) reste possible avec la clé test même
        si la marque pilote a été retirée ; créer, inscrire ou encaisser exige
        la plateforme ouverte ou la marque pilote."""
        doc = dict(connect_doc or {})
        doc_livemode = doc.get("livemode") if isinstance(doc.get("livemode"), bool) else None
        if existing_only and doc_livemode is False and doc.get("test_pilot") is True:
            return self._gateway_for_livemode(False)
        mode = self._mode(account_doc)
        if mode is None:
            raise StripeConnectError("Le paiement en ligne Stripe n'est pas encore ouvert.", 503, "platform_disabled")
        if doc_livemode is not None and doc.get("stripe_account_id") and doc_livemode != mode:
            if doc_livemode is False:
                raise StripeConnectError(
                    "Ce compte Stripe est un compte de test (pilote). Connectez un compte "
                    "Stripe réel pour encaisser de vrais paiements.",
                    409,
                    "test_pilot_account",
                )
            raise StripeConnectError(
                "Un compte Stripe réel existe déjà pour cette boutique : le mode pilote "
                "test ne peut pas le remplacer.",
                409,
                "live_account_exists",
            )
        return self._gateway_for_livemode(mode)

    def _gateway(self) -> Any:
        if not self.platform_enabled:
            raise StripeConnectError("Le paiement en ligne Stripe n'est pas encore ouvert.", 503, "platform_disabled")
        if not self.configured:
            raise StripeConnectError("Stripe Connect n'est pas encore configuré sur le serveur.", 503, "not_configured")
        return self.gateway_factory(self.secret_key)

    def _gateway_for_attempt(self, attempt: Mapping[str, Any]) -> Any:
        """Clé du mode de la tentative : un paiement de test se rembourse avec la
        clé test, même pilote retiré ; un paiement réel exige la plateforme ouverte."""
        livemode = attempt.get("livemode") if isinstance(attempt.get("livemode"), bool) else None
        if livemode is False:
            return self._gateway_for_livemode(False)
        return self._gateway()

    def _web_base_url(self) -> str:
        return (
            os.environ.get("WEB_APP_BASE_URL")
            or os.environ.get("PUBLIC_WEB_URL")
            or os.environ.get("FRONTEND_URL")
            or "https://app.stockman.pro"
        ).rstrip("/")

    def _stripe_return_url(self, origin: str, action: str) -> str:
        # Origine fermée, jamais une URL libre fournie par le client. Le web
        # connecté vit à la racine (aucune route /settings) ; le mobile repart
        # dans l'application par le lien profond signé existant (30 jours par
        # défaut, largement assez pour une inscription Stripe).
        if origin not in {"mobile", "web"} or action not in {"return", "refresh", "dashboard_refresh"}:
            raise StripeConnectError("Origine de retour Stripe invalide.", 422, "invalid_return_origin")
        if origin == "mobile" and self.signed_link_builder:
            deeplink = (
                "stockman:///settings?section=storeEcommerce"
                f"&stripe_connect={action}"
            )
            return self.signed_link_builder(deeplink, f"stripe_connect_{action}")
        return f"{self._web_base_url()}/?stripe_connect={action}"

    @staticmethod
    def _account_country(account_doc: Mapping[str, Any]) -> str:
        return str(account_doc.get("country_code") or "").strip().upper()

    def _require_eligible(self, account_doc: Mapping[str, Any]) -> None:
        if not ecommerce_payment.stripe_eligible(account_doc):
            raise StripeConnectError(
                "Le paiement en ligne Stripe est proposé aux boutiques de la zone euro, en euros.",
                422,
                "country_currency_not_eligible",
            )

    # ------------------------------------------------------------------ indexes
    async def ensure_indexes(self) -> None:
        await self.db.stripe_connect_accounts.create_index("account_id", unique=True)
        await self.db.stripe_connect_accounts.create_index("owner_user_id", unique=True)
        await self.db.stripe_connect_accounts.create_index("stripe_account_id", unique=True, sparse=True)
        await self.db.stripe_connect_payments.create_index("attempt_id", unique=True)
        await self.db.stripe_connect_payments.create_index("active_order_id", unique=True, sparse=True)
        await self.db.stripe_connect_payments.create_index("checkout_session_id", unique=True, sparse=True)
        await self.db.stripe_connect_payments.create_index([("order_id", 1), ("created_at", -1)])
        await self.db.stripe_connect_payments.create_index("payment_intent_id", sparse=True)
        await self.db.stripe_connect_refunds.create_index("refund_record_id", unique=True)
        await self.db.stripe_connect_refunds.create_index("idempotency_key", unique=True)
        await self.db.stripe_connect_refunds.create_index("stripe_refund_id", unique=True, sparse=True)
        await self.db.stripe_connect_refunds.create_index([("order_id", 1), ("created_at", -1)])
        await self.db.stripe_webhook_events.create_index("event_id", unique=True)
        await self.db.stripe_webhook_events.create_index([("status", 1), ("received_at", 1)])

    # ------------------------------------------------------------------ status
    async def get_connect_doc(self, account_doc: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
        account_id = account_doc.get("account_id")
        owner_id = account_doc.get("owner_user_id")
        query: Dict[str, Any] = {"account_id": account_id} if account_id else {"owner_user_id": owner_id}
        return await self.db.stripe_connect_accounts.find_one(query, {"_id": 0})

    def status_view(
        self,
        account_doc: Mapping[str, Any],
        connect_doc: Optional[Mapping[str, Any]] = None,
        *,
        sync_error: Optional[str] = None,
    ) -> Dict[str, Any]:
        eligible = ecommerce_payment.stripe_eligible(account_doc)
        doc = dict(connect_doc or {})
        # Pays réel de la boutique ; à défaut, celui enregistré à la création du compte Stripe.
        country = self._account_country(account_doc) or str(doc.get("country") or "").strip().upper() or None
        connected = bool(doc.get("stripe_account_id"))
        capability = str(doc.get("card_payments_status") or ("not_connected" if not connected else "pending"))
        pilot = self.test_pilot(account_doc)
        mode = self._mode(account_doc)
        configured = self.test_configured if pilot else self.configured
        doc_livemode = doc.get("livemode") if isinstance(doc.get("livemode"), bool) else None
        # Compte d'un autre mode que celui ouvert pour la boutique : un compte de
        # test n'encaisse jamais en réel, un compte réel ne sert jamais au pilote.
        mode_mismatch = bool(connected and doc_livemode is not None and mode is not None and doc_livemode != mode)
        charges_enabled = bool(
            connected and capability == "active" and not doc.get("closed_at") and not mode_mismatch
        )
        enabled = bool(doc.get("enabled") is True and not doc.get("disconnected_at"))
        if not eligible:
            reason = "country_currency_not_eligible"
        elif not self.platform_enabled and not pilot:
            reason = "platform_disabled"
        elif pilot and not self.test_configured:
            reason = "test_pilot_not_configured"
        elif self.platform_enabled and not self.configured:
            reason = "not_configured"
        elif mode_mismatch:
            reason = "test_pilot_account" if doc_livemode is False else "live_account_exists"
        elif not connected:
            reason = "not_connected"
        elif doc.get("closed_at"):
            reason = "closed"
        elif doc.get("disconnected_at"):
            reason = "disconnected"
        elif capability in {"rejected", "unsupported"}:
            reason = capability
        elif capability == "restricted":
            reason = "action_required" if doc.get("requirements_action_required") else "restricted"
        elif capability == "pending":
            reason = "onboarding_incomplete" if doc.get("requirements_action_required") else "verification_pending"
        elif charges_enabled and not enabled:
            reason = "disabled_by_merchant"
        elif charges_enabled:
            reason = "active"
        else:
            reason = capability or "pending"
        return {
            "available": eligible,
            "eligible": eligible,
            "reason_code": reason,
            "platform_enabled": self.platform_enabled,
            # Pilote test : interrupteur fermé, marque admin posée sur cette boutique.
            "test_pilot": pilot,
            "configured": configured,
            "livemode": doc_livemode if connected else mode,
            "country": country,
            # Nom réel de la boutique, pour libeller l'espace Stripe du commerçant
            # sans ambiguïté avec le compte plateforme Stockman.
            "shop_name": _clean_text(
                account_doc.get("ecommerce_site_name") or account_doc.get("business_name"), 80
            ) or None,
            "currency": "EUR",
            "commission_percent": 0,
            "fees_collector": "stripe",
            "losses_collector": "stripe",
            "connected": connected,
            "enabled": enabled,
            "charges_enabled": charges_enabled,
            "payouts_enabled": bool(doc.get("payouts_enabled")),
            "card_payments_status": capability,
            "onboarding_status": doc.get("onboarding_status") or reason,
            "requirements_action_required": bool(doc.get("requirements_action_required")),
            "requirements": doc.get("requirements_summary") or {},
            "dashboard_available": bool(
                connected and not doc.get("closed_at") and (self.platform_enabled or pilot) and not mode_mismatch
            ),
            # Compte de test alors que la plateforme réelle est ouverte : l'inscription
            # repart sur un compte réel (le compte de test est archivé côté Stockman).
            "onboarding_available": bool(
                eligible
                and (self.platform_enabled or pilot)
                and configured
                and not doc.get("closed_at")
                and reason != "live_account_exists"
            ),
            "stripe_available": bool(
                eligible and (self.platform_enabled or pilot) and configured and charges_enabled and enabled
            ),
            # Alias historique pour les écrans qui lisent encore l'ancien nom.
            "card_available": bool(
                eligible and (self.platform_enabled or pilot) and configured and charges_enabled and enabled
            ),
            # L'écran « Moyens de paiement » est utilisable dès que le compte Stripe existe,
            # même si l'inscription n'est pas encore terminée.
            "payment_methods_available": bool(
                eligible
                and (self.platform_enabled or pilot)
                and configured
                and connected
                and not mode_mismatch
                and not doc.get("closed_at")
                and not doc.get("disconnected_at")
            ),
            "last_synced_at": _iso(doc.get("last_synced_at")),
            "sync_error": sync_error,
        }

    async def status(self, account_doc: Mapping[str, Any], *, refresh: bool = False) -> Dict[str, Any]:
        doc = await self.get_connect_doc(account_doc)
        sync_error = None
        if refresh and doc and doc.get("stripe_account_id"):
            try:
                doc = await self.sync_account(account_doc, doc)
            except StripeConnectError as exc:
                # Interrupteur fermé sans pilote, ou compte d'un autre mode : l'état
                # stocké suffit, ce n'est pas une erreur de synchronisation.
                if exc.code not in {"platform_disabled", "test_pilot_account", "live_account_exists"}:
                    sync_error = exc.message
        return self.status_view(account_doc, doc, sync_error=sync_error)

    # ------------------------------------------------------------------ account
    async def _ensure_local_account(self, account_doc: Mapping[str, Any]) -> Dict[str, Any]:
        account_id = str(account_doc.get("account_id") or "")
        owner_id = str(account_doc.get("owner_user_id") or "")
        if not account_id or not owner_id:
            raise StripeConnectError("Compte commercial introuvable.", 404, "business_account_not_found")
        existing = await self.get_connect_doc(account_doc)
        if existing:
            return existing
        now = self.clock()
        livemode = self._mode(account_doc)
        country = self._account_country(account_doc)
        idempotency_key = "stockman-connect-" + hashlib.sha256(
            f"{account_id}:{livemode}:{country}".encode("utf-8")
        ).hexdigest()[:40]
        doc = {
            "account_id": account_id,
            "owner_user_id": owner_id,
            "stripe_account_id": None,
            "country": country,
            "currency": "EUR",
            "livemode": livemode,
            # Compte créé en pilote test : ne doit jamais encaisser en réel.
            "test_pilot": bool(livemode is False and self.test_pilot(account_doc)),
            "enabled": True,
            "charges_enabled": False,
            "payouts_enabled": False,
            "card_payments_status": "not_connected",
            "onboarding_status": "creating",
            "requirements_action_required": True,
            "requirements_summary": {},
            "creation_idempotency_key": idempotency_key,
            "created_at": now,
            "updated_at": now,
        }
        try:
            await self.db.stripe_connect_accounts.insert_one(doc)
            return doc
        except DuplicateKeyError:
            existing = await self.get_connect_doc(account_doc)
            if existing:
                return existing
            raise

    async def create_or_resume_account(
        self,
        account_doc: Mapping[str, Any],
        owner_doc: Optional[Mapping[str, Any]] = None,
    ) -> Dict[str, Any]:
        self._require_eligible(account_doc)
        doc = await self._ensure_local_account(account_doc)
        mode = self._mode(account_doc)
        doc_livemode = doc.get("livemode") if isinstance(doc.get("livemode"), bool) else None
        if doc.get("stripe_account_id") and doc_livemode is False and mode is True:
            # Ouverture réelle après le pilote : le compte de test est archivé côté
            # Stockman et l'inscription repart sur un compte réel. Les paiements de
            # test restent remboursables avec la clé test (tentatives conservées).
            country = self._account_country(account_doc)
            doc = await self._update_connect_doc(
                doc,
                {
                    "previous_test_stripe_account_id": doc.get("stripe_account_id"),
                    "stripe_account_id": None,
                    "livemode": True,
                    "test_pilot": False,
                    "enabled": True,
                    "charges_enabled": False,
                    "payouts_enabled": False,
                    "card_payments_status": "not_connected",
                    "onboarding_status": "creating",
                    "requirements_action_required": True,
                    "requirements_summary": {},
                    "closed_at": None,
                    "disconnected_at": None,
                    "creation_idempotency_key": "stockman-connect-" + hashlib.sha256(
                        f"{account_doc.get('account_id')}:True:{country}".encode("utf-8")
                    ).hexdigest()[:40],
                },
            )
            await self._sync_mirror(account_doc, doc)
        elif not doc.get("stripe_account_id") and doc_livemode is not None and mode is not None and doc_livemode != mode:
            # Document local créé dans l'autre mode, sans compte Stripe : l'aligner.
            country = self._account_country(account_doc)
            doc = await self._update_connect_doc(
                doc,
                {
                    "livemode": mode,
                    "test_pilot": bool(mode is False and self.test_pilot(account_doc)),
                    "creation_idempotency_key": "stockman-connect-" + hashlib.sha256(
                        f"{account_doc.get('account_id')}:{mode}:{country}".encode("utf-8")
                    ).hexdigest()[:40],
                },
            )
        gateway = self._gateway_for(account_doc, doc)
        if doc.get("closed_at"):
            raise StripeConnectError("Ce compte Stripe est fermé. Contactez Stockman avant d'en ouvrir un autre.", 409, "account_closed")
        if doc.get("stripe_account_id"):
            if doc.get("disconnected_at"):
                doc = await self._update_connect_doc(
                    doc,
                    {"disconnected_at": None, "enabled": True, "onboarding_status": doc.get("onboarding_status") or "pending"},
                )
                await self._sync_mirror(account_doc, doc)
            try:
                doc = await self.sync_account(account_doc, doc)
            except StripeConnectError:
                pass
            return doc

        country = self._account_country(account_doc)
        if str(doc.get("country") or "").upper() != country:
            # Compte local créé avant l'ouverture de la zone euro : aligner le pays réel.
            doc = await self._update_connect_doc(doc, {"country": country})
        if doc.get("creation_error_code") == "stripe_account_token_required":
            # La première tentative envoyait contact_email/display_name : Stripe
            # l'a refusée (plateforme française, account token exigé). Les
            # paramètres changent, la clé d'idempotence doit donc changer aussi,
            # sinon Stripe refuse la reprise pour paramètres différents.
            doc = await self._update_connect_doc(
                doc,
                {
                    "creation_idempotency_key": "stockman-connect-"
                    + hashlib.sha256(
                        f"{account_doc.get('account_id')}:{mode}:{country}:sans-identite".encode("utf-8")
                    ).hexdigest()[:40],
                    "creation_error_code": None,
                    "onboarding_status": "creating",
                },
            )
        # Plateforme basée en France : Stripe exige un account token créé côté
        # client pour recevoir identity (hors pays), display_name, contact_email
        # ou contact_phone ; les envoyer directement fait échouer la création
        # (account_token_required). L'inscription hébergée Stripe collecte ces
        # informations directement auprès du commerçant : on ne les envoie pas.
        params: Dict[str, Any] = {
            "dashboard": "express",
            "identity": {"country": country.lower()},
            "configuration": {"merchant": {"capabilities": {"card_payments": {"requested": True}}}},
            "defaults": {
                "currency": "eur",
                "locales": [COUNTRY_LOCALES.get(country, "en")],
                "responsibilities": {"fees_collector": "stripe", "losses_collector": "stripe"},
            },
            "metadata": {
                "stockman_account_id": str(account_doc.get("account_id") or ""),
                "stockman_owner_user_id": str(account_doc.get("owner_user_id") or ""),
            },
            "include": ACCOUNT_INCLUDE,
        }
        try:
            stripe_account = await _maybe_await(
                gateway.create_account(params, idempotency_key=str(doc["creation_idempotency_key"]))
            )
        except StripeConnectError as exc:
            await self._update_connect_doc(
                doc,
                {"onboarding_status": "creation_failed", "creation_error_code": exc.code},
            )
            raise
        stripe_account = _as_dict(stripe_account)
        if not stripe_account.get("id"):
            raise StripeConnectError("Stripe n'a pas renvoyé le compte créé.", 502, "stripe_account_missing")
        return await self._store_stripe_account(account_doc, doc, stripe_account)

    async def _update_connect_doc(self, doc: Mapping[str, Any], updates: Mapping[str, Any]) -> Dict[str, Any]:
        payload = {**dict(updates), "updated_at": self.clock()}
        updated = await self.db.stripe_connect_accounts.find_one_and_update(
            {"account_id": doc.get("account_id")},
            {"$set": payload},
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        return updated or {**dict(doc), **payload}

    async def _sync_mirror(self, account_doc: Mapping[str, Any], doc: Mapping[str, Any]) -> None:
        charges = bool(
            doc.get("stripe_account_id")
            and doc.get("card_payments_status") == "active"
            and not doc.get("closed_at")
        )
        enabled = bool(doc.get("enabled") is True and not doc.get("disconnected_at") and not doc.get("closed_at"))
        await self.db.business_accounts.update_one(
            {"account_id": account_doc.get("account_id")},
            {
                "$set": {
                    "ecommerce_stripe_charges_enabled": charges,
                    "ecommerce_stripe_enabled": enabled,
                    # Mode du compte connecté, lu par la vitrine : un compte de test
                    # n'est proposable qu'en pilote, jamais en réel.
                    "ecommerce_stripe_livemode": doc.get("livemode") if isinstance(doc.get("livemode"), bool) else None,
                    "ecommerce_stripe_test_pilot": bool(doc.get("test_pilot") is True and doc.get("livemode") is False),
                    "updated_at": self.clock(),
                }
            },
        )

    async def _store_stripe_account(
        self,
        account_doc: Mapping[str, Any],
        doc: Mapping[str, Any],
        stripe_account: Mapping[str, Any],
    ) -> Dict[str, Any]:
        expected = doc.get("livemode") if isinstance(doc.get("livemode"), bool) else self._mode(account_doc)
        parsed = self._parse_stripe_account(stripe_account, fallback_livemode=expected)
        if parsed["livemode"] is not None and expected is not None and parsed["livemode"] != expected:
            raise StripeConnectError("Le mode du compte Stripe ne correspond pas à la clé serveur.", 502, "livemode_mismatch")
        updates = {
            **parsed,
            "stripe_account_id": stripe_account.get("id") or doc.get("stripe_account_id"),
            "creation_error_code": None,
            "last_synced_at": self.clock(),
        }
        if updates.get("card_payments_status") == "active" and doc.get("enabled") is None:
            updates["enabled"] = True
        updated = await self._update_connect_doc(doc, updates)
        await self._sync_mirror(account_doc, updated)
        return updated

    def _parse_stripe_account(
        self, stripe_account: Mapping[str, Any], *, fallback_livemode: Optional[bool] = None
    ) -> Dict[str, Any]:
        capabilities = _nested(stripe_account, "configuration", "merchant", "capabilities") or {}
        card = capabilities.get("card_payments") if isinstance(capabilities, Mapping) else {}
        card = card if isinstance(card, Mapping) else {}
        capability_status = str(card.get("status") or "pending")
        status_details = []
        for detail in card.get("status_details") or []:
            if isinstance(detail, Mapping):
                status_details.append(
                    {
                        "code": _clean_text(detail.get("code"), 80),
                        "resolution": _clean_text(detail.get("resolution"), 120),
                    }
                )
        payouts = None
        for key in ("payouts", "stripe_balance.payouts"):
            candidate = capabilities.get(key) if isinstance(capabilities, Mapping) else None
            if isinstance(candidate, Mapping):
                payouts = candidate
                break
        requirements = stripe_account.get("requirements") if isinstance(stripe_account.get("requirements"), Mapping) else {}
        entries = requirements.get("entries") if isinstance(requirements, Mapping) else []
        counts: Dict[str, int] = {}
        action_required = False
        for entry in entries or []:
            if not isinstance(entry, Mapping):
                continue
            deadline = entry.get("minimum_deadline") if isinstance(entry.get("minimum_deadline"), Mapping) else {}
            status = str(deadline.get("status") or "unknown")
            counts[status] = counts.get(status, 0) + 1
            if status in {"currently_due", "past_due"}:
                action_required = True
        summary = _nested(requirements, "summary", "minimum_deadline") if isinstance(requirements, Mapping) else None
        summary_status = summary.get("status") if isinstance(summary, Mapping) else None
        if summary_status in {"currently_due", "past_due"}:
            action_required = True
        if capability_status == "restricted" and counts:
            action_required = True
        responsibilities = _nested(stripe_account, "defaults", "responsibilities") or {}
        closed = bool(stripe_account.get("closed") or stripe_account.get("deleted"))
        if closed:
            onboarding = "closed"
        elif capability_status == "active":
            onboarding = "complete"
        elif action_required:
            onboarding = "action_required"
        elif capability_status == "pending":
            onboarding = "verification_pending"
        else:
            onboarding = capability_status
        identity_country = str(_nested(stripe_account, "identity", "country") or "").strip().upper()
        parsed: Dict[str, Any] = {
            "livemode": stripe_account.get("livemode") if isinstance(stripe_account.get("livemode"), bool) else fallback_livemode,
            "dashboard": stripe_account.get("dashboard"),
            "fees_collector": responsibilities.get("fees_collector") if isinstance(responsibilities, Mapping) else None,
            "losses_collector": responsibilities.get("losses_collector") if isinstance(responsibilities, Mapping) else None,
            "card_payments_status": capability_status,
            "card_payments_status_details": status_details,
            "charges_enabled": capability_status == "active" and not closed,
            "payouts_enabled": bool(payouts and payouts.get("status") == "active"),
            "requirements_action_required": action_required,
            "requirements_summary": {
                "counts": counts,
                "minimum_deadline_status": summary_status,
                "entries_count": len(entries or []),
            },
            "onboarding_status": onboarding,
            "closed_at": self.clock() if closed else None,
        }
        if identity_country:
            parsed["country"] = identity_country
        return parsed

    async def sync_account(
        self, account_doc: Mapping[str, Any], doc: Optional[Mapping[str, Any]] = None
    ) -> Dict[str, Any]:
        connect_doc = doc or await self.get_connect_doc(account_doc)
        if not connect_doc or not connect_doc.get("stripe_account_id"):
            raise StripeConnectError("Aucun compte Stripe n'est encore connecté.", 409, "not_connected")
        gateway = self._gateway_for(account_doc, connect_doc, existing_only=True)
        stripe_account = _as_dict(
            await _maybe_await(gateway.retrieve_account(str(connect_doc["stripe_account_id"])))
        )
        if stripe_account.get("id") != connect_doc.get("stripe_account_id"):
            raise StripeConnectError("Stripe a renvoyé un autre compte.", 502, "stripe_account_mismatch")
        return await self._store_stripe_account(account_doc, connect_doc, stripe_account)

    async def onboarding_link(self, account_doc: Mapping[str, Any], owner_doc: Optional[Mapping[str, Any]] = None, origin: str = "web") -> Dict[str, Any]:
        doc = await self.create_or_resume_account(account_doc, owner_doc)
        params = {
            "account": doc["stripe_account_id"],
            "use_case": {
                "type": "account_onboarding",
                "account_onboarding": {
                    "collection_options": {"fields": "eventually_due", "future_requirements": "include"},
                    "return_url": self._stripe_return_url(origin, "return"),
                    "refresh_url": self._stripe_return_url(origin, "refresh"),
                },
            },
        }
        link = _as_dict(await _maybe_await(self._gateway_for(account_doc, doc).create_account_link(params)))
        return self._link_view(link, doc, account_doc)

    async def dashboard_link(self, account_doc: Mapping[str, Any], origin: str = "web") -> Dict[str, Any]:
        doc = await self.get_connect_doc(account_doc)
        if not doc or not doc.get("stripe_account_id"):
            raise StripeConnectError("Aucun compte Stripe n'est encore connecté.", 409, "not_connected")
        params = {
            "account": doc["stripe_account_id"],
            "use_case": {
                "type": "account_dashboard",
                "account_dashboard": {"refresh_url": self._stripe_return_url(origin, "dashboard_refresh")},
            },
        }
        link = _as_dict(await _maybe_await(self._gateway_for(account_doc, doc).create_account_link(params)))
        return self._link_view(link, doc, account_doc)

    def _link_view(self, link: Mapping[str, Any], doc: Mapping[str, Any], account_doc: Mapping[str, Any]) -> Dict[str, Any]:
        url = str(link.get("url") or "")
        parts = urlsplit(url)
        if parts.scheme != "https" or not (parts.hostname or "").endswith("stripe.com"):
            raise StripeConnectError("Stripe n'a pas renvoyé de lien sécurisé.", 502, "stripe_link_invalid")
        return {"url": url, "expires_at": link.get("expires_at"), "status": self.status_view(account_doc, doc)}

    async def set_enabled(self, account_doc: Mapping[str, Any], enabled: bool) -> Dict[str, Any]:
        self._require_eligible(account_doc)
        doc = await self.get_connect_doc(account_doc)
        if not doc or not doc.get("stripe_account_id"):
            raise StripeConnectError("Connectez d'abord votre compte Stripe.", 409, "not_connected")
        if enabled:
            # Lève platform_disabled / test_pilot_not_configured selon le mode, et
            # refuse un compte d'un autre mode que celui ouvert pour la boutique.
            self._gateway_for(account_doc, doc)
            doc = await self.sync_account(account_doc, doc)
            if doc.get("card_payments_status") != "active" or doc.get("closed_at"):
                raise StripeConnectError(
                    "Terminez l'inscription Stripe avant de proposer le paiement en ligne à vos clients.",
                    409,
                    "onboarding_incomplete",
                )
        doc = await self._update_connect_doc(doc, {"enabled": bool(enabled), "disconnected_at": None})
        await self._sync_mirror(account_doc, doc)
        return self.status_view(account_doc, doc)

    async def disconnect(self, account_doc: Mapping[str, Any]) -> Dict[str, Any]:
        doc = await self.get_connect_doc(account_doc)
        if not doc:
            return self.status_view(account_doc, None)
        doc = await self._update_connect_doc(
            doc,
            {"enabled": False, "disconnected_at": self.clock(), "onboarding_status": "disconnected"},
        )
        await self._sync_mirror(account_doc, doc)
        return self.status_view(account_doc, doc)

    # ------------------------------------------------- platform payment methods
    # Politique plateforme réglée par le superadmin dans l'admin Stockman, stockée dans
    # app_settings (clé « global », comme l'essai gratuit) sous stripe_connect.platform_methods.
    # Un moyen coupé ici est coupé pour toutes les boutiques : écran commerçant verrouillé
    # et exclusion du Checkout. Par défaut, tous les moyens connus sont activés.
    async def _platform_methods_settings(self) -> Dict[str, Any]:
        doc = await self.db.app_settings.find_one({"key": "global"}, {"_id": 0, "stripe_connect": 1}) or {}
        settings = doc.get("stripe_connect")
        return dict(settings) if isinstance(settings, Mapping) else {}

    @staticmethod
    def _policy_from_settings(settings: Mapping[str, Any]) -> Dict[str, bool]:
        raw = settings.get("platform_methods")
        raw = raw if isinstance(raw, Mapping) else {}
        # Seul un False explicite coupe un moyen ; toute autre valeur vaut « activé ».
        return {
            method: raw.get(method) if isinstance(raw.get(method), bool) else True
            for method in PAYMENT_METHOD_ORDER
        }

    async def platform_methods_policy(self) -> Dict[str, bool]:
        """Politique plateforme complète : chaque moyen connu, activé par défaut."""
        return self._policy_from_settings(await self._platform_methods_settings())

    def _platform_methods_admin_view(self, settings: Mapping[str, Any]) -> Dict[str, Any]:
        policy = self._policy_from_settings(settings)
        return {
            "methods": [
                {
                    "id": method,
                    "label": PAYMENT_METHOD_LABELS[method],
                    "group": payment_method_group(method),
                    "country": PAYMENT_METHOD_COUNTRIES.get(method),
                    "enabled": policy[method],
                    "warning": PAYMENT_METHOD_WARNINGS.get(method),
                    "warning_code": method if method in PAYMENT_METHOD_WARNINGS else None,
                }
                for method in PAYMENT_METHOD_ORDER
            ],
            "platform_methods": policy,
            "updated_at": _iso(settings.get("updated_at")),
            "updated_by": settings.get("updated_by"),
        }

    async def platform_methods_admin_view(self) -> Dict[str, Any]:
        return self._platform_methods_admin_view(await self._platform_methods_settings())

    async def set_platform_method(self, method: str, enabled: bool, actor: Any) -> Dict[str, Any]:
        method_id = str(method or "").strip().lower()
        if method_id not in PAYMENT_METHOD_LABELS:
            raise StripeConnectError(
                "Ce moyen de paiement n'est pas connu de Stockman.",
                422,
                "payment_method_unknown",
            )
        settings = await self._platform_methods_settings()
        policy = self._policy_from_settings(settings)
        desired = bool(enabled)
        if policy[method_id] == desired:
            return self._platform_methods_admin_view(settings)
        if not desired and sum(policy.values()) <= 1:
            raise StripeConnectError(
                "Gardez au moins un moyen de paiement activé sur la plateforme, sinon plus "
                "aucun client ne pourra payer en ligne.",
                409,
                "last_platform_payment_method",
            )
        actor_id = str(getattr(actor, "user_id", actor) or "").strip() or None
        await self.db.app_settings.update_one(
            {"key": "global"},
            {
                "$set": {
                    f"stripe_connect.platform_methods.{method_id}": desired,
                    "stripe_connect.updated_at": self.clock(),
                    "stripe_connect.updated_by": actor_id,
                }
            },
            upsert=True,
        )
        return await self.platform_methods_admin_view()

    # ------------------------------------------------------------------ payment methods
    async def _payment_methods_context(
        self, account_doc: Mapping[str, Any]
    ) -> tuple[Any, Dict[str, Any]]:
        self._require_eligible(account_doc)
        doc = await self.get_connect_doc(account_doc)
        if not doc or not doc.get("stripe_account_id"):
            raise StripeConnectError("Connectez d'abord votre compte Stripe.", 409, "not_connected")
        gateway = self._gateway_for(account_doc, doc)
        if doc.get("closed_at"):
            raise StripeConnectError("Ce compte Stripe est fermé.", 409, "account_closed")
        if doc.get("disconnected_at"):
            raise StripeConnectError("Le paiement en ligne est déconnecté pour cette boutique.", 409, "disconnected")
        return gateway, doc

    @staticmethod
    def _method_entries(configuration: Mapping[str, Any]) -> Dict[str, Mapping[str, Any]]:
        """Entrées « moyen de paiement » d'une configuration Stripe : tout champ qui porte une
        préférence d'affichage. Les moyens inconnus de Stockman sont conservés tels quels, pour
        que le commerçant puisse les couper s'ils sont activés par défaut."""
        entries: Dict[str, Mapping[str, Any]] = {}
        for key, value in configuration.items():
            if isinstance(value, Mapping) and ("display_preference" in value or "available" in value):
                entries[str(key)] = value
        return entries

    @classmethod
    def _payment_methods_view(
        cls,
        configuration: Mapping[str, Any],
        platform_policy: Optional[Mapping[str, bool]] = None,
        country_code: str = "",
    ) -> Dict[str, Any]:
        policy = platform_policy or {}
        entries = cls._method_entries(configuration)
        ordered = [method for method in PAYMENT_METHOD_ORDER if method in entries]
        ordered += sorted(method for method in entries if method not in PAYMENT_METHOD_LABELS)
        methods = []
        for method in ordered:
            entry = entries[method]
            preference = entry.get("display_preference")
            preference = preference if isinstance(preference, Mapping) else {}
            value = preference.get("value")
            chosen = preference.get("preference")
            # Moyen inconnu de Stockman : non géré par la politique plateforme, donc activé.
            platform_enabled = policy.get(method, True) is not False
            methods.append(
                {
                    "id": method,
                    "label": PAYMENT_METHOD_LABELS.get(method, method),
                    "group": payment_method_group(method, country_code),
                    "country": PAYMENT_METHOD_COUNTRIES.get(method),
                    # Coupé par l'admin Stockman pour toutes les boutiques : verrouillé ici,
                    # même si la préférence Stripe du commerçant reste activée.
                    "platform_enabled": platform_enabled,
                    # Disponible au paiement : préférence activée et capacité Stripe active.
                    "available": bool(entry.get("available")) and platform_enabled,
                    "enabled": platform_enabled
                    and (value == "on" if value in {"on", "off"} else chosen == "on"),
                    # Faux quand la plateforme bloque ce moyen : le commerçant ne peut pas le changer.
                    "overridable": platform_enabled and preference.get("overridable") is not False,
                    "preference": chosen if chosen in {"on", "off", "none"} else None,
                    "warning": PAYMENT_METHOD_WARNINGS.get(method),
                    "warning_code": method if method in PAYMENT_METHOD_WARNINGS else None,
                }
            )
        return {
            "configuration_id": configuration.get("id"),
            "is_default": bool(configuration.get("is_default")),
            "methods": methods,
        }

    async def _default_payment_method_configuration(
        self, gateway: Any, stripe_account_id: str
    ) -> Dict[str, Any]:
        listing = _as_dict(
            await _maybe_await(
                gateway.list_payment_method_configurations(stripe_account_id=stripe_account_id)
            )
        )
        configurations = [
            _as_dict(item) for item in listing.get("data") or [] if isinstance(item, Mapping)
        ]
        active = [item for item in configurations if item.get("active") is True]
        chosen = next((item for item in active if item.get("is_default") is True), None)
        if chosen is None and active:
            chosen = active[0]
        if chosen is None or not chosen.get("id"):
            raise StripeConnectError(
                "Stripe n'a pas encore créé la configuration des moyens de paiement de ce compte. "
                "Terminez l'inscription Stripe, puis réessayez.",
                409,
                "payment_method_configuration_missing",
            )
        return chosen

    async def payment_methods(self, account_doc: Mapping[str, Any]) -> Dict[str, Any]:
        gateway, doc = await self._payment_methods_context(account_doc)
        configuration = await self._default_payment_method_configuration(
            gateway, str(doc["stripe_account_id"])
        )
        return self._payment_methods_view(
            configuration, await self.platform_methods_policy(), self._account_country(account_doc)
        )

    async def set_payment_method(
        self, account_doc: Mapping[str, Any], method: str, enabled: bool
    ) -> Dict[str, Any]:
        method_id = str(method or "").strip().lower()
        if not re.fullmatch(r"[a-z][a-z0-9_]{1,60}", method_id):
            raise StripeConnectError("Ce moyen de paiement n'est pas reconnu.", 422, "payment_method_invalid")
        gateway, doc = await self._payment_methods_context(account_doc)
        stripe_account_id = str(doc["stripe_account_id"])
        configuration = await self._default_payment_method_configuration(gateway, stripe_account_id)
        policy = await self.platform_methods_policy()
        view = self._payment_methods_view(configuration, policy, self._account_country(account_doc))
        current = next((item for item in view["methods"] if item["id"] == method_id), None)
        if current is None:
            raise StripeConnectError(
                "Ce moyen de paiement n'est pas proposé pour ce compte Stripe.",
                404,
                "payment_method_not_found",
            )
        if not current["platform_enabled"]:
            if enabled:
                raise StripeConnectError(
                    "Ce moyen de paiement est désactivé par Stockman pour toutes les boutiques. "
                    "Vous ne pouvez pas le réactiver ici.",
                    409,
                    "payment_method_platform_disabled",
                )
            # Déjà coupé au niveau plateforme : couper reste toujours autorisé, sans appel
            # Stripe (la préférence du commerçant resservira si la plateforme le rouvre).
            return view
        if not current["overridable"]:
            raise StripeConnectError(
                "Ce moyen de paiement est réglé au niveau de la plateforme et ne peut pas être "
                "modifié ici.",
                409,
                "payment_method_not_overridable",
            )
        if not enabled and current["enabled"]:
            # « enabled » est l'état effectif : un moyen coupé par la plateforme ne compte
            # pas comme moyen restant pour les clients.
            others_enabled = [
                item for item in view["methods"] if item["id"] != method_id and item["enabled"]
            ]
            if not others_enabled:
                raise StripeConnectError(
                    "Gardez au moins un moyen de paiement activé, sinon vos clients ne pourront "
                    "plus payer en ligne.",
                    409,
                    "last_payment_method",
                )
        desired = "on" if enabled else "off"
        if current["preference"] == desired:
            return view
        updated = _as_dict(
            await _maybe_await(
                gateway.update_payment_method_configuration(
                    str(configuration["id"]),
                    {method_id: {"display_preference": {"preference": desired}}},
                    stripe_account_id=stripe_account_id,
                )
            )
        )
        if not updated.get("id") or not self._method_entries(updated):
            updated = await self._default_payment_method_configuration(gateway, stripe_account_id)
        return self._payment_methods_view(updated, policy, self._account_country(account_doc))

    # ------------------------------------------------------------------ checkout
    @staticmethod
    def _same_platform_excluded(attempt: Mapping[str, Any], platform_excluded: Any) -> bool:
        stored = attempt.get("platform_excluded_payment_methods")
        # Tentative créée avant la politique plateforme : aucun moyen n'était exclu.
        stored = stored if isinstance(stored, list) else []
        return set(stored) == set(platform_excluded)

    async def _active_attempt(self, order_id: str) -> Optional[Dict[str, Any]]:
        return await self.db.stripe_connect_payments.find_one({"active_order_id": order_id}, {"_id": 0})

    async def _release_attempt(self, attempt: Mapping[str, Any], status: str, **updates: Any) -> None:
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {
                "$set": {"status": status, "updated_at": self.clock(), **updates},
                "$unset": {"active_order_id": ""},
            },
        )

    def _checkout_view(self, attempt: Mapping[str, Any], *, reused: bool = False) -> Dict[str, Any]:
        return {
            "url": attempt.get("checkout_url"),
            "checkout_url": attempt.get("checkout_url"),
            "session_id": attempt.get("checkout_session_id"),
            "expires_at": _iso(attempt.get("expires_at")),
            "amount_minor": attempt.get("amount_minor"),
            "currency": attempt.get("currency") or "EUR",
            "reused": reused,
        }

    async def create_checkout(
        self,
        *,
        slug: str,
        order: Mapping[str, Any],
        account_doc: Mapping[str, Any],
    ) -> Dict[str, Any]:
        self._require_eligible(account_doc)
        payment = order.get("payment") if isinstance(order.get("payment"), Mapping) else {}
        if payment.get("method") != ecommerce_payment.STRIPE:
            raise StripeConnectError("Cette commande n'a pas été créée avec le paiement en ligne.", 409, "payment_method_mismatch")
        if payment.get("status") == ecommerce_payment.PAID:
            raise StripeConnectError("Cette commande est déjà payée.", 409, "already_paid")
        if order.get("status") in ecommerce_payment.CLOSED_WITHOUT_SALE:
            raise StripeConnectError("Cette commande est annulée. Contactez la boutique avant de payer.", 409, "order_closed")
        if str(order.get("currency") or "").upper() != "EUR":
            raise StripeConnectError("Le paiement en ligne Stripe est proposé en euros.", 422, "currency_not_supported")
        amount_minor = amount_to_minor(
            order.get("amount_due") if order.get("amount_due") is not None else order.get("total_amount"),
            "EUR",
        )
        connect_doc = await self.get_connect_doc(account_doc)
        if not connect_doc or not connect_doc.get("stripe_account_id"):
            raise StripeConnectError("Cette boutique ne propose plus le paiement en ligne.", 409, "not_connected")
        gateway = self._gateway_for(account_doc, connect_doc)
        if connect_doc.get("disconnected_at") or connect_doc.get("enabled") is not True:
            raise StripeConnectError("Cette boutique ne propose plus le paiement en ligne.", 409, "card_disabled")
        # Resynchronisation avant encaissement : une restriction Stripe retire le paiement en ligne immédiatement.
        connect_doc = await self.sync_account(account_doc, connect_doc)
        if connect_doc.get("card_payments_status") != "active" or connect_doc.get("closed_at"):
            raise StripeConnectError("Cette boutique ne peut plus encaisser en ligne pour le moment.", 409, "charges_disabled")
        # Moyens coupés par l'admin Stockman pour toutes les boutiques. L'admin ne peut pas
        # couper le dernier moyen activé : il reste toujours au moins un moyen proposable.
        policy = await self.platform_methods_policy()
        platform_excluded = [method for method in PAYMENT_METHOD_ORDER if not policy[method]]

        order_id = str(order.get("order_id") or "")
        now = self.clock()
        existing = await self._active_attempt(order_id)
        if existing:
            if existing.get("status") == "processing":
                # Confirmation différée en cours (par exemple un prélèvement SEPA) : ne jamais
                # ouvrir une deuxième session, le webhook de Stripe tranchera.
                raise StripeConnectError(
                    "Le paiement de cette commande est en cours de confirmation par Stripe. "
                    "Ne payez pas une deuxième fois.",
                    409,
                    "payment_processing",
                )
            expires_at = _aware(existing.get("expires_at"))
            # Session d'un autre mode (test puis réel, ou l'inverse) : jamais réutilisée,
            # et pas d'expiration tentée avec la clé de l'autre mode.
            same_mode = not isinstance(existing.get("livemode"), bool) or existing.get("livemode") == self._mode(account_doc)
            if same_mode and existing.get("status") == "open" and existing.get("checkout_url") and expires_at and expires_at > now:
                if self._same_platform_excluded(existing, platform_excluded):
                    if int(existing.get("amount_minor") or 0) != amount_minor:
                        raise StripeConnectError("Le montant de la commande a changé. Rechargez la page.", 409, "amount_changed")
                    return self._checkout_view(existing, reused=True)
                # La politique plateforme a changé depuis l'ouverture de cette session :
                # elle expire ci-dessous et une nouvelle session applique les exclusions.
            if existing.get("status") == "creating":
                claim_expires = _aware(existing.get("claim_expires_at"))
                if claim_expires and claim_expires > now:
                    raise StripeConnectError("Le paiement est déjà en préparation. Réessayez dans quelques instants.", 409, "checkout_in_progress")
            if same_mode and existing.get("checkout_session_id") and existing.get("status") in {"open", "creating"}:
                try:
                    await _maybe_await(
                        gateway.expire_checkout_session(
                            str(existing["checkout_session_id"]),
                            stripe_account_id=str(connect_doc["stripe_account_id"]),
                        )
                    )
                except StripeConnectError:
                    # Si Stripe refuse l'expiration parce que la session est terminée, le webhook fera foi.
                    pass
            await self._release_attempt(existing, "expired")

        attempt_id = f"scpay_{uuid.uuid4().hex[:20]}"
        attempt = {
            "attempt_id": attempt_id,
            "active_order_id": order_id,
            "order_id": order_id,
            "site_slug": slug,
            "account_id": account_doc.get("account_id"),
            "owner_user_id": account_doc.get("owner_user_id"),
            "stripe_account_id": connect_doc.get("stripe_account_id"),
            "amount_minor": amount_minor,
            "currency": "EUR",
            "livemode": connect_doc.get("livemode") if isinstance(connect_doc.get("livemode"), bool) else self._mode(account_doc),
            "platform_excluded_payment_methods": platform_excluded,
            "status": "creating",
            "claim_expires_at": now + timedelta(seconds=CLAIM_TTL_SECONDS),
            "created_at": now,
            "updated_at": now,
        }
        try:
            await self.db.stripe_connect_payments.insert_one(attempt)
        except DuplicateKeyError:
            concurrent = await self._active_attempt(order_id)
            if (
                concurrent
                and concurrent.get("status") == "open"
                and concurrent.get("checkout_url")
                and self._same_platform_excluded(concurrent, platform_excluded)
            ):
                return self._checkout_view(concurrent, reused=True)
            raise StripeConnectError("Le paiement est déjà en préparation. Réessayez dans quelques instants.", 409, "checkout_in_progress")

        base = self._web_base_url()
        shop_name = _clean_text(account_doc.get("ecommerce_site_name") or account_doc.get("business_name") or slug, 80) or slug
        order_number = _clean_text(order.get("order_number") or order_id, 80) or order_id
        metadata = {
            "stockman_order_id": order_id,
            "stockman_account_id": str(account_doc.get("account_id") or ""),
            "stockman_attempt_id": attempt_id,
            "site_slug": slug,
        }
        params: Dict[str, Any] = {
            "mode": "payment",
            # Moyens dynamiques : aucune liste figée ici, Stripe affiche les moyens que le
            # commerçant a activés dans sa configuration (carte, portefeuilles, Bancontact…),
            # moins ceux coupés au niveau plateforme (exclusions ajoutées ci-dessous).
            "line_items": [
                {
                    "quantity": 1,
                    "price_data": {
                        "currency": "eur",
                        "unit_amount": amount_minor,
                        "product_data": {"name": f"Commande {order_number} - {shop_name}"[:120]},
                    },
                }
            ],
            "client_reference_id": order_id,
            "metadata": metadata,
            "payment_intent_data": {
                "metadata": metadata,
                "description": f"Commande {order_number} - {shop_name}"[:200],
            },
            "success_url": f"{base}/shop/{slug}?stripe_checkout=return",
            "cancel_url": f"{base}/shop/{slug}?stripe_checkout=cancelled",
            "expires_at": int((now + timedelta(seconds=CHECKOUT_TTL_SECONDS)).timestamp()),
            # Stripe suit la langue du navigateur du client, dans toute la zone euro.
            "locale": "auto",
        }
        checkout_excluded = [
            method for method in platform_excluded if method not in CHECKOUT_NON_EXCLUDABLE_METHODS
        ]
        if checkout_excluded:
            params["excluded_payment_method_types"] = checkout_excluded
        if "link" in platform_excluded:
            # Link ne s'exclut pas comme les autres moyens : Stripe le masque ainsi.
            params["wallet_options"] = {"link": {"display": "never"}}
        customer_email = _clean_text(order.get("customer_email"), 254)
        if customer_email and re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", customer_email):
            params["customer_email"] = customer_email.lower()
        try:
            session = _as_dict(
                await _maybe_await(
                    gateway.create_checkout_session(
                        params,
                        stripe_account_id=str(connect_doc["stripe_account_id"]),
                        idempotency_key=attempt_id,
                    )
                )
            )
        except StripeConnectError as exc:
            await self._release_attempt(attempt, "failed", failure_code=exc.code)
            raise
        session_url = str(session.get("url") or "")
        parts = urlsplit(session_url)
        if not session.get("id") or parts.scheme != "https" or not (parts.hostname or "").endswith("stripe.com"):
            await self._release_attempt(attempt, "failed", failure_code="checkout_session_invalid")
            raise StripeConnectError("Stripe n'a pas renvoyé de page de paiement sécurisée.", 502, "checkout_session_invalid")
        expires_at = session.get("expires_at")
        expires_dt = (
            datetime.fromtimestamp(int(expires_at), tz=timezone.utc)
            if isinstance(expires_at, (int, float))
            else now + timedelta(seconds=CHECKOUT_TTL_SECONDS)
        )
        updated = await self.db.stripe_connect_payments.find_one_and_update(
            {"attempt_id": attempt_id, "status": "creating"},
            {
                "$set": {
                    "status": "open",
                    "checkout_session_id": session.get("id"),
                    "checkout_url": session_url,
                    "payment_intent_id": session.get("payment_intent"),
                    "expires_at": expires_dt,
                    "updated_at": self.clock(),
                }
            },
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            raise StripeConnectError("Le paiement a changé pendant sa préparation. Rechargez la page.", 409, "checkout_changed")
        await self.db.ecommerce_orders.update_one(
            {"order_id": order_id, "payment.method": ecommerce_payment.STRIPE, "payment.status": ecommerce_payment.AWAITING},
            {
                "$set": {
                    "payment.amount_minor": amount_minor,
                    "payment.currency": "EUR",
                    "payment.checkout_session_id": session.get("id"),
                    "payment.checkout_expires_at": expires_dt,
                    "payment.checkout_status": "open",
                    "updated_at": self.clock(),
                },
                # Nouvelle tentative : le moyen d'une tentative précédente ne doit pas rester affiché.
                "$unset": {"payment.method_type": ""},
            },
        )
        return self._checkout_view(updated)

    # ------------------------------------------------------------------ refunds
    async def _paid_attempt(self, order_id: str) -> Optional[Dict[str, Any]]:
        attempts = await self.db.stripe_connect_payments.find(
            {"order_id": order_id, "status": "paid"}, {"_id": 0}
        ).sort("created_at", -1).to_list(20)
        return attempts[0] if attempts else None

    async def refund_order(
        self,
        *,
        order: Mapping[str, Any],
        account_doc: Mapping[str, Any],
        amount_minor: Optional[int],
        idempotency_key: str,
        actor_id: str,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        order_id = str(order.get("order_id") or "")
        payment = order.get("payment") if isinstance(order.get("payment"), Mapping) else {}
        if payment.get("method") != ecommerce_payment.STRIPE or payment.get("status") != ecommerce_payment.PAID:
            raise StripeConnectError("Seule une commande payée en ligne via Stripe peut être remboursée par Stripe.", 409, "order_not_paid_by_card")
        if not idempotency_key or len(idempotency_key) > 200:
            raise StripeConnectError("Clé d'idempotence de remboursement invalide.", 422, "idempotency_key_invalid")
        existing = await self.db.stripe_connect_refunds.find_one({"idempotency_key": idempotency_key}, {"_id": 0})
        if existing:
            if existing.get("order_id") != order_id:
                raise StripeConnectError("Cette clé de remboursement a déjà été utilisée pour une autre commande.", 409, "idempotency_key_reused")
            if existing.get("status") in {"pending", "succeeded"}:
                return {"refund": self._refund_view(existing), "order": dict(order), "idempotent": True}
            if existing.get("status") == "creating":
                raise StripeConnectError("Ce remboursement est déjà en cours.", 409, "refund_in_progress")

        attempt = await self._paid_attempt(order_id)
        if not attempt or not attempt.get("payment_intent_id"):
            raise StripeConnectError("Le paiement Stripe de cette commande est introuvable.", 409, "stripe_payment_not_found")
        gateway = self._gateway_for_attempt(attempt)
        connect_doc = await self.get_connect_doc(account_doc)
        stripe_account_id = str(attempt.get("stripe_account_id") or (connect_doc or {}).get("stripe_account_id") or "")
        if not stripe_account_id:
            raise StripeConnectError("Le compte Stripe de cette commande est introuvable.", 409, "stripe_account_not_found")
        paid_minor = int(attempt.get("amount_minor") or payment.get("amount_minor") or 0)
        raw_refunded = payment.get("refunded_amount_minor")
        refunded_minor = int(raw_refunded if raw_refunded is not None else attempt.get("refunded_amount_minor") or 0)
        remaining = paid_minor - refunded_minor
        requested = remaining if amount_minor is None else int(amount_minor)
        if requested <= 0 or requested > remaining:
            raise StripeConnectError("Le montant du remboursement dépasse le reste remboursable.", 422, "refund_amount_invalid")

        # Réservation atomique du montant avant l'appel Stripe : deux remboursements concurrents
        # ne peuvent pas dépasser ensemble le montant payé.
        reserved = await self.db.ecommerce_orders.find_one_and_update(
            {
                "order_id": order_id,
                "user_id": order.get("user_id"),
                "payment.method": ecommerce_payment.STRIPE,
                "payment.status": ecommerce_payment.PAID,
                "payment.refunded_amount_minor": refunded_minor,
            },
            {
                "$set": {
                    "payment.refunded_amount_minor": refunded_minor + requested,
                    "payment.refund_status": "full" if refunded_minor + requested >= paid_minor else "partial",
                    "payment.refund_reservation_key": idempotency_key,
                    "updated_at": self.clock(),
                }
            },
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        if not reserved:
            raise StripeConnectError("Le remboursement a changé pendant sa préparation. Rechargez la commande.", 409, "refund_changed")

        record_id = f"scref_{uuid.uuid4().hex[:20]}"
        record = {
            "refund_record_id": record_id,
            "idempotency_key": idempotency_key,
            "order_id": order_id,
            "account_id": account_doc.get("account_id"),
            "owner_user_id": account_doc.get("owner_user_id"),
            "stripe_account_id": stripe_account_id,
            "payment_intent_id": attempt.get("payment_intent_id"),
            "amount_minor": requested,
            "currency": "EUR",
            "livemode": attempt.get("livemode") if isinstance(attempt.get("livemode"), bool) else None,
            "status": "creating",
            "actor_id": actor_id,
            "reason": _clean_text(reason, 200),
            "created_at": self.clock(),
            "updated_at": self.clock(),
        }
        try:
            await self.db.stripe_connect_refunds.insert_one(record)
        except DuplicateKeyError:
            await self._rollback_refund_reservation(order, refunded_minor, paid_minor, idempotency_key)
            existing = await self.db.stripe_connect_refunds.find_one({"idempotency_key": idempotency_key}, {"_id": 0})
            if existing and existing.get("order_id") == order_id:
                return {"refund": self._refund_view(existing), "order": reserved, "idempotent": True}
            raise StripeConnectError("Ce remboursement est déjà en cours.", 409, "refund_in_progress")

        params: Dict[str, Any] = {
            "payment_intent": attempt.get("payment_intent_id"),
            "amount": requested,
            "metadata": {
                "stockman_order_id": order_id,
                "stockman_account_id": str(account_doc.get("account_id") or ""),
                "stockman_refund_record_id": record_id,
            },
        }
        if reason in {"duplicate", "fraudulent", "requested_by_customer"}:
            params["reason"] = reason
        try:
            refund = _as_dict(
                await _maybe_await(
                    gateway.create_refund(
                        params,
                        stripe_account_id=stripe_account_id,
                        idempotency_key=idempotency_key,
                    )
                )
            )
        except StripeConnectError as exc:
            await self.db.stripe_connect_refunds.update_one(
                {"refund_record_id": record_id},
                {"$set": {"status": "failed", "failure_code": exc.code, "updated_at": self.clock()}},
            )
            await self._rollback_refund_reservation(order, refunded_minor, paid_minor, idempotency_key)
            raise
        status = str(refund.get("status") or "pending")
        if status not in {"pending", "succeeded", "failed", "canceled"}:
            status = "pending"
        await self.db.stripe_connect_refunds.update_one(
            {"refund_record_id": record_id},
            {
                "$set": {
                    "stripe_refund_id": refund.get("id"),
                    "charge_id": refund.get("charge"),
                    "status": status,
                    "failure_reason": refund.get("failure_reason"),
                    "updated_at": self.clock(),
                }
            },
        )
        if status in {"failed", "canceled"}:
            await self._rollback_refund_reservation(order, refunded_minor, paid_minor, idempotency_key)
            fresh = await self.db.ecommerce_orders.find_one({"order_id": order_id}, {"_id": 0}) or reserved
            raise StripeConnectError("Stripe n'a pas pu effectuer ce remboursement.", 409, "refund_failed")
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {"$set": {"refunded_amount_minor": refunded_minor + requested, "updated_at": self.clock()}},
        )
        fresh_record = await self.db.stripe_connect_refunds.find_one({"refund_record_id": record_id}, {"_id": 0}) or record
        fresh_order = await self.db.ecommerce_orders.find_one({"order_id": order_id}, {"_id": 0}) or reserved
        return {"refund": self._refund_view(fresh_record), "order": fresh_order, "idempotent": False}

    async def _rollback_refund_reservation(
        self, order: Mapping[str, Any], previous_refunded: int, paid_minor: int, idempotency_key: str
    ) -> None:
        await self.db.ecommerce_orders.update_one(
            {"order_id": order.get("order_id"), "payment.refund_reservation_key": idempotency_key},
            {
                "$set": {
                    "payment.refunded_amount_minor": previous_refunded,
                    "payment.refund_status": (
                        "none" if previous_refunded == 0 else "full" if previous_refunded >= paid_minor else "partial"
                    ),
                    "updated_at": self.clock(),
                },
                "$unset": {"payment.refund_reservation_key": ""},
            },
        )

    def _refund_view(self, record: Mapping[str, Any]) -> Dict[str, Any]:
        return {
            "refund_id": record.get("stripe_refund_id"),
            "status": record.get("status"),
            "amount_minor": record.get("amount_minor"),
            "amount": minor_to_amount(record.get("amount_minor")),
            "currency": record.get("currency") or "EUR",
            "failure_reason": record.get("failure_reason"),
            "created_at": _iso(record.get("created_at")),
        }

    # ------------------------------------------------------------------ webhooks
    def _webhook_secret(self, scope: str) -> str:
        if scope == "platform":
            return os.environ.get("STRIPE_CONNECT_PLATFORM_WEBHOOK_SECRET", "").strip()
        return os.environ.get("STRIPE_CONNECT_WEBHOOK_SECRET", "").strip()

    def _test_webhook_secret(self, scope: str) -> str:
        if scope == "platform":
            return os.environ.get("STRIPE_CONNECT_TEST_PLATFORM_WEBHOOK_SECRET", "").strip()
        return os.environ.get("STRIPE_CONNECT_TEST_WEBHOOK_SECRET", "").strip()

    def _webhook_candidates(self, scope: str) -> list:
        """Secrets acceptés pour ce webhook, avec le mode de chacun.

        Réel : le secret historique, seulement plateforme ouverte. Test : le
        secret test dédié, ou le secret historique si la clé principale est une
        clé de test (environnement de test). Un événement de test signé avec le
        secret réel, ou l'inverse, est refusé par le contrôle de mode."""
        candidates = []
        main_secret = self._webhook_secret(scope)
        test_secret = self._test_webhook_secret(scope)
        if self.platform_enabled and main_secret:
            candidates.append((self.expected_livemode, main_secret))
        if test_secret:
            candidates.append((False, test_secret))
        elif main_secret and self.expected_livemode is False and (self.platform_enabled or self.test_configured):
            candidates.append((False, main_secret))
        # Dédoublonner en gardant l'ordre.
        seen = set()
        unique = []
        for livemode, secret in candidates:
            if secret not in seen:
                seen.add(secret)
                unique.append((livemode, secret))
        return unique

    async def _test_event_allowed(self, event: Mapping[str, Any]) -> bool:
        """Événement de test : seulement pour une boutique pilote ou un compte
        de test déjà connu de Stockman. Sinon, aucun traitement."""
        data = event.get("data") if isinstance(event.get("data"), Mapping) else {}
        obj = data.get("object") if isinstance(data, Mapping) else {}
        metadata = obj.get("metadata") if isinstance(obj, Mapping) and isinstance(obj.get("metadata"), Mapping) else {}
        account_id = metadata.get("stockman_account_id")
        if account_id:
            account = await self.db.business_accounts.find_one({"account_id": account_id}, {"_id": 0})
            if account and (self.test_pilot_allowed(account) or account.get("ecommerce_stripe_test_pilot") is True):
                return True
        related = event.get("related_object") if isinstance(event.get("related_object"), Mapping) else {}
        stripe_account_id = event.get("account") or related.get("id")
        if stripe_account_id:
            doc = await self.db.stripe_connect_accounts.find_one(
                {"stripe_account_id": stripe_account_id}, {"_id": 0}
            )
            if doc and doc.get("livemode") is False and doc.get("test_pilot") is True:
                return True
        attempt_id = metadata.get("stockman_attempt_id")
        if attempt_id:
            attempt = await self.db.stripe_connect_payments.find_one({"attempt_id": attempt_id}, {"_id": 0})
            if attempt and attempt.get("livemode") is False:
                return True
        return False

    async def handle_webhook(
        self,
        *,
        scope: str,
        payload: bytes,
        signature: str,
        confirm_paid_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]] = None,
    ) -> Dict[str, Any]:
        candidates = self._webhook_candidates(scope)
        if not candidates:
            if not self.platform_enabled:
                raise StripeConnectError("Le paiement en ligne Stripe n'est pas encore ouvert.", 503, "platform_disabled")
            if not self.configured:
                raise StripeConnectError("Stripe Connect n'est pas encore configuré sur le serveur.", 503, "not_configured")
            # Fermé par défaut : un webhook non signé ne confirme jamais un paiement.
            raise StripeConnectError("Secret webhook Stripe Connect absent.", 503, "webhook_secret_missing")
        if not signature:
            raise StripeConnectError("Signature webhook Stripe absente.", 400, "webhook_signature_missing")
        # La construction d'événement ne dépend pas de la clé API, seulement du secret.
        gateway = self.gateway_factory(self.test_secret_key or self.secret_key)
        event = None
        event_livemode = None
        last_error = None
        for livemode, secret in candidates:
            try:
                event = _as_dict(gateway.construct_event(payload, signature, secret))
                event_livemode = livemode
                break
            except StripeConnectError as exc:
                last_error = exc
        if event is None:
            raise last_error or StripeConnectError("Signature webhook Stripe invalide.", 400, "webhook_signature_invalid")
        event_id = str(event.get("id") or "")
        event_type = str(event.get("type") or "")
        if not event_id or not event_type:
            raise StripeConnectError("Événement Stripe invalide.", 400, "webhook_event_invalid")
        if isinstance(event.get("livemode"), bool) and event_livemode is not None and event.get("livemode") != event_livemode:
            raise StripeConnectError("Mode Stripe incohérent pour cet événement.", 400, "livemode_mismatch")
        if event.get("livemode") is False and self.expected_livemode is not False:
            if not await self._test_event_allowed(event):
                # Signature valide mais événement hors boutique pilote : acquitter
                # sans effet. Refuser en 403 fait réessayer Stripe en boucle puis
                # désactiver le webhook test, alors qu'aucun traitement n'est dû.
                return {
                    "ok": True,
                    "ignored": True,
                    "reason": "test_event_outside_pilot",
                    "event_id": event_id,
                    "type": event_type,
                }

        claim = await self._claim_event(event, scope)
        if claim == "processed":
            return {"ok": True, "idempotent": True, "event_id": event_id, "type": event_type}
        try:
            result = await self._process_event(event, scope, confirm_paid_cb=confirm_paid_cb, notify_cb=notify_cb)
        except Exception as exc:
            await self._alert_admin(
                event_type,
                f"Le traitement du webhook Stripe {event_type} a échoué : {str(getattr(exc, 'message', exc))[:300]}",
                f"webhook-failed:{event_id}",
            )
            await self.db.stripe_webhook_events.update_one(
                {"event_id": event_id},
                {
                    "$set": {
                        "status": "failed",
                        "failure_code": getattr(exc, "code", type(exc).__name__),
                        "failure_message": str(getattr(exc, "message", exc))[:300],
                        "updated_at": self.clock(),
                    },
                    "$unset": {"claim_expires_at": ""},
                },
            )
            raise
        if event_type in {"payment_intent.payment_failed", "checkout.session.async_payment_failed",
                          "payout.failed", "refund.failed"} or event_type.startswith("charge.dispute."):
            await self._alert_admin(
                event_type,
                f"Stripe signale {event_type} sur un compte commerçant connecté. "
                "Détail dans Admin, Suivi & stats, supervision Stripe.",
                f"event:{event_id}",
            )
        await self.db.stripe_webhook_events.update_one(
            {"event_id": event_id},
            {
                "$set": {"status": "processed", "processed_at": self.clock(), "updated_at": self.clock()},
                "$unset": {"claim_expires_at": ""},
            },
        )
        return {"ok": True, "idempotent": False, "event_id": event_id, "type": event_type, **result}

    async def _claim_event(self, event: Mapping[str, Any], scope: str) -> str:
        event_id = str(event.get("id"))
        now = self.clock()
        data = event.get("data") if isinstance(event.get("data"), Mapping) else {}
        obj = data.get("object") if isinstance(data, Mapping) else {}
        related = event.get("related_object") if isinstance(event.get("related_object"), Mapping) else {}
        doc = {
            "event_id": event_id,
            "type": event.get("type"),
            "scope": scope,
            "livemode": event.get("livemode"),
            "stripe_account_id": event.get("account") or related.get("id"),
            "object_id": obj.get("id") if isinstance(obj, Mapping) else related.get("id"),
            "status": "processing",
            "attempts": 1,
            "claim_expires_at": now + timedelta(seconds=CLAIM_TTL_SECONDS),
            "received_at": now,
            "updated_at": now,
        }
        try:
            await self.db.stripe_webhook_events.insert_one(doc)
            return "claimed"
        except DuplicateKeyError:
            existing = await self.db.stripe_webhook_events.find_one({"event_id": event_id}, {"_id": 0}) or {}
            if existing.get("status") == "processed":
                return "processed"
            claim_expires = _aware(existing.get("claim_expires_at"))
            if existing.get("status") == "processing" and claim_expires and claim_expires > now:
                raise StripeConnectError("Événement Stripe déjà en traitement.", 409, "webhook_in_progress")
            claimed = await self.db.stripe_webhook_events.find_one_and_update(
                {"event_id": event_id, "status": existing.get("status")},
                {
                    "$set": {
                        "status": "processing",
                        "claim_expires_at": now + timedelta(seconds=CLAIM_TTL_SECONDS),
                        "updated_at": now,
                    },
                    "$inc": {"attempts": 1},
                },
                projection={"_id": 0},
                return_document=ReturnDocument.AFTER,
            )
            if not claimed:
                raise StripeConnectError("Événement Stripe déjà en traitement.", 409, "webhook_in_progress")
            return "claimed"

    async def _process_event(
        self,
        event: Mapping[str, Any],
        scope: str,
        *,
        confirm_paid_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]],
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        event_type = str(event.get("type") or "")
        if scope == "platform":
            return await self._process_platform_event(event, notify_cb=notify_cb)
        data = event.get("data") if isinstance(event.get("data"), Mapping) else {}
        obj = data.get("object") if isinstance(data, Mapping) else {}
        if not isinstance(obj, Mapping):
            return {"ignored": True}
        if event_type in {"checkout.session.completed", "checkout.session.async_payment_succeeded"}:
            return await self._checkout_paid(event, obj, confirm_paid_cb=confirm_paid_cb, notify_cb=notify_cb)
        if event_type in {"checkout.session.expired", "checkout.session.async_payment_failed"}:
            return await self._checkout_closed(event, obj, failed=event_type.endswith("failed"))
        if event_type == "payment_intent.succeeded":
            return await self._payment_intent_paid(event, obj, confirm_paid_cb=confirm_paid_cb, notify_cb=notify_cb)
        if event_type == "payment_intent.processing":
            return await self._payment_intent_processing(event, obj)
        if event_type == "payment_intent.payment_failed":
            return await self._payment_intent_failed(event, obj)
        if event_type == "charge.refunded":
            return await self._charge_refunded(event, obj, notify_cb=notify_cb)
        if event_type in {"refund.failed", "refund.updated", "charge.refund.updated"}:
            return await self._refund_updated(event, obj, notify_cb=notify_cb)
        if event_type.startswith("charge.dispute."):
            return await self._dispute_updated(event, obj, notify_cb=notify_cb)
        if event_type == "payout.failed":
            return await self._payout_failed(event, obj, notify_cb=notify_cb)
        return {"ignored": True}

    async def _process_platform_event(
        self,
        event: Mapping[str, Any],
        *,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        event_type = str(event.get("type") or "")
        related = event.get("related_object") if isinstance(event.get("related_object"), Mapping) else {}
        data = event.get("data") if isinstance(event.get("data"), Mapping) else {}
        obj = data.get("object") if isinstance(data, Mapping) else {}
        stripe_account_id = str(related.get("id") or (obj.get("id") if isinstance(obj, Mapping) else "") or "")
        if not event_type.startswith("v2.core.account") or not stripe_account_id:
            return {"ignored": True}
        connect_doc = await self.db.stripe_connect_accounts.find_one(
            {"stripe_account_id": stripe_account_id}, {"_id": 0}
        )
        if not connect_doc:
            return {"ignored": True, "reason": "unknown_account"}
        account_doc = await self.db.business_accounts.find_one(
            {"account_id": connect_doc.get("account_id")}, {"_id": 0}
        ) or {"account_id": connect_doc.get("account_id"), "owner_user_id": connect_doc.get("owner_user_id")}
        if event_type == "v2.core.account.closed":
            connect_doc = await self._update_connect_doc(
                connect_doc,
                {
                    "closed_at": self.clock(),
                    "enabled": False,
                    "charges_enabled": False,
                    "onboarding_status": "closed",
                },
            )
            await self._sync_mirror(account_doc, connect_doc)
        else:
            connect_doc = await self.sync_account(account_doc, connect_doc)
        if notify_cb and connect_doc.get("card_payments_status") in {"restricted", "rejected"}:
            await notify_cb(
                str(connect_doc.get("owner_user_id") or ""),
                "Action requise sur votre compte Stripe",
                "Stripe demande une vérification pour continuer à encaisser en ligne. Ouvrez les réglages de paiement dans Stockman.",
                "",
            )
        return {"account_synced": True, "card_payments_status": connect_doc.get("card_payments_status")}

    async def _attempt_for_session(self, session: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
        metadata = session.get("metadata") if isinstance(session.get("metadata"), Mapping) else {}
        attempt_id = metadata.get("stockman_attempt_id")
        if attempt_id:
            attempt = await self.db.stripe_connect_payments.find_one({"attempt_id": attempt_id}, {"_id": 0})
            if attempt:
                return attempt
        return await self.db.stripe_connect_payments.find_one(
            {"checkout_session_id": session.get("id")}, {"_id": 0}
        )

    @staticmethod
    def _method_type(obj: Mapping[str, Any], *, from_payment_intent: bool = False) -> Optional[str]:
        """Moyen réellement utilisé, quand Stripe le dit sans ambiguïté.

        La liste payment_method_types d'une session Checkout contient les moyens proposés,
        pas celui choisi : elle n'est lue que sur un PaymentIntent, où elle désigne le moyen
        du paiement. Sur une charge, payment_method_details.type fait foi."""
        details = obj.get("payment_method_details")
        if isinstance(details, Mapping) and details.get("type"):
            return str(details["type"])
        if from_payment_intent:
            types = obj.get("payment_method_types")
            if isinstance(types, (list, tuple)) and types:
                return str(types[0])
        return None

    def _validate_session(
        self,
        event: Mapping[str, Any],
        session: Mapping[str, Any],
        attempt: Mapping[str, Any],
        *,
        paid: bool,
    ) -> None:
        metadata = session.get("metadata") if isinstance(session.get("metadata"), Mapping) else {}
        checks = [
            session.get("payment_status") == ("paid" if paid else "unpaid"),
            session.get("mode") == "payment",
            str(session.get("currency") or "").lower() == "eur",
            int(session.get("amount_total") or -1) == int(attempt.get("amount_minor") or -2),
            metadata.get("stockman_order_id") == attempt.get("order_id"),
            metadata.get("stockman_account_id") == attempt.get("account_id"),
            metadata.get("stockman_attempt_id") == attempt.get("attempt_id"),
            not event.get("account") or event.get("account") == attempt.get("stripe_account_id"),
            not isinstance(session.get("livemode"), bool) or not isinstance(attempt.get("livemode"), bool) or session.get("livemode") == attempt.get("livemode"),
        ]
        if not all(checks):
            raise StripeConnectError("Paiement Stripe incohérent avec la commande.", 400, "stripe_payment_mismatch")

    async def _checkout_paid(
        self,
        event: Mapping[str, Any],
        session: Mapping[str, Any],
        *,
        confirm_paid_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]],
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_session(session)
        if not attempt:
            raise StripeConnectError("Tentative de paiement Stripe introuvable.", 404, "stripe_attempt_not_found")
        if session.get("payment_status") == "unpaid" and event.get("type") == "checkout.session.completed":
            # Moyen à confirmation différée (par exemple un prélèvement SEPA) : la session est
            # terminée mais l'argent n'est pas confirmé. La commande reste en attente jusqu'au
            # webhook async_payment_succeeded ; le retour du client ne confirme jamais rien.
            self._validate_session(event, session, attempt, paid=False)
            return await self._mark_processing(
                attempt,
                payment_intent_id=session.get("payment_intent"),
                method_type=self._method_type(session),
            )
        self._validate_session(event, session, attempt, paid=True)
        return await self._record_paid_attempt(
            attempt,
            payment_intent_id=session.get("payment_intent"),
            charge_id=None,
            method_type=self._method_type(session),
            confirm_paid_cb=confirm_paid_cb,
            notify_cb=notify_cb,
        )

    async def _mark_processing(
        self,
        attempt: Mapping[str, Any],
        *,
        payment_intent_id: Any,
        method_type: Optional[str],
    ) -> Dict[str, Any]:
        if attempt.get("status") == "paid":
            return {"order_id": attempt.get("order_id"), "paid": True, "processing": False}
        now = self.clock()
        attempt_updates: Dict[str, Any] = {"status": "processing", "updated_at": now}
        if payment_intent_id:
            attempt_updates["payment_intent_id"] = payment_intent_id
        if method_type:
            attempt_updates["method_type"] = method_type
        # active_order_id est conservé : aucune deuxième session tant que Stripe n'a pas tranché.
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")}, {"$set": attempt_updates}
        )
        order_updates: Dict[str, Any] = {"payment.checkout_status": "processing", "updated_at": now}
        if method_type:
            order_updates["payment.method_type"] = method_type
        await self.db.ecommerce_orders.update_one(
            {"order_id": attempt.get("order_id"), "payment.status": ecommerce_payment.AWAITING},
            {"$set": order_updates},
        )
        return {
            "order_id": attempt.get("order_id"),
            "paid": False,
            "processing": True,
            "checkout_status": "processing",
        }

    async def _attempt_for_intent(self, payment_intent: Mapping[str, Any]) -> Optional[Dict[str, Any]]:
        metadata = payment_intent.get("metadata") if isinstance(payment_intent.get("metadata"), Mapping) else {}
        if metadata.get("stockman_attempt_id"):
            attempt = await self.db.stripe_connect_payments.find_one(
                {"attempt_id": metadata.get("stockman_attempt_id")}, {"_id": 0}
            )
            if attempt:
                return attempt
        if payment_intent.get("id"):
            return await self.db.stripe_connect_payments.find_one(
                {"payment_intent_id": payment_intent.get("id")}, {"_id": 0}
            )
        return None

    async def _payment_intent_processing(
        self, event: Mapping[str, Any], payment_intent: Mapping[str, Any]
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_intent(payment_intent)
        if not attempt:
            return {"ignored": True, "reason": "unknown_payment_intent"}
        if event.get("account") and event.get("account") != attempt.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        return await self._mark_processing(
            attempt,
            payment_intent_id=payment_intent.get("id"),
            method_type=self._method_type(payment_intent, from_payment_intent=True),
        )

    async def _payment_intent_paid(
        self,
        event: Mapping[str, Any],
        payment_intent: Mapping[str, Any],
        *,
        confirm_paid_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]] = None,
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_intent(payment_intent)
        if not attempt:
            return {"ignored": True, "reason": "unknown_payment_intent"}
        checks = [
            payment_intent.get("status") == "succeeded",
            str(payment_intent.get("currency") or "").lower() == "eur",
            int(payment_intent.get("amount_received") or payment_intent.get("amount") or -1)
            == int(attempt.get("amount_minor") or -2),
            not event.get("account") or event.get("account") == attempt.get("stripe_account_id"),
            not isinstance(payment_intent.get("livemode"), bool)
            or not isinstance(attempt.get("livemode"), bool)
            or payment_intent.get("livemode") == attempt.get("livemode"),
        ]
        if not all(checks):
            raise StripeConnectError("Paiement Stripe incohérent avec la commande.", 400, "stripe_payment_mismatch")
        return await self._record_paid_attempt(
            attempt,
            payment_intent_id=payment_intent.get("id"),
            charge_id=payment_intent.get("latest_charge"),
            method_type=self._method_type(payment_intent, from_payment_intent=True),
            confirm_paid_cb=confirm_paid_cb,
            notify_cb=notify_cb,
        )

    async def _record_paid_attempt(
        self,
        attempt: Mapping[str, Any],
        *,
        payment_intent_id: Any,
        charge_id: Any,
        method_type: Optional[str] = None,
        confirm_paid_cb: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]] = None,
    ) -> Dict[str, Any]:
        order_id = str(attempt.get("order_id") or "")
        order = await self.db.ecommerce_orders.find_one({"order_id": order_id}, {"_id": 0})
        if not order:
            raise StripeConnectError("Commande Stripe introuvable.", 404, "order_not_found")
        paid_attempt = await self._paid_attempt(order_id)
        duplicate = bool(
            paid_attempt
            and paid_attempt.get("attempt_id") != attempt.get("attempt_id")
            and paid_attempt.get("payment_intent_id") != payment_intent_id
        )
        cancelled = order.get("status") in ecommerce_payment.CLOSED_WITHOUT_SALE
        if duplicate or cancelled:
            return await self._refund_unexpected_payment(
                attempt,
                payment_intent_id=payment_intent_id,
                reason="duplicate" if duplicate else "requested_by_customer",
                notify_cb=notify_cb,
            )

        now = self.clock()
        # Le moyen précis peut n'arriver qu'avec le PaymentIntent, après la session : ne jamais
        # écraser un moyen déjà connu par une valeur absente.
        known_method_type = method_type or attempt.get("method_type")
        attempt_updates: Dict[str, Any] = {
            "status": "paid",
            "payment_intent_id": payment_intent_id or attempt.get("payment_intent_id"),
            "charge_id": charge_id or attempt.get("charge_id"),
            "paid_at": attempt.get("paid_at") or now,
            "updated_at": now,
        }
        if known_method_type:
            attempt_updates["method_type"] = known_method_type
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {"$set": attempt_updates, "$unset": {"active_order_id": "", "checkout_url": ""}},
        )
        order_updates: Dict[str, Any] = {
            "payment.amount_minor": int(attempt.get("amount_minor") or 0),
            "payment.currency": "EUR",
            "payment.checkout_status": "paid",
            "payment.payment_intent_id": payment_intent_id,
            "updated_at": now,
        }
        if known_method_type:
            order_updates["payment.method_type"] = known_method_type
        await self.db.ecommerce_orders.update_one({"order_id": order_id}, {"$set": order_updates})
        fresh_order = await self.db.ecommerce_orders.find_one({"order_id": order_id}, {"_id": 0}) or order
        if confirm_paid_cb:
            await confirm_paid_cb(fresh_order)
        fresh_order = await self.db.ecommerce_orders.find_one({"order_id": order_id}, {"_id": 0}) or fresh_order
        if notify_cb and (fresh_order.get("payment") or {}).get("status") == ecommerce_payment.PAID:
            await notify_cb(
                str(attempt.get("owner_user_id") or ""),
                "Paiement en ligne confirmé",
                f"La commande {fresh_order.get('order_number') or order_id} a été payée en ligne via Stripe.",
                order_id,
            )
        return {"order_id": order_id, "paid": True}

    async def _refund_unexpected_payment(
        self,
        attempt: Mapping[str, Any],
        *,
        payment_intent_id: Any,
        reason: str,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        if attempt.get("status") in {"duplicate_refunded", "cancelled_refunded"}:
            return {"order_id": attempt.get("order_id"), "unexpected_payment_refunded": True, "idempotent": True}
        gateway = self._gateway_for_attempt(attempt)
        idempotency_key = f"unexpected-{attempt.get('attempt_id')}"
        refund = _as_dict(
            await _maybe_await(
                gateway.create_refund(
                    {
                        "payment_intent": payment_intent_id,
                        "amount": int(attempt.get("amount_minor") or 0),
                        "reason": reason,
                        "metadata": {
                            "stockman_order_id": str(attempt.get("order_id") or ""),
                            "stockman_attempt_id": str(attempt.get("attempt_id") or ""),
                            "stockman_unexpected_payment": "true",
                        },
                    },
                    stripe_account_id=str(attempt.get("stripe_account_id") or ""),
                    idempotency_key=idempotency_key,
                )
            )
        )
        status = "duplicate_refunded" if reason == "duplicate" else "cancelled_refunded"
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {
                "$set": {
                    "status": status,
                    "payment_intent_id": payment_intent_id,
                    "unexpected_refund_id": refund.get("id"),
                    "unexpected_refund_status": refund.get("status"),
                    "updated_at": self.clock(),
                },
                "$unset": {"active_order_id": "", "checkout_url": ""},
            },
        )
        if notify_cb:
            await notify_cb(
                str(attempt.get("owner_user_id") or ""),
                "Paiement Stripe remboursé automatiquement",
                "Un paiement en ligne en double ou sur une commande annulée a été remboursé automatiquement au client.",
                str(attempt.get("order_id") or ""),
            )
        return {"order_id": attempt.get("order_id"), "unexpected_payment_refunded": True}

    async def _checkout_closed(
        self, event: Mapping[str, Any], session: Mapping[str, Any], *, failed: bool
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_session(session)
        if not attempt or attempt.get("status") == "paid":
            return {"ignored": True}
        if event.get("account") and event.get("account") != attempt.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        status = "failed" if failed else "expired"
        await self._release_attempt(attempt, status)
        await self.db.ecommerce_orders.update_one(
            {"order_id": attempt.get("order_id"), "payment.status": ecommerce_payment.AWAITING},
            {"$set": {"payment.checkout_status": status, "updated_at": self.clock()}},
        )
        return {"order_id": attempt.get("order_id"), "checkout_status": status}

    async def _payment_intent_failed(self, event: Mapping[str, Any], payment_intent: Mapping[str, Any]) -> Dict[str, Any]:
        attempt = await self._attempt_for_intent(payment_intent)
        if not attempt or attempt.get("status") == "paid":
            return {"ignored": True}
        if event.get("account") and event.get("account") != attempt.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        error = payment_intent.get("last_payment_error") if isinstance(payment_intent.get("last_payment_error"), Mapping) else {}
        if attempt.get("status") == "processing":
            # Échec d'un moyen différé (prélèvement rejeté, par exemple) : libérer la commande
            # pour que le client puisse payer autrement. Pendant une session encore ouverte,
            # au contraire, le client peut réessayer dans la même session : on ne libère pas.
            await self._release_attempt(attempt, "failed", last_failure_code=error.get("code"))
            await self.db.ecommerce_orders.update_one(
                {"order_id": attempt.get("order_id"), "payment.status": ecommerce_payment.AWAITING},
                {"$set": {"payment.checkout_status": "failed", "updated_at": self.clock()}},
            )
            return {"order_id": attempt.get("order_id"), "payment_failed": True, "checkout_status": "failed"}
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {"$set": {"last_failure_code": error.get("code"), "updated_at": self.clock()}},
        )
        await self.db.ecommerce_orders.update_one(
            {"order_id": attempt.get("order_id"), "payment.status": ecommerce_payment.AWAITING},
            {"$set": {"payment.checkout_status": "payment_failed", "updated_at": self.clock()}},
        )
        return {"order_id": attempt.get("order_id"), "payment_failed": True}

    async def _attempt_for_payment_intent(self, payment_intent_id: Any) -> Optional[Dict[str, Any]]:
        if not payment_intent_id:
            return None
        attempts = await self.db.stripe_connect_payments.find(
            {"payment_intent_id": payment_intent_id}, {"_id": 0}
        ).sort("created_at", -1).to_list(20)
        paid = [item for item in attempts if item.get("status") == "paid"]
        return (paid or attempts or [None])[0]

    async def _charge_refunded(
        self,
        event: Mapping[str, Any],
        charge: Mapping[str, Any],
        *,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_payment_intent(charge.get("payment_intent"))
        if not attempt:
            return {"ignored": True, "reason": "unknown_charge"}
        if event.get("account") and event.get("account") != attempt.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        paid_minor = int(attempt.get("amount_minor") or 0)
        refunded_minor = max(0, min(paid_minor, int(charge.get("amount_refunded") or 0)))
        order = await self.db.ecommerce_orders.find_one({"order_id": attempt.get("order_id")}, {"_id": 0}) or {}
        current_refunded = int((order.get("payment") or {}).get("refunded_amount_minor") or 0)
        # Une réservation locale en cours peut être en avance sur le cumul Stripe ; ne pas la faire reculer.
        effective_refunded = max(current_refunded, refunded_minor)
        refund_status = "none" if effective_refunded == 0 else "full" if effective_refunded >= paid_minor else "partial"
        method_type = self._method_type(charge) or attempt.get("method_type")
        attempt_updates: Dict[str, Any] = {
            "charge_id": charge.get("id"),
            "refunded_amount_minor": effective_refunded,
            "updated_at": self.clock(),
        }
        if method_type:
            attempt_updates["method_type"] = method_type
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")}, {"$set": attempt_updates}
        )
        order_updates: Dict[str, Any] = {
            "payment.refunded_amount_minor": effective_refunded,
            "payment.refund_status": refund_status,
        }
        if method_type:
            order_updates["payment.method_type"] = method_type
        await self.db.ecommerce_orders.update_one(
            {"order_id": attempt.get("order_id")},
            {
                "$set": {
                    **order_updates,
                    "updated_at": self.clock(),
                }
            },
        )
        if notify_cb:
            await notify_cb(
                str(attempt.get("owner_user_id") or ""),
                "Remboursement Stripe enregistré",
                f"Le remboursement de la commande {order.get('order_number') or attempt.get('order_id')} a été enregistré par Stripe.",
                str(attempt.get("order_id") or ""),
            )
        return {"order_id": attempt.get("order_id"), "refund_status": refund_status}

    async def _refund_updated(
        self,
        event: Mapping[str, Any],
        refund: Mapping[str, Any],
        *,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        metadata = refund.get("metadata") if isinstance(refund.get("metadata"), Mapping) else {}
        record = None
        if metadata.get("stockman_refund_record_id"):
            record = await self.db.stripe_connect_refunds.find_one(
                {"refund_record_id": metadata.get("stockman_refund_record_id")}, {"_id": 0}
            )
        if not record and refund.get("id"):
            record = await self.db.stripe_connect_refunds.find_one(
                {"stripe_refund_id": refund.get("id")}, {"_id": 0}
            )
        if not record:
            return {"ignored": True, "reason": "unknown_refund"}
        if event.get("account") and event.get("account") != record.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        status = str(refund.get("status") or record.get("status") or "pending")
        await self.db.stripe_connect_refunds.update_one(
            {"refund_record_id": record.get("refund_record_id")},
            {
                "$set": {
                    "stripe_refund_id": refund.get("id") or record.get("stripe_refund_id"),
                    "charge_id": refund.get("charge") or record.get("charge_id"),
                    "status": status,
                    "failure_reason": refund.get("failure_reason"),
                    "updated_at": self.clock(),
                }
            },
        )
        if status in {"failed", "canceled"} and not record.get("reservation_rolled_back"):
            order = await self.db.ecommerce_orders.find_one({"order_id": record.get("order_id")}, {"_id": 0}) or {}
            payment = order.get("payment") or {}
            attempt = await self._paid_attempt(str(record.get("order_id") or "")) or {}
            paid_minor = int(attempt.get("amount_minor") or payment.get("amount_minor") or 0)
            previous = max(0, int(payment.get("refunded_amount_minor") or 0) - int(record.get("amount_minor") or 0))
            await self._rollback_refund_reservation(
                order, previous, paid_minor, str(record.get("idempotency_key") or "")
            )
            await self.db.stripe_connect_refunds.update_one(
                {"refund_record_id": record.get("refund_record_id")},
                {"$set": {"reservation_rolled_back": True, "updated_at": self.clock()}},
            )
            if notify_cb:
                await notify_cb(
                    str(record.get("owner_user_id") or ""),
                    "Remboursement Stripe échoué",
                    "Stripe n'a pas pu terminer un remboursement. Vérifiez la commande et votre espace Stripe.",
                    str(record.get("order_id") or ""),
                )
        return {"order_id": record.get("order_id"), "refund_status": status}

    async def _dispute_updated(
        self,
        event: Mapping[str, Any],
        dispute: Mapping[str, Any],
        *,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        attempt = await self._attempt_for_payment_intent(dispute.get("payment_intent"))
        if not attempt and dispute.get("charge"):
            attempt = await self.db.stripe_connect_payments.find_one(
                {"charge_id": dispute.get("charge")}, {"_id": 0}
            )
        if not attempt:
            return {"ignored": True, "reason": "unknown_dispute"}
        if event.get("account") and event.get("account") != attempt.get("stripe_account_id"):
            raise StripeConnectError("Compte Stripe incohérent.", 400, "stripe_account_mismatch")
        status = str(dispute.get("status") or "open")
        await self.db.stripe_connect_payments.update_one(
            {"attempt_id": attempt.get("attempt_id")},
            {
                "$set": {
                    "dispute_id": dispute.get("id"),
                    "dispute_status": status,
                    "dispute_reason": dispute.get("reason"),
                    "dispute_amount_minor": dispute.get("amount"),
                    "updated_at": self.clock(),
                }
            },
        )
        await self.db.ecommerce_orders.update_one(
            {"order_id": attempt.get("order_id")},
            {
                "$set": {
                    "payment.dispute_status": status,
                    "payment.dispute_reason": dispute.get("reason"),
                    "payment.dispute_amount_minor": dispute.get("amount"),
                    "updated_at": self.clock(),
                }
            },
        )
        if notify_cb and str(event.get("type") or "").endswith(".created"):
            await notify_cb(
                str(attempt.get("owner_user_id") or ""),
                "Litige de paiement Stripe",
                "Un client conteste un paiement en ligne. Ouvrez votre espace Stripe pour répondre dans le délai indiqué.",
                str(attempt.get("order_id") or ""),
            )
        return {"order_id": attempt.get("order_id"), "dispute_status": status}

    async def _payout_failed(
        self,
        event: Mapping[str, Any],
        payout: Mapping[str, Any],
        *,
        notify_cb: Optional[Callable[[str, str, str, str], Awaitable[None]]],
    ) -> Dict[str, Any]:
        stripe_account_id = str(event.get("account") or "")
        connect_doc = await self.db.stripe_connect_accounts.find_one(
            {"stripe_account_id": stripe_account_id}, {"_id": 0}
        )
        if not connect_doc:
            return {"ignored": True, "reason": "unknown_account"}
        await self._update_connect_doc(
            connect_doc,
            {
                "payouts_enabled": False,
                "payout_failure_code": payout.get("failure_code"),
                "payout_failed_at": self.clock(),
            },
        )
        if notify_cb:
            await notify_cb(
                str(connect_doc.get("owner_user_id") or ""),
                "Versement Stripe échoué",
                "Un versement Stripe vers votre compte bancaire a échoué. Vérifiez vos coordonnées bancaires dans votre espace Stripe.",
                "",
            )
        return {"payout_failed": True}


async def ensure_stripe_connect_indexes(db: Any) -> None:
    await StripeConnectService(db).ensure_indexes()
