# -*- coding: utf-8 -*-
"""Service Stripe Terminal Tap to Pay NFC pour la caisse mobile Stockman.

Permet aux commerçants éligibles (France et Zone euro, en EUR) d'encaisser par
carte sans contact, Apple Pay et Google Pay directement sur leur smartphone,
sans TPE physique et sans coût fixe, via leur compte Stripe Connect Express.

Garde-fous :
- Éligibilité stricte : pays dans TAP_TO_PAY_COUNTRIES et devise EUR.
- Aucune exposition pour le Sénégal / UEMOA ni hors Zone euro.
- Aucune adresse fictive : la Location Stripe exige une adresse réelle de
  boutique (saisie par le commerçant ou extraite de la fiche boutique).
- Vérification serveur systématique du PaymentIntent (statut succeeded, montant
  reçu suffisant, correspondance account_id) avant d'enregistrer une vente payée.
"""

from __future__ import annotations

import hashlib
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Mapping, Optional, Tuple

import ecommerce_payment
from services.stripe_connect_service import (
    StripeConnectError,
    StripeConnectService,
    amount_to_minor,
    minor_to_amount,
)

logger = logging.getLogger("stockman.tap_to_pay")

TAP_TO_PAY_COUNTRIES = frozenset({
    "FR", "BE", "DE", "AT", "ES", "IT", "PT", "NL", "IE", "FI", "LU",
    "EE", "LT", "LV", "SK", "SI", "CY", "MT", "GR", "HR", "BG",
})

TAP_TO_PAY_MIN_AMOUNT_MINOR = 50  # 0,50 € minimum Stripe

# Code postal européen (4 à 5 chiffres) suivi du nom de ville.
_EU_ADDRESS_RE = re.compile(
    r"(?P<street>.+?)[,\n;\s]+(?P<postal>\d{4,5})\s+(?P<city>[^\d,;\n]{2,60})",
    re.DOTALL,
)


def _clean(value: Any, limit: int = 160) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _normalize_country(account_doc: Optional[Mapping[str, Any]]) -> str:
    if not account_doc:
        return ""
    return str(account_doc.get("country_code") or "").strip().upper()


def _normalize_currency(account_doc: Optional[Mapping[str, Any]]) -> str:
    if not account_doc:
        return ""
    return str(account_doc.get("currency") or "").strip().upper()


def extract_store_terminal_address(
    store_doc: Optional[Mapping[str, Any]],
    country_code: str,
) -> Optional[Dict[str, str]]:
    """Extrait une adresse postale réelle de boutique pour Stripe Terminal.

    Retourne None si la rue, le code postal ou la ville manque : aucune adresse
    fictive n'est jamais inventée.
    """
    if not store_doc:
        return None
    fallback_country = str(country_code or store_doc.get("invoice_country_code") or "").strip().upper()
    display_name = _clean(
        (store_doc.get("tap_to_pay_address") or {}).get("display_name")
        or store_doc.get("receipt_business_name")
        or store_doc.get("invoice_business_name")
        or store_doc.get("name"),
        100,
    )

    explicit = store_doc.get("tap_to_pay_address")
    if isinstance(explicit, Mapping):
        line1 = _clean(explicit.get("line1"), 120)
        postal_code = _clean(explicit.get("postal_code"), 16)
        city = _clean(explicit.get("city"), 80)
        country = str(explicit.get("country") or fallback_country).strip().upper()[:2]
        if len(line1) >= 3 and len(postal_code) >= 4 and len(city) >= 2 and len(country) == 2:
            result = {
                "line1": line1,
                "postal_code": postal_code,
                "city": city,
                "country": country,
            }
            if display_name:
                result["display_name"] = display_name
            return result

    for field in ("address", "invoice_business_address"):
        raw = str(store_doc.get(field) or "").strip()
        if not raw:
            continue
        match = _EU_ADDRESS_RE.search(raw)
        if not match:
            continue
        line1 = _clean(match.group("street").strip(" ,;-"), 120)
        postal_code = _clean(match.group("postal"), 16)
        city = _clean(match.group("city").strip(" ,;-"), 80)
        if len(line1) >= 3 and len(postal_code) >= 4 and len(city) >= 2 and len(fallback_country) == 2:
            result = {
                "line1": line1,
                "postal_code": postal_code,
                "city": city,
                "country": fallback_country,
            }
            if display_name:
                result["display_name"] = display_name
            return result

    return None


