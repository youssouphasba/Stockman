"""Suivi d'activation et supervision pour l'administration Stockman.

Le module ne lit que des données déjà enregistrées par Stockman. Quand un
fournisseur ne renvoie pas une information (ouverture d'un e-mail, lecture
d'une notification push, qualité Meta sans identifiant WABA), le résultat
porte ``None`` et une raison explicite plutôt qu'un zéro trompeur.
"""

from __future__ import annotations

import os
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence


WHATSAPP_ESTIMATED_RATES = {
    # Tarifs Meta communiqués pour le chantier WhatsApp Stockman. Ils servent
    # uniquement à estimer un ordre de grandeur dans l'admin, jamais à facturer.
    ("SN", "marketing"): {"amount": 0.0225, "currency": "USD"},
    ("SN", "utility"): {"amount": 0.004, "currency": "USD"},
    ("FR", "marketing"): {"amount": 0.0712, "currency": "EUR"},
    ("FR", "utility"): {"amount": 0.0248, "currency": "EUR"},
}

BLOCKAGES = ("unverified", "verified_no_product", "products_no_sale", "under_5_products")


def parse_dt(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def iso(value: Any) -> Optional[str]:
    parsed = parse_dt(value)
    return parsed.isoformat() if parsed else None


def _pct(part: int, total: int) -> Optional[float]:
    return round((part / total) * 100, 1) if total else None


def _median_hours(values: Sequence[float]) -> Optional[float]:
    return round(float(median(values)), 1) if values else None


def _hours(start: Optional[datetime], end: Optional[datetime]) -> Optional[float]:
    if not start or not end or end < start:
        return None
    return (end - start).total_seconds() / 3600


def _clean(value: Any, fallback: str = "inconnu") -> str:
    text = str(value or "").strip()
    return text or fallback


def _is_verified(user: Mapping[str, Any]) -> bool:
    created_at = parse_dt(user.get("created_at"))
    if (
        created_at
        and created_at < datetime(2026, 3, 20, tzinfo=timezone.utc)
        and not user.get("required_verification")
    ):
        return True
    return bool(
        parse_dt(user.get("verification_completed_at"))
        or user.get("is_email_verified")
        or user.get("is_phone_verified")
        or user.get("email_verified")
        or user.get("phone_verified")
    )


def _account_by_owner(accounts: Iterable[Mapping[str, Any]]) -> Dict[str, Mapping[str, Any]]:
    result: Dict[str, Mapping[str, Any]] = {}
    for account in accounts:
        for key in (account.get("owner_user_id"), account.get("account_id")):
            if key:
                result[str(key)] = account
    return result


def _user_dimensions(user: Mapping[str, Any], account: Optional[Mapping[str, Any]]) -> Dict[str, str]:
    account = account or {}
    return {
        "country": _clean(user.get("country_code") or account.get("country_code"), "N/A").upper(),
        "plan": _clean(account.get("plan") or user.get("plan"), "starter").lower(),
        "surface": (
            _clean(user.get("signup_surface"), "legacy").lower()
            if user.get("signup_surface")
            else ("web" if _clean(account.get("plan") or user.get("plan"), "starter").lower() == "enterprise" else "legacy")
        ),
    }


def build_activation_report(
    *,
    users: Sequence[Mapping[str, Any]],
    accounts: Sequence[Mapping[str, Any]],
    products: Sequence[Mapping[str, Any]],
    sales: Sequence[Mapping[str, Any]],
    system_deliveries: Sequence[Mapping[str, Any]],
    whatsapp_deliveries: Sequence[Mapping[str, Any]],
    whatsapp_messages: Sequence[Mapping[str, Any]],
    consent_events: Sequence[Mapping[str, Any]],
    link_clicks: Sequence[Mapping[str, Any]],
    followups: Sequence[Mapping[str, Any]],
    now: datetime,
    days: int,
    country: Optional[str] = None,
    plan: Optional[str] = None,
    surface: Optional[str] = None,
) -> Dict[str, Any]:
    window_start = now - timedelta(days=days)
    account_by_owner = _account_by_owner(accounts)

    cohort: List[Dict[str, Any]] = []
    all_dimensions: List[Dict[str, str]] = []
    for user in users:
        if user.get("parent_user_id") or user.get("is_demo") or user.get("onboarding_demo"):
            continue
        if str(user.get("role") or "shopkeeper") not in {"shopkeeper", "supplier"}:
            continue
        created_at = parse_dt(user.get("created_at"))
        if not created_at or created_at < window_start or created_at > now:
            continue
        dimensions = _user_dimensions(user, account_by_owner.get(str(user.get("user_id"))))
        all_dimensions.append(dimensions)
        if country and dimensions["country"] != country.upper():
            continue
        if plan and dimensions["plan"] != plan.lower():
            continue
        if surface and dimensions["surface"] != surface.lower():
            continue
        cohort.append({**dict(user), "_created_at": created_at, "_dimensions": dimensions})

    cohort_ids = {str(user["user_id"]) for user in cohort if user.get("user_id")}

    products_by_user: Dict[str, List[datetime]] = defaultdict(list)
    for product in products:
        user_id = str(product.get("user_id") or product.get("owner_user_id") or "")
        if user_id not in cohort_ids or product.get("is_demo") or product.get("onboarding_demo"):
            continue
        created_at = parse_dt(product.get("created_at"))
        if created_at:
            products_by_user[user_id].append(created_at)
    for dates in products_by_user.values():
        dates.sort()

    sales_by_user: Dict[str, List[datetime]] = defaultdict(list)
    for sale in sales:
        user_id = str(sale.get("user_id") or sale.get("owner_user_id") or "")
        if user_id not in cohort_ids or sale.get("is_demo") or sale.get("onboarding_demo"):
            continue
        if str(sale.get("status") or "completed") != "completed":
            continue
        created_at = parse_dt(sale.get("created_at"))
        if created_at:
            sales_by_user[user_id].append(created_at)
    for dates in sales_by_user.values():
        dates.sort()

    enriched: List[Dict[str, Any]] = []
    delays: Dict[str, List[float]] = defaultdict(list)
    for user in cohort:
        user_id = str(user["user_id"])
        created_at = user["_created_at"]
        verified_at = parse_dt(user.get("verification_completed_at"))
        product_dates = products_by_user.get(user_id, [])
        sale_dates = sales_by_user.get(user_id, [])
        first_product_at = product_dates[0] if product_dates else None
        fifth_product_at = product_dates[4] if len(product_dates) >= 5 else None
        tenth_product_at = product_dates[9] if len(product_dates) >= 10 else None
        first_sale_at = sale_dates[0] if sale_dates else None
        verified = _is_verified(user)
        for key, end in (
            ("signup_to_verification", verified_at),
            ("signup_to_first_product", first_product_at),
            ("signup_to_5_products", fifth_product_at),
            ("signup_to_10_products", tenth_product_at),
            ("signup_to_first_sale", first_sale_at),
            ("verification_to_first_sale", first_sale_at if verified_at else None),
        ):
            start = verified_at if key == "verification_to_first_sale" else created_at
            value = _hours(start, end)
            if value is not None:
                delays[key].append(value)
        enriched.append(
            {
                **user,
                "_verified": verified,
                "_verified_at": verified_at,
                "_product_count": len(product_dates),
                "_product_dates": product_dates,
                "_first_product_at": first_product_at,
                "_fifth_product_at": fifth_product_at,
                "_tenth_product_at": tenth_product_at,
                "_sale_count": len(sale_dates),
                "_first_sale_at": first_sale_at,
            }
        )

    total = len(enriched)
    verified_users = [user for user in enriched if user["_verified"]]
    funnel_counts = {
        "signups": total,
        "verified": len(verified_users),
        "first_product": sum(1 for user in enriched if user["_product_count"] >= 1),
        "five_products": sum(1 for user in enriched if user["_product_count"] >= 5),
        "ten_products": sum(1 for user in enriched if user["_product_count"] >= 10),
        "first_sale": sum(1 for user in enriched if user["_sale_count"] >= 1),
    }
    funnel = {
        key: {
            "count": count,
            "rate_from_signup": _pct(count, total),
            "rate_from_verified": _pct(count, len(verified_users)) if key != "signups" else None,
        }
        for key, count in funnel_counts.items()
    }

    # Première vente sous 7 jours : parmi les comptes vérifiés dont la fenêtre de sept jours
    # est terminée, part ayant réalisé une première vente dans ces sept jours.
    mature_verified = [
        user for user in verified_users
        if (user["_verified_at"] or user["_created_at"]) <= now - timedelta(days=7)
    ]
    north_success = 0
    for user in mature_verified:
        anchor = user["_verified_at"] or user["_created_at"]
        if user["_first_sale_at"] and user["_first_sale_at"] <= anchor + timedelta(days=7):
            north_success += 1
    weekly: Dict[str, Dict[str, int]] = {}
    for user in mature_verified:
        anchor = user["_verified_at"] or user["_created_at"]
        monday = (anchor - timedelta(days=anchor.weekday())).date().isoformat()
        bucket = weekly.setdefault(monday, {"verified_mature": 0, "first_sale_7d": 0})
        bucket["verified_mature"] += 1
        if user["_first_sale_at"] and user["_first_sale_at"] <= anchor + timedelta(days=7):
            bucket["first_sale_7d"] += 1
    weekly_rows = [
        {
            "week_start": week,
            **values,
            "rate": _pct(values["first_sale_7d"], values["verified_mature"]),
        }
        for week, values in sorted(weekly.items())
    ]

    breakdowns: Dict[str, List[Dict[str, Any]]] = {}
    for dimension in ("country", "plan", "surface"):
        groups: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for user in enriched:
            groups[user["_dimensions"][dimension]].append(user)
        breakdowns[dimension] = [
            {
                "value": value,
                "signups": len(rows),
                "verified": sum(1 for row in rows if row["_verified"]),
                "five_products": sum(1 for row in rows if row["_product_count"] >= 5),
                "first_sale": sum(1 for row in rows if row["_sale_count"] >= 1),
                "first_sale_rate": _pct(sum(1 for row in rows if row["_sale_count"] >= 1), len(rows)),
            }
            for value, rows in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0]))
        ]

    followup_by_user: Dict[str, Mapping[str, Any]] = {}
    for followup in sorted(followups, key=lambda row: parse_dt(row.get("created_at")) or window_start):
        if followup.get("user_id"):
            followup_by_user[str(followup["user_id"])] = followup

    delivery_history: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for delivery in list(system_deliveries) + list(whatsapp_deliveries):
        user_id = str(delivery.get("target_user_id") or delivery.get("user_id") or "")
        if user_id in cohort_ids:
            delivery_history[user_id].append(
                {
                    "channel": delivery.get("channel") or "whatsapp",
                    "scenario": delivery.get("scenario"),
                    "milestone": delivery.get("milestone"),
                    "status": delivery.get("provider_status") or delivery.get("status"),
                    "sent_at": iso(delivery.get("sent_at") or delivery.get("created_at")),
                }
            )

    def blockage_for(user: Mapping[str, Any]) -> Optional[str]:
        if not user["_verified"]:
            return "unverified"
        if user["_product_count"] == 0:
            return "verified_no_product"
        if user["_sale_count"] == 0:
            return "products_no_sale"
        if user["_product_count"] < 5:
            return "under_5_products"
        return None

    blockages: Dict[str, List[Dict[str, Any]]] = {key: [] for key in BLOCKAGES}
    for user in enriched:
        blockage = blockage_for(user)
        if not blockage:
            continue
        user_id = str(user["user_id"])
        followup = followup_by_user.get(user_id) or {}
        blockages[blockage].append(
            {
                "user_id": user_id,
                "name": user.get("store_name") or user.get("name") or user.get("email") or user_id,
                "email": user.get("email"),
                "phone": user.get("phone"),
                "country": user["_dimensions"]["country"],
                "plan": user["_dimensions"]["plan"],
                "surface": user["_dimensions"]["surface"],
                "created_at": iso(user["_created_at"]),
                "age_days": round((now - user["_created_at"]).total_seconds() / 86400, 1),
                "verified": user["_verified"],
                "product_count": user["_product_count"],
                "sale_count": user["_sale_count"],
                "last_login_at": iso(user.get("last_login_at") or user.get("first_login_at")),
                "whatsapp_consent": bool((user.get("whatsapp_consent") or {}).get("accepted"))
                and not (user.get("whatsapp_consent") or {}).get("opted_out_at"),
                "signup_risk": {
                    key: (user.get("signup_risk") or {}).get(key)
                    for key in ("score", "level", "decision", "reasons", "reason_labels")
                } if user.get("signup_risk") else None,
                "relances": sorted(
                    delivery_history.get(user_id, []),
                    key=lambda row: row.get("sent_at") or "",
                    reverse=True,
                )[:8],
                "last_contacted_at": iso(followup.get("created_at")),
                "last_contact_note": followup.get("note"),
                "last_contact_by": followup.get("admin_name") or followup.get("admin_email"),
            }
        )
    for rows in blockages.values():
        rows.sort(key=lambda row: row["created_at"] or "")

    relances = _relance_effectiveness(
        enriched=enriched,
        system_deliveries=system_deliveries,
        whatsapp_deliveries=whatsapp_deliveries,
        whatsapp_messages=whatsapp_messages,
        consent_events=consent_events,
        link_clicks=link_clicks,
        cohort_ids=cohort_ids,
    )

    return {
        "generated_at": now.isoformat(),
        "filters": {"days": days, "country": country, "plan": plan, "surface": surface},
        "filter_options": {
            dimension: sorted({row[dimension] for row in all_dimensions})
            for dimension in ("country", "plan", "surface")
        },
        "north_star": {
            "label": "Pourcentage des comptes vérifiés depuis au moins 7 jours ayant fait leur première vente sous 7 jours.",
            "verified_mature": len(mature_verified),
            "first_sale_7d": north_success,
            "rate": _pct(north_success, len(mature_verified)),
            "weekly": weekly_rows,
            "note": "Seuls les comptes vérifiés depuis au moins 7 jours entrent au dénominateur.",
        },
        "funnel": funnel,
        "median_delays_hours": {key: _median_hours(values) for key, values in delays.items()},
        "breakdowns": breakdowns,
        "blockages": {
            key: {"total": len(rows), "items": rows[:100]}
            for key, rows in blockages.items()
        },
        "relances": relances,
    }


