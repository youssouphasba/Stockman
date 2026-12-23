import os
import json
import logging
import asyncio

import stripe as stripe_lib
from services.pricing import resolve_plan_amount

logger = logging.getLogger(__name__)

BASE_URL = os.environ.get("API_URL", "https://stockman-production-149d.up.railway.app")

# Stripe configuration
STRIPE_SECRET_KEY = os.environ.get("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")

# Stripe Price IDs (recurring monthly subscriptions)
STRIPE_PRICES = {
    "starter":    os.environ.get("STRIPE_PRICE_STARTER",    "price_1T5o3cGpkYa46RHL4xR75B0Z"),
    "pro":        os.environ.get("STRIPE_PRICE_PRO",        "price_1T5o4YGpkYa46RHLP4AFu7sv"),
    "enterprise": os.environ.get("STRIPE_PRICE_ENTERPRISE", "price_1T5o7MGpkYa46RHLOFg7dpzs"),
}
try:
    STRIPE_PRICE_MAP = json.loads(os.environ.get("STRIPE_PRICE_MAP_JSON", "{}"))
except json.JSONDecodeError:
    STRIPE_PRICE_MAP = {}

# RevenueCat webhook secret
REVENUECAT_WEBHOOK_SECRET = os.environ.get("REVENUECAT_WEBHOOK_SECRET", "")

PLAN_LABELS = {
    "starter":    "Stockman Starter - 1 mois",
    "pro":        "Stockman Pro - 1 mois",
    "enterprise": "Stockman Enterprise - 1 mois",
    "premium":    "Stockman Pro - 1 mois",
}


async def create_stripe_session(user: dict, plan: str = "enterprise") -> dict:
    """Create a Stripe Checkout session for a recurring monthly subscription."""
    stripe_lib.api_key = STRIPE_SECRET_KEY
    normalized_plan = "pro" if plan == "premium" else plan
    resolved = resolve_plan_amount(
        normalized_plan,
        user.get("currency"),
        country_code=user.get("country_code"),
    )
    currency = resolved["currency"]
    plan_map = STRIPE_PRICE_MAP.get(normalized_plan, {}) if isinstance(STRIPE_PRICE_MAP, dict) else {}
    price_id = None
    if isinstance(plan_map, dict):
        price_id = plan_map.get(currency) or plan_map.get(currency.lower())
    if not price_id:
        price_id = STRIPE_PRICES.get(normalized_plan, STRIPE_PRICES["enterprise"])
    metadata = {"user_id": user["user_id"], "plan": normalized_plan, "currency": currency}
    if user.get("account_id"):
        metadata["account_id"] = user["account_id"]

    def _create():
        return stripe_lib.checkout.Session.create(
            line_items=[{"price": price_id, "quantity": 1}],
            mode="subscription",
            success_url=f"{BASE_URL}/api/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{BASE_URL}/api/payment/cancel",
            customer_email=user.get("email") or None,
            metadata=metadata,
            subscription_data={"metadata": metadata},
        )

    session = await asyncio.to_thread(_create)
    return {"checkout_url": session.url, "session_id": session.id}


def verify_stripe_event(payload: bytes, sig_header: str):
    """Verify Stripe webhook signature and return the event."""
    if not STRIPE_WEBHOOK_SECRET:
        logger.warning("STRIPE_WEBHOOK_SECRET not set, skipping signature verification")
        import json as _json
        return _json.loads(payload)
    return stripe_lib.Webhook.construct_event(payload, sig_header, STRIPE_WEBHOOK_SECRET)


# ─── RevenueCat ──────────────────────────────────────────────────────────────

def verify_revenuecat_webhook(auth_header: str) -> bool:
    """Verify RevenueCat webhook authorization header."""
    if not REVENUECAT_WEBHOOK_SECRET:
        logger.warning("REVENUECAT_WEBHOOK_SECRET not set, skipping verification")
        return True
    return auth_header == f"Bearer {REVENUECAT_WEBHOOK_SECRET}"


async def create_domain_stripe_session(user: dict, order: dict) -> dict:
    """Session Stripe Checkout ponctuelle pour un achat de domaine.

    Le montant vient du devis transparent (coût registrar + frais séparés),
    jamais d'un prix codé en dur. La capture est confirmée par le webhook
    checkout.session.completed avec metadata kind=domain_purchase.
    """
    stripe_lib.api_key = STRIPE_SECRET_KEY
    offer = order["quote"]
    currency_code = (offer.get("currency") or "EUR").upper()
    zero_decimal = {"BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"}
    amount_minor = int(round(float(offer["total"]))) if currency_code in zero_decimal else int(round(float(offer["total"]) * 100))
    metadata = {"kind": "domain_purchase", "order_id": order["order_id"],
                "user_id": user["user_id"], "domain": order["domain"]}
    if user.get("account_id"):
        metadata["account_id"] = user["account_id"]

    def _create():
        return stripe_lib.checkout.Session.create(
            line_items=[{
                "price_data": {
                    "currency": currency_code.lower(),
                    "unit_amount": amount_minor,
                    "product_data": {"name": f"Nom de domaine {order['domain']} (1 an)"},
                },
                "quantity": 1,
            }],
            mode="payment",
            success_url=f"{BASE_URL}/api/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{BASE_URL}/api/payment/cancel",
            customer_email=user.get("email") or None,
            metadata=metadata,
            payment_intent_data={"metadata": metadata},
        )

    session = await asyncio.to_thread(_create)
    return {"checkout_url": session.url, "session_id": session.id}


async def refund_domain_payment(payment_intent_id: str) -> None:
    """Remboursement automatique sur le moyen d'origine si l'enregistrement échoue."""
    stripe_lib.api_key = STRIPE_SECRET_KEY
    await asyncio.to_thread(
        lambda: stripe_lib.Refund.create(payment_intent=payment_intent_id))