def _location_cache_key(stripe_account_id: str, livemode: bool) -> str:
    return f"{stripe_account_id}:{'live' if livemode else 'test'}"


def _extract_card_details(pi: Mapping[str, Any]) -> Dict[str, Optional[str]]:
    latest_charge = pi.get("latest_charge")
    if not isinstance(latest_charge, Mapping):
        return {
            "card_brand": None,
            "card_last4": None,
            "application_preferred_name": None,
            "dedicated_file_name": None,
            "application_cryptogram": None,
        }
    pmd = latest_charge.get("payment_method_details") or {}
    if not isinstance(pmd, Mapping):
        pmd = {}
    card_present = pmd.get("card_present") or pmd.get("interac_present") or pmd.get("card") or {}
    if not isinstance(card_present, Mapping):
        card_present = {}
    receipt = card_present.get("receipt") or {}
    if not isinstance(receipt, Mapping):
        receipt = {}
    brand = _clean(card_present.get("brand"), 32) or None
    last4 = _clean(card_present.get("last4"), 4) or None
    return {
        "card_brand": brand,
        "card_last4": last4,
        "application_preferred_name": _clean(receipt.get("application_preferred_name"), 64) or None,
        "dedicated_file_name": _clean(receipt.get("dedicated_file_name"), 64) or None,
        "application_cryptogram": _clean(receipt.get("application_cryptogram"), 64) or None,
    }


def _reason_message(reason_code: str) -> str:
    messages = {
        "ready": "Tap to Pay NFC est prêt à encaisser sur smartphone.",
        "country_not_eligible": "Tap to Pay NFC est réservé aux boutiques de la zone euro en euros (EUR).",
        "platform_disabled": "L'encaissement Stripe n'est pas encore ouvert sur la plateforme.",
        "stripe_not_connected": "Activez votre compte Stripe Connect dans Réglages pour encaisser par carte sans contact.",
        "stripe_onboarding_incomplete": "Finalisez la vérification de votre compte Stripe pour activer les encaissements sans contact.",
        "stripe_disabled": "Les paiements Stripe sont désactivés dans vos réglages boutique.",
        "store_address_required": "Renseignez l'adresse complète de votre boutique (rue, code postal, ville) pour activer Tap to Pay NFC.",
    }
    return messages.get(reason_code, "Tap to Pay NFC n'est pas disponible pour le moment.")