def _relance_effectiveness(
    *,
    enriched: Sequence[Mapping[str, Any]],
    system_deliveries: Sequence[Mapping[str, Any]],
    whatsapp_deliveries: Sequence[Mapping[str, Any]],
    whatsapp_messages: Sequence[Mapping[str, Any]],
    consent_events: Sequence[Mapping[str, Any]],
    link_clicks: Sequence[Mapping[str, Any]],
    cohort_ids: set,
) -> Dict[str, Any]:
    users_by_id = {str(user["user_id"]): user for user in enriched}
    deliveries: List[Dict[str, Any]] = []
    for raw in system_deliveries:
        user_id = str(raw.get("target_user_id") or "")
        if user_id not in cohort_ids:
            continue
        deliveries.append(
            {
                "channel": str(raw.get("channel") or "email"),
                "scenario": str(raw.get("scenario") or "inconnu"),
                "milestone": str(raw.get("milestone") or ""),
                "user_id": user_id,
                "status": (
                    "sent"
                    if raw.get("status") == "failed"
                    and isinstance(raw.get("provider_result"), Mapping)
                    and raw["provider_result"].get("ok")
                    else str(raw.get("status") or "")
                ),
                "provider_status": None,
                "sent_at": parse_dt(raw.get("sent_at") or raw.get("created_at")),
                "category": None,
            }
        )
    for raw in whatsapp_deliveries:
        user_id = str(raw.get("user_id") or "")
        if user_id not in cohort_ids:
            continue
        deliveries.append(
            {
                "channel": "whatsapp",
                "scenario": str(raw.get("scenario") or "inconnu"),
                "milestone": str(raw.get("milestone") or ""),
                "user_id": user_id,
                "status": str(raw.get("status") or ""),
                "provider_status": str(raw.get("provider_status") or "") or None,
                "sent_at": parse_dt(raw.get("sent_at") or raw.get("created_at")),
                "category": str(raw.get("category") or "") or None,
            }
        )

    inbound_by_user: Dict[str, List[datetime]] = defaultdict(list)
    for message in whatsapp_messages:
        if message.get("direction") != "inbound":
            continue
        user_id = str(message.get("user_id") or "")
        # Les anciens messages ne portent pas toujours user_id ; la conversation
        # est alors rapprochée par le téléphone côté route avant cet appel.
        if user_id in cohort_ids:
            received_at = parse_dt(message.get("created_at"))
            if received_at:
                inbound_by_user[user_id].append(received_at)

    stop_by_user: Dict[str, List[datetime]] = defaultdict(list)
    for event in consent_events:
        user_id = str(event.get("user_id") or "")
        if user_id in cohort_ids and event.get("accepted") is False:
            created_at = parse_dt(event.get("created_at"))
            if created_at:
                stop_by_user[user_id].append(created_at)

    clicks_by_key: Dict[tuple, List[Mapping[str, Any]]] = defaultdict(list)
    for click in link_clicks:
        user_id = str(click.get("user_id") or "")
        if user_id not in cohort_ids:
            continue
        key = (
            str(click.get("channel") or ""),
            str(click.get("scenario") or ""),
            str(click.get("milestone") or ""),
            user_id,
        )
        clicks_by_key[key].append(click)

    groups: Dict[tuple, Dict[str, Any]] = {}
    for delivery in deliveries:
        key = (delivery["channel"], delivery["scenario"], delivery["milestone"])
        group = groups.setdefault(
            key,
            {
                "channel": delivery["channel"],
                "scenario": delivery["scenario"],
                "milestone": delivery["milestone"],
                "attempted": 0,
                "sent": 0,
                "failed": 0,
                "delivered": 0,
                "read": 0,
                "clicked_users": set(),
                "replied_users": set(),
                "stop_users": set(),
                "product_users_7d": set(),
                "five_product_users_7d": set(),
                "first_sale_users_7d": set(),
                "estimated_costs": Counter(),
                "cost_unknown": 0,
            },
        )
        group["attempted"] += 1
        sent = delivery["status"] in {"sent", "delivered", "read"} or delivery["provider_status"] in {
            "sent", "delivered", "read"
        }
        if sent:
            group["sent"] += 1
        if delivery["status"] == "failed" or delivery["provider_status"] in {"failed", "undelivered"}:
            group["failed"] += 1
        if delivery["provider_status"] in {"delivered", "read"}:
            group["delivered"] += 1
        if delivery["provider_status"] == "read":
            group["read"] += 1
        sent_at = delivery["sent_at"]
        user = users_by_id.get(delivery["user_id"]) or {}
        if sent and delivery["channel"] == "whatsapp":
            rate = WHATSAPP_ESTIMATED_RATES.get(
                (str(user.get("_dimensions", {}).get("country") or ""), str(delivery["category"] or ""))
            )
            if rate:
                group["estimated_costs"][rate["currency"]] += rate["amount"]
            else:
                group["cost_unknown"] += 1
        if not sent_at:
            continue
        click_key = (delivery["channel"], delivery["scenario"], delivery["milestone"], delivery["user_id"])
        if any(
            (parse_dt(click.get("created_at")) or sent_at) >= sent_at
            for click in clicks_by_key.get(click_key, [])
        ):
            group["clicked_users"].add(delivery["user_id"])
        if delivery["channel"] == "whatsapp":
            if any(sent_at <= received <= sent_at + timedelta(days=7) for received in inbound_by_user.get(delivery["user_id"], [])):
                group["replied_users"].add(delivery["user_id"])
            if any(sent_at <= stopped <= sent_at + timedelta(days=7) for stopped in stop_by_user.get(delivery["user_id"], [])):
                group["stop_users"].add(delivery["user_id"])
        deadline = sent_at + timedelta(days=7)
        if any(sent_at <= date <= deadline for date in user.get("_product_dates", [])):
            group["product_users_7d"].add(delivery["user_id"])
        if user.get("_fifth_product_at") and sent_at <= user["_fifth_product_at"] <= deadline:
            group["five_product_users_7d"].add(delivery["user_id"])
        if user.get("_first_sale_at") and sent_at <= user["_first_sale_at"] <= deadline:
            group["first_sale_users_7d"].add(delivery["user_id"])

    rows = []
    for group in groups.values():
        channel = group["channel"]
        rows.append(
            {
                "channel": channel,
                "scenario": group["scenario"],
                "milestone": group["milestone"],
                "attempted": group["attempted"],
                "sent": group["sent"],
                "failed": group["failed"],
                # Meta renvoie livraison et lecture. Resend et Expo ne sont pas
                # branchés en webhook de lecture dans Stockman : inconnu, pas zéro.
                "delivered": group["delivered"] if channel == "whatsapp" else None,
                "read": group["read"] if channel == "whatsapp" else None,
                "clicked_users": len(group["clicked_users"]),
                "replied_users": len(group["replied_users"]) if channel == "whatsapp" else None,
                "stop_users": len(group["stop_users"]) if channel == "whatsapp" else None,
                "product_users_7d": len(group["product_users_7d"]),
                "five_product_users_7d": len(group["five_product_users_7d"]),
                "first_sale_users_7d": len(group["first_sale_users_7d"]),
                "estimated_costs": {
                    currency: round(amount, 4)
                    for currency, amount in group["estimated_costs"].items()
                },
                "cost_unknown_count": group["cost_unknown"],
            }
        )
    rows.sort(key=lambda row: (row["channel"], row["scenario"], row["milestone"]))
    return {
        "attribution_days": 7,
        "rows": rows,
        "notes": [
            "Produits et première vente sont comptés dans les 7 jours suivant l'envoi, par commerçant unique.",
            "Livraison et lecture ne sont connues que pour WhatsApp ; e-mail et push affichent inconnu tant que leurs webhooks de lecture ne sont pas branchés.",
            "Les clics sont mesurés sur les liens signés Stockman créés après cette évolution.",
            "Le coût WhatsApp est une estimation par pays et catégorie quand le tarif est connu ; les autres pays restent inconnus.",
        ],
    }