class TapToPayService:
    """Orchestre Stripe Terminal Tap to Pay sur le compte Stripe Connect du commerçant."""

    def __init__(self, db: Any, stripe_connect_service: StripeConnectService):
        self.db = db
        self.stripe_connect = stripe_connect_service

    def is_eligible(self, account_doc: Optional[Mapping[str, Any]]) -> Tuple[bool, str, str]:
        country = _normalize_country(account_doc)
        currency = _normalize_currency(account_doc)
        if not account_doc:
            return False, country, currency
        eligible = (
            country in TAP_TO_PAY_COUNTRIES
            and currency == "EUR"
            and ecommerce_payment.stripe_eligible(account_doc)
        )
        return eligible, country, currency

    async def status(
        self,
        account_doc: Optional[Mapping[str, Any]],
        store_doc: Optional[Mapping[str, Any]],
    ) -> Dict[str, Any]:
        eligible, country, currency = self.is_eligible(account_doc)
        if not eligible or not account_doc:
            return {
                "eligible": False,
                "ready": False,
                "platform_enabled": False,
                "stripe_connected": False,
                "charges_enabled": False,
                "stripe_enabled": False,
                "livemode": None,
                "test_pilot": False,
                "country_code": country or None,
                "currency": currency or None,
                "address_complete": False,
                "store_address": None,
                "location_id": None,
                "reason_code": "country_not_eligible",
                "reason_message": _reason_message("country_not_eligible"),
                "min_amount_eur": 0.5,
                "ios_entitlement_required": True,
            }

        stripe_status = await self.stripe_connect.status(account_doc, refresh=False)
        connect_doc = await self.stripe_connect.get_connect_doc(account_doc)
        stripe_account_id = str((connect_doc or {}).get("stripe_account_id") or "")
        livemode = stripe_status.get("livemode")
        test_pilot = bool(stripe_status.get("test_pilot"))
        platform_enabled = bool(stripe_status.get("platform_enabled") or test_pilot)
        stripe_connected = bool(stripe_status.get("connected"))
        charges_enabled = bool(stripe_status.get("charges_enabled"))
        stripe_enabled = bool(stripe_status.get("enabled"))
        stripe_available = bool(stripe_status.get("stripe_available"))

        store_address = extract_store_terminal_address(store_doc, country)
        address_complete = store_address is not None

        location_id: Optional[str] = None
        if stripe_account_id and isinstance(livemode, bool) and store_doc:
            cache = store_doc.get("stripe_terminal_location_ids") or {}
            if isinstance(cache, Mapping):
                location_id = cache.get(_location_cache_key(stripe_account_id, livemode)) or None

        if not platform_enabled:
            reason_code = "platform_disabled"
        elif not stripe_connected:
            reason_code = "stripe_not_connected"
        elif not charges_enabled:
            reason_code = "stripe_onboarding_incomplete"
        elif not stripe_enabled or not stripe_available:
            reason_code = "stripe_disabled"
        elif not address_complete:
            reason_code = "store_address_required"
        else:
            reason_code = "ready"

        return {
            "eligible": True,
            "ready": reason_code == "ready",
            "platform_enabled": platform_enabled,
            "stripe_connected": stripe_connected,
            "charges_enabled": charges_enabled,
            "stripe_enabled": stripe_enabled,
            "livemode": livemode,
            "test_pilot": test_pilot,
            "country_code": country,
            "currency": currency,
            "address_complete": address_complete,
            "store_address": store_address,
            "location_id": location_id,
            "reason_code": reason_code,
            "reason_message": _reason_message(reason_code),
            "min_amount_eur": 0.5,
            "ios_entitlement_required": True,
        }

    async def save_store_location_address(
        self,
        store_doc: Mapping[str, Any],
        *,
        display_name: Optional[str],
        line1: str,
        postal_code: str,
        city: str,
        country_code: str,
    ) -> Dict[str, Any]:
        store_id = str(store_doc.get("store_id") or "")
        if not store_id:
            raise StripeConnectError("Boutique active introuvable.", 404, "store_not_found")
        clean_line1 = _clean(line1, 120)
        clean_postal = _clean(postal_code, 16)
        clean_city = _clean(city, 80)
        clean_country = str(country_code or "").strip().upper()[:2]
        clean_name = _clean(display_name or store_doc.get("name"), 100)
        if len(clean_line1) < 3:
            raise StripeConnectError("Indiquez la rue complète de la boutique.", 422, "address_line1_invalid")
        if len(clean_postal) < 4:
            raise StripeConnectError("Indiquez un code postal valide.", 422, "address_postal_invalid")
        if len(clean_city) < 2:
            raise StripeConnectError("Indiquez la ville de la boutique.", 422, "address_city_invalid")
        if clean_country not in TAP_TO_PAY_COUNTRIES:
            raise StripeConnectError(
                "Tap to Pay NFC est réservé aux boutiques de la zone euro.",
                422,
                "country_not_eligible",
            )
        address_payload = {
            "display_name": clean_name or "Boutique",
            "line1": clean_line1,
            "postal_code": clean_postal,
            "city": clean_city,
            "country": clean_country,
            "updated_at": datetime.now(timezone.utc),
        }
        await self.db.stores.update_one(
            {"store_id": store_id},
            {
                "$set": {"tap_to_pay_address": address_payload},
                "$unset": {"stripe_terminal_location_ids": ""},
            },
        )
        updated = dict(store_doc)
        updated["tap_to_pay_address"] = address_payload
        updated.pop("stripe_terminal_location_ids", None)
        return updated

    async def _require_ready_gateway(
        self,
        account_doc: Mapping[str, Any],
    ) -> Tuple[Dict[str, Any], Any, bool, str]:
        eligible, country, _currency = self.is_eligible(account_doc)
        if not eligible:
            raise StripeConnectError(_reason_message("country_not_eligible"), 422, "country_not_eligible")
        connect_doc = await self.stripe_connect.get_connect_doc(account_doc)
        stripe_status = self.stripe_connect.status_view(account_doc, connect_doc)
        if not stripe_status.get("platform_enabled") and not stripe_status.get("test_pilot"):
            raise StripeConnectError(_reason_message("platform_disabled"), 503, "platform_disabled")
        if not stripe_status.get("connected"):
            raise StripeConnectError(_reason_message("stripe_not_connected"), 409, "stripe_not_connected")
        if not stripe_status.get("charges_enabled"):
            raise StripeConnectError(
                _reason_message("stripe_onboarding_incomplete"), 409, "stripe_onboarding_incomplete"
            )
        if not stripe_status.get("enabled") or not stripe_status.get("stripe_available"):
            raise StripeConnectError(_reason_message("stripe_disabled"), 409, "stripe_disabled")
        gateway = self.stripe_connect._gateway_for(account_doc, connect_doc)
        livemode = bool(stripe_status.get("livemode"))
        return dict(connect_doc or {}), gateway, livemode, country

    async def ensure_location(
        self,
        account_doc: Mapping[str, Any],
        store_doc: Optional[Mapping[str, Any]],
    ) -> Tuple[str, Dict[str, Any], Any, bool]:
        if not store_doc or not store_doc.get("store_id"):
            raise StripeConnectError("Boutique active introuvable.", 404, "store_not_found")
        connect_doc, gateway, livemode, country = await self._require_ready_gateway(account_doc)
        stripe_account_id = str(connect_doc.get("stripe_account_id") or "")
        store_id = str(store_doc.get("store_id") or "")
        account_id = str(account_doc.get("account_id") or "")
        cache_key = _location_cache_key(stripe_account_id, livemode)

        existing_cache = store_doc.get("stripe_terminal_location_ids") or {}
        if isinstance(existing_cache, Mapping):
            cached_id = existing_cache.get(cache_key)
            if isinstance(cached_id, str) and cached_id.startswith("tml_"):
                return cached_id, connect_doc, gateway, livemode

        address = extract_store_terminal_address(store_doc, country)
        if not address:
            raise StripeConnectError(
                _reason_message("store_address_required"), 422, "store_address_required"
            )

        listed = await gateway.list_terminal_locations(stripe_account_id=stripe_account_id, limit=20)
        items = listed.get("data") if isinstance(listed, Mapping) else None
        location_id: Optional[str] = None
        if isinstance(items, list):
            for loc in items:
                if not isinstance(loc, Mapping):
                    continue
                meta = loc.get("metadata") or {}
                if isinstance(meta, Mapping) and meta.get("stockman_store_id") == store_id:
                    cand_id = str(loc.get("id") or "")
                    if cand_id.startswith("tml_"):
                        location_id = cand_id
                        break

        if not location_id:
            display_name = _clean(address.get("display_name") or store_doc.get("name") or "Boutique", 100)
            created = await gateway.create_terminal_location(
                {
                    "display_name": display_name,
                    "address": {
                        "line1": address["line1"],
                        "postal_code": address["postal_code"],
                        "city": address["city"],
                        "country": address["country"],
                    },
                    "metadata": {
                        "stockman_store_id": store_id,
                        "stockman_account_id": account_id,
                    },
                },
                stripe_account_id=stripe_account_id,
            )
            location_id = str(created.get("id") or "")
            if not location_id:
                raise StripeConnectError(
                    "Impossible d'enregistrer le point de vente auprès de Stripe.",
                    502,
                    "terminal_location_failed",
                )

        await self.db.stores.update_one(
            {"store_id": store_id},
            {"$set": {f"stripe_terminal_location_ids.{cache_key}": location_id}},
        )
        return location_id, connect_doc, gateway, livemode

    async def create_connection_token(
        self,
        account_doc: Mapping[str, Any],
        store_doc: Optional[Mapping[str, Any]],
    ) -> Dict[str, Any]:
        location_id, connect_doc, gateway, livemode = await self.ensure_location(account_doc, store_doc)
        stripe_account_id = str(connect_doc.get("stripe_account_id") or "")
        token = await gateway.create_terminal_connection_token(
            stripe_account_id=stripe_account_id,
            location=location_id,
        )
        secret = str(token.get("secret") or "")
        if not secret:
            raise StripeConnectError(
                "Stripe n'a pas renvoyé de jeton de connexion Terminal.",
                502,
                "connection_token_missing",
            )
        return {
            "secret": secret,
            "location_id": location_id,
            "livemode": livemode,
        }

    async def create_payment_intent(
        self,
        account_doc: Mapping[str, Any],
        store_doc: Optional[Mapping[str, Any]],
        *,
        amount: float,
        currency: str = "EUR",
        description: Optional[str] = None,
        reference: Optional[str] = None,
        operator_user_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        amount_minor = amount_to_minor(amount, currency)
        if amount_minor < TAP_TO_PAY_MIN_AMOUNT_MINOR:
            raise StripeConnectError(
                "Le montant minimum pour un encaissement sans contact est de 0,50 €.",
                422,
                "amount_below_minimum",
            )
        location_id, connect_doc, gateway, livemode = await self.ensure_location(account_doc, store_doc)
        stripe_account_id = str(connect_doc.get("stripe_account_id") or "")
        account_id = str(account_doc.get("account_id") or "")
        store_id = str((store_doc or {}).get("store_id") or "")
        store_name = _clean((store_doc or {}).get("name") or "Boutique", 60)
        ref = _clean(reference or uuid.uuid4().hex[:12], 64)
        idem_key = "stockman-ttp-" + hashlib.sha256(
            f"{account_id}:{store_id}:{amount_minor}:{ref}".encode("utf-8")
        ).hexdigest()[:40]

        pi = await gateway.create_terminal_payment_intent(
            {
                "amount": amount_minor,
                "currency": "eur",
                "payment_method_types": ["card_present"],
                "capture_method": "automatic",
                "description": _clean(description or f"Encaissement caisse {store_name}", 120),
                "metadata": {
                    "source": "stockman_pos_tap_to_pay",
                    "account_id": account_id,
                    "store_id": store_id,
                    "operator_user_id": _clean(operator_user_id or "", 64),
                    "reference": ref,
                },
            },
            stripe_account_id=stripe_account_id,
            idempotency_key=idem_key,
        )
        pi_id = str(pi.get("id") or "")
        client_secret = str(pi.get("client_secret") or "")
        if not pi_id.startswith("pi_") or not client_secret:
            raise StripeConnectError(
                "Impossible d'initialiser le paiement sans contact chez Stripe.",
                502,
                "payment_intent_creation_failed",
            )
        return {
            "payment_intent_id": pi_id,
            "client_secret": client_secret,
            "amount_minor": amount_minor,
            "amount": minor_to_amount(amount_minor),
            "currency": "EUR",
            "location_id": location_id,
            "livemode": livemode,
        }

    async def verify_payment_intent(
        self,
        account_doc: Mapping[str, Any],
        payment_intent_id: str,
        *,
        expected_amount: Optional[float] = None,
    ) -> Dict[str, Any]:
        pi_id = str(payment_intent_id or "").strip()
        if not pi_id.startswith("pi_"):
            raise StripeConnectError("Identifiant de paiement Stripe invalide.", 422, "payment_intent_invalid")
        connect_doc, gateway, livemode, _country = await self._require_ready_gateway(account_doc)
        stripe_account_id = str(connect_doc.get("stripe_account_id") or "")
        expected_account_id = str(account_doc.get("account_id") or "")

        pi = await gateway.retrieve_payment_intent(pi_id, stripe_account_id=stripe_account_id)
        metadata = pi.get("metadata") or {}
        if isinstance(metadata, Mapping):
            pi_account_id = str(metadata.get("account_id") or "")
            if pi_account_id and pi_account_id != expected_account_id:
                raise StripeConnectError(
                    "Ce paiement Stripe n'appartient pas à cette boutique.",
                    403,
                    "payment_intent_account_mismatch",
                )
        status = str(pi.get("status") or "")
        if status != "succeeded":
            raise StripeConnectError(
                "Le paiement par carte n'est pas encore confirmé par Stripe.",
                409,
                "payment_not_succeeded",
            )
        pi_currency = str(pi.get("currency") or "").upper()
        if pi_currency != "EUR":
            raise StripeConnectError("Devise de paiement invalide.", 422, "currency_not_supported")
        amount_received_minor = int(pi.get("amount_received") or 0)
        if expected_amount is not None:
            expected_minor = amount_to_minor(expected_amount, "EUR")
            if amount_received_minor < expected_minor:
                raise StripeConnectError(
                    "Le montant encaissé par carte est inférieur au total attendu.",
                    409,
                    "payment_amount_mismatch",
                )
        card = _extract_card_details(pi)
        return {
            "verified": True,
            "payment_intent_id": pi_id,
            "status": status,
            "amount_received_minor": amount_received_minor,
            "amount_received": minor_to_amount(amount_received_minor),
            "currency": "EUR",
            "livemode": livemode,
            **card,
        }

    async def cancel_payment_intent(
        self,
        account_doc: Mapping[str, Any],
        payment_intent_id: str,
    ) -> Dict[str, Any]:
        pi_id = str(payment_intent_id or "").strip()
        if not pi_id.startswith("pi_"):
            raise StripeConnectError("Identifiant de paiement Stripe invalide.", 422, "payment_intent_invalid")
        connect_doc, gateway, _livemode, _country = await self._require_ready_gateway(account_doc)
        stripe_account_id = str(connect_doc.get("stripe_account_id") or "")
        expected_account_id = str(account_doc.get("account_id") or "")
        pi = await gateway.retrieve_payment_intent(pi_id, stripe_account_id=stripe_account_id)
        metadata = pi.get("metadata") or {}
        if isinstance(metadata, Mapping):
            pi_account_id = str(metadata.get("account_id") or "")
            if pi_account_id and pi_account_id != expected_account_id:
                raise StripeConnectError(
                    "Ce paiement Stripe n'appartient pas à cette boutique.",
                    403,
                    "payment_intent_account_mismatch",
                )
        status = str(pi.get("status") or "")
        if status == "canceled":
            return {"cancelled": True, "already_canceled": True, "payment_intent_id": pi_id}
        if status == "succeeded":
            return {"cancelled": False, "already_succeeded": True, "payment_intent_id": pi_id}
        await gateway.cancel_payment_intent(pi_id, stripe_account_id=stripe_account_id)
        return {"cancelled": True, "already_canceled": False, "payment_intent_id": pi_id}