def _env_bool(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def _env_present(name: str) -> bool:
    return bool(os.environ.get(name, "").strip())


def build_supervision_report(
    *,
    accounts: Sequence[Mapping[str, Any]],
    users: Sequence[Mapping[str, Any]],
    stripe_accounts: Sequence[Mapping[str, Any]],
    stripe_payments: Sequence[Mapping[str, Any]],
    stripe_refunds: Sequence[Mapping[str, Any]],
    stripe_webhooks: Sequence[Mapping[str, Any]],
    ecommerce_orders: Sequence[Mapping[str, Any]],
    whatsapp_deliveries: Sequence[Mapping[str, Any]],
    whatsapp_conversations: Sequence[Mapping[str, Any]],
    whatsapp_status: Optional[Mapping[str, Any]],
    whatsapp_meta: Optional[Mapping[str, Any]],
    now: datetime,
) -> Dict[str, Any]:
    users_by_id = {str(user.get("user_id")): user for user in users if user.get("user_id")}
    accounts_by_id = {str(account.get("account_id")): account for account in accounts if account.get("account_id")}

    def shop_label(account_id: Any, owner_user_id: Any = None) -> Dict[str, Any]:
        account = accounts_by_id.get(str(account_id)) or {}
        owner_id = str(owner_user_id or account.get("owner_user_id") or account_id or "")
        user = users_by_id.get(owner_id) or {}
        return {
            "account_id": account_id,
            "owner_user_id": owner_id or None,
            "shop_name": account.get("store_name") or user.get("store_name") or user.get("name") or user.get("email"),
            "email": user.get("email"),
            "country": account.get("country_code") or user.get("country_code"),
        }

    stripe_rows = []
    for doc in stripe_accounts:
        if not doc.get("stripe_account_id") and not doc.get("creation_error_code"):
            continue
        stripe_rows.append(
            {
                **shop_label(doc.get("account_id"), doc.get("owner_user_id")),
                "livemode": doc.get("livemode"),
                "test_pilot": bool(doc.get("test_pilot")),
                "enabled": bool(doc.get("enabled")),
                "charges_enabled": bool(doc.get("charges_enabled")),
                "payouts_enabled": bool(doc.get("payouts_enabled")),
                "card_payments_status": doc.get("card_payments_status"),
                "requirements_action_required": bool(doc.get("requirements_action_required")),
                "onboarding_status": doc.get("onboarding_status"),
                "creation_error_code": doc.get("creation_error_code"),
                "payout_failed_at": iso(doc.get("payout_failed_at")),
                "last_synced_at": iso(doc.get("last_synced_at")),
                "updated_at": iso(doc.get("updated_at")),
            }
        )

    incidents: List[Dict[str, Any]] = []

    def incident(kind: str, title: str, at: Any, account_id: Any = None, owner: Any = None, detail: Any = None, ref: Any = None):
        incidents.append(
            {
                "kind": kind,
                "title": title,
                "at": iso(at),
                "age_hours": round((now - parse_dt(at)).total_seconds() / 3600, 1) if parse_dt(at) else None,
                **shop_label(account_id, owner),
                "detail": str(detail)[:300] if detail else None,
                "ref": ref,
            }
        )

    for doc in stripe_accounts:
        if doc.get("requirements_action_required") or doc.get("card_payments_status") in {"restricted", "rejected"}:
            incident("stripe_account", "Compte Stripe à corriger", doc.get("updated_at"), doc.get("account_id"), doc.get("owner_user_id"), doc.get("card_payments_status"))
        if doc.get("payout_failed_at"):
            incident("stripe_payout", "Versement Stripe en échec", doc.get("payout_failed_at"), doc.get("account_id"), doc.get("owner_user_id"), doc.get("payout_failure_code"))
        if doc.get("creation_error_code"):
            incident("stripe_creation", "Création Stripe en échec", doc.get("updated_at"), doc.get("account_id"), doc.get("owner_user_id"), doc.get("creation_error_code"))
    for payment in stripe_payments:
        if payment.get("dispute_status") and str(payment["dispute_status"]).lower() not in {"won", "lost", "closed"}:
            incident("stripe_dispute", "Litige Stripe ouvert", payment.get("updated_at") or payment.get("created_at"), payment.get("account_id"), payment.get("owner_user_id"), payment.get("dispute_status"), payment.get("order_id"))
        if payment.get("status") in {"creating", "processing"}:
            created = parse_dt(payment.get("created_at"))
            if created and created < now - timedelta(hours=24):
                incident("stripe_payment_stuck", "Paiement Stripe bloqué", created, payment.get("account_id"), payment.get("owner_user_id"), payment.get("status"), payment.get("order_id"))
    for refund in stripe_refunds:
        if refund.get("status") in {"failed", "pending", "creating"}:
            incident("stripe_refund", "Remboursement Stripe à vérifier", refund.get("updated_at") or refund.get("created_at"), refund.get("account_id"), None, refund.get("failure_reason") or refund.get("status"), refund.get("order_id"))
    for event in stripe_webhooks:
        if event.get("status") == "failed":
            incident("stripe_webhook", "Webhook Stripe en échec", event.get("received_at"), None, None, event.get("failure_message") or event.get("type"), event.get("event_id"))
        elif event.get("status") == "processing":
            received = parse_dt(event.get("received_at"))
            if received and received < now - timedelta(hours=1):
                incident("stripe_webhook", "Webhook Stripe bloqué", received, None, None, event.get("type"), event.get("event_id"))

    boxtal_rows = []
    for account in accounts:
        settings = account.get("ecommerce_boxtal") if isinstance(account.get("ecommerce_boxtal"), Mapping) else {}
        connected = bool(settings.get("connected_at") or settings.get("key_hint"))
        if not connected and not settings.get("sandbox_pilot_allowed"):
            continue
        boxtal_rows.append(
            {
                **shop_label(account.get("account_id"), account.get("owner_user_id")),
                "connected": connected,
                "enabled": bool(settings.get("enabled")),
                "environment": settings.get("environment"),
                "connected_at": iso(settings.get("connected_at")),
                "webhook_registered": bool(settings.get("webhook_registered")),
                "sandbox_pilot": bool(settings.get("sandbox_pilot")),
                "sandbox_pilot_allowed": bool(settings.get("sandbox_pilot_allowed")),
                "offers_count": len(settings.get("offers") or []),
            }
        )
    for order in ecommerce_orders:
        delivery = order.get("delivery") if isinstance(order.get("delivery"), Mapping) else {}
        if delivery.get("provider") != "boxtal":
            continue
        for label, part in (("expédition", delivery), ("retour", delivery.get("return") or {})):
            if not isinstance(part, Mapping):
                continue
            if part.get("status") in {"label_uncertain", "creating_label"}:
                incident(
                    "boxtal_label",
                    f"Étiquette Boxtal incertaine ({label})",
                    part.get("label_uncertain_at") or order.get("updated_at") or order.get("created_at"),
                    order.get("account_id"),
                    order.get("owner_user_id") or order.get("user_id"),
                    part.get("error") or part.get("status"),
                    order.get("order_number") or order.get("order_id"),
                )
            if part.get("cancel_state") in {"pending", "refused"}:
                incident(
                    "boxtal_cancel",
                    f"Annulation Boxtal à vérifier ({label})",
                    order.get("updated_at") or order.get("created_at"),
                    order.get("account_id"),
                    order.get("owner_user_id") or order.get("user_id"),
                    part.get("cancel_error") or part.get("cancel_state"),
                    order.get("order_number") or order.get("order_id"),
                )

    whatsapp_failures = [
        delivery for delivery in whatsapp_deliveries
        if delivery.get("status") == "failed" or delivery.get("provider_status") in {"failed", "undelivered"}
    ]
    for delivery in whatsapp_failures[-50:]:
        incident(
            "whatsapp_delivery",
            "Envoi WhatsApp en échec",
            delivery.get("updated_at") or delivery.get("created_at"),
            None,
            delivery.get("user_id"),
            delivery.get("error") or delivery.get("scenario"),
            delivery.get("template_name"),
        )
    for conversation in whatsapp_conversations:
        if conversation.get("needs_help") or int(conversation.get("unread_count") or 0) > 0:
            incident(
                "whatsapp_conversation",
                "Conversation WhatsApp à traiter",
                conversation.get("last_message_at") or conversation.get("updated_at"),
                None,
                conversation.get("user_id"),
                conversation.get("last_message_preview"),
                conversation.get("conversation_id"),
            )

    incidents.sort(key=lambda row: row.get("at") or "", reverse=True)
    stripe_last_webhook = max(
        (parse_dt(event.get("received_at")) for event in stripe_webhooks if parse_dt(event.get("received_at"))),
        default=None,
    )
    boxtal_last_event = None
    for order in ecommerce_orders:
        delivery = order.get("delivery") if isinstance(order.get("delivery"), Mapping) else {}
        last_event = delivery.get("last_event") if isinstance(delivery.get("last_event"), Mapping) else {}
        at = parse_dt(last_event.get("at"))
        if at and (boxtal_last_event is None or at > boxtal_last_event):
            boxtal_last_event = at

    status = dict(whatsapp_status or {})
    return {
        "platform": {
            "stripe": {
                "global_enabled": _env_bool("STRIPE_CONNECT_ENABLED"),
                "live_key_configured": _env_present("STRIPE_CONNECT_SECRET_KEY"),
                "test_key_configured": _env_present("STRIPE_CONNECT_TEST_SECRET_KEY"),
                "webhook_configured": _env_present("STRIPE_CONNECT_WEBHOOK_SECRET"),
                "platform_webhook_configured": _env_present("STRIPE_CONNECT_PLATFORM_WEBHOOK_SECRET"),
                "connected_shops": len(stripe_rows),
                "charges_enabled": sum(1 for row in stripe_rows if row["charges_enabled"]),
                "payouts_enabled": sum(1 for row in stripe_rows if row["payouts_enabled"]),
                "action_required": sum(1 for row in stripe_rows if row["requirements_action_required"]),
                "last_webhook_at": iso(stripe_last_webhook),
                "shops": stripe_rows[:100],
            },
            "boxtal": {
                "global_enabled": _env_bool("BOXTAL_ENABLED"),
                "connected_shops": sum(1 for row in boxtal_rows if row["connected"]),
                "enabled_shops": sum(1 for row in boxtal_rows if row["enabled"]),
                "webhook_registered_shops": sum(1 for row in boxtal_rows if row["webhook_registered"]),
                "last_event_at": iso(boxtal_last_event),
                "shops": boxtal_rows[:100],
                "webhook_note": "Boxtal ne journalise pas chaque webhook dans Stockman ; seul le dernier événement par commande est connu.",
            },
            "whatsapp": {
                "enabled": bool(status.get("enabled")),
                "configured": bool(status.get("configured")),
                "display_number": status.get("display_number"),
                "counts": status.get("counts") or {},
                "daily_cap_internal": status.get("daily_cap"),
                "per_user_daily_cap_internal": status.get("per_user_daily_cap"),
                "marketing_cap_per_user_internal": status.get("marketing_cap_per_user"),
                "failures": len(whatsapp_failures),
                "templates": (whatsapp_meta or {}).get("templates") or status.get("templates") or [],
                "meta": whatsapp_meta or {
                    "available": False,
                    "reason": "Qualité, limite Meta et statuts des modèles indisponibles sans identifiant WABA et accès Graph configurés.",
                    "quality_rating": None,
                    "messaging_limit_tier": None,
                },
            },
        },
        "incidents": {"total": len(incidents), "items": incidents[:100]},
    }
