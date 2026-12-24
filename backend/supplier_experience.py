"""Clarté d'usage fournisseurs (bloc 4, Sénégal uniquement).

Fonctions pures, testables sans base de données :
- démarrage fournisseur en checklist, avec la prochaine action ;
- actions du tableau de bord, chacune cliquable vers un écran ;
- détail de commande : adresse et téléphone de livraison, suite après
  expédition, dans le même vocabulaire mobile et web ;
- anciennes commandes en attente toujours visibles (les plus anciennes
  d'abord, jamais masquées par une fenêtre de dates) ;
- doublons de fiches : alerte motivée et fusion sans perte ;
- bon de commande prêt à envoyer depuis l'écran, en FCFA ;
- pays et devise réels : Sénégal, FCFA, aucun écran France/euro.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
import mobile_money_platform
from typing import Any, Dict, Iterable, List, Optional

COUNTRY_CODE = "SN"
COUNTRY_LABEL = "Sénégal"
CURRENCY_CODE = "XOF"
CURRENCY_LABEL = "FCFA"

# Une commande en attente depuis plus de 48 h est « ancienne » : elle
# reste visible en tête, avec son âge, au lieu de disparaître.
OLD_PENDING_HOURS = 48

STATUS_LABELS = {
    "pending": "En attente de confirmation",
    "confirmed": "Confirmée, à expédier",
    "shipped": "Expédiée, en cours de livraison",
    "partially_delivered": "Partiellement livrée",
    "delivered": "Livrée",
    "cancelled": "Annulée",
}

# Suite concrète après chaque statut, côté fournisseur puis commerçant.
NEXT_STEPS = {
    "pending": {
        "supplier": "Confirmez la commande ou annulez-la : le commerçant attend votre réponse.",
        "merchant": "Le fournisseur doit confirmer la commande. Vous pouvez lui envoyer un message ou le bon de commande.",
    },
    "confirmed": {
        "supplier": "Préparez les produits puis marquez la commande comme expédiée : votre stock catalogue sera décrémenté une seule fois.",
        "merchant": "Le fournisseur a confirmé. La suite : l'expédition, puis votre réception du stock.",
    },
    "shipped": {
        "supplier": "Commande expédiée : prévenez le commerçant de l'heure d'arrivée. La livraison sera validée par le commerçant à la réception.",
        "merchant": "Commande expédiée : à l'arrivée, réceptionnez les produits pour ajouter le stock une seule fois et saisir vos prix de vente.",
    },
    "partially_delivered": {
        "supplier": "Une partie est livrée : expédiez le reste ou convenez d'un avoir avec le commerçant.",
        "merchant": "Une partie est réceptionnée : réceptionnez le reste à son arrivée, ou convenez d'un avoir avec le fournisseur.",
    },
    "delivered": {
        "supplier": "Commande livrée : vérifiez le reste à payer et envoyez la facture si ce n'est pas fait.",
        "merchant": "Commande livrée : vérifiez la facture et le reste à payer, puis payez ou marquez comme payée.",
    },
    "cancelled": {
        "supplier": "Commande annulée : aucune expédition ni livraison possible.",
        "merchant": "Commande annulée : aucune réception de stock possible.",
    },
}

# Champs essentiels du catalogue et des réglages simplifiés : le reste
# est optionnel et ne doit jamais bloquer la première publication.
CATALOG_ESSENTIAL_FIELDS = ("name", "price", "stock_available", "unit", "image_url")
SETTINGS_ESSENTIAL_FIELDS = ("company_name", "phone", "city", "delivery_zones")


def _text(value: Any) -> str:
    return str(value).strip() if isinstance(value, str) else ""


def _aware(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def valid_image_url(value: Any) -> Optional[str]:
    """Photo produit : lien http(s) seulement, jamais un contenu inventé."""
    url = _text(value)
    if not url:
        return ""
    if len(url) > 2048 or not re.match(r"^https?://[^\s]+$", url):
        return None
    return url


def senegal_profile_fields(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Pays réel du module : Sénégal. Les champs France (SIREN, SIRET,
    TVA) ne sont ni demandés ni conservés pour un fournisseur sénégalais."""
    cleaned = dict(payload)
    cleaned["invoice_country_code"] = COUNTRY_CODE
    for field in ("invoice_siren", "invoice_siret", "invoice_vat_number"):
        cleaned[field] = ""
    return cleaned


def onboarding_checklist(
    profile: Optional[Dict[str, Any]],
    catalog: Iterable[Dict[str, Any]],
    orders: Iterable[Dict[str, Any]],
    linked_merchants: int = 0,
) -> Dict[str, Any]:
    """Checklist de démarrage : chaque étape dit si elle est faite et
    où cliquer pour la faire. La première étape non faite est la suite."""
    products = list(catalog or [])
    order_list = list(orders or [])
    profile = profile or {}
    published = [p for p in products if p.get("available") is not False
                 and (p.get("publication_status") or "published") == "published"]
    with_photo = [p for p in products if _text(p.get("image_url"))]
    payment_configured = bool(
        (mobile_money_platform.enabled("wave") and (_text(profile.get("wave_phone")) or _text(profile.get("wave_link"))))
        or (mobile_money_platform.enabled("orange_money") and (_text(profile.get("orange_money_phone")) or _text(profile.get("orange_money_merchant_code")))))
    steps = [
        {
            "key": "profile",
            "label": "Compléter votre fiche fournisseur",
            "detail": "Nom de l'entreprise, téléphone, ville et zones de livraison au Sénégal.",
            "done": bool(_text(profile.get("company_name")) and _text(profile.get("phone"))
                         and _text(profile.get("city"))),
            "action": "settings",
        },
        {
            "key": "catalog",
            "label": "Publier votre catalogue",
            "detail": "Au moins un produit publié avec son prix en FCFA et son stock.",
            "done": len(published) > 0,
            "action": "catalog",
        },
        {
            "key": "photo",
            "label": "Ajouter une photo à vos produits",
            "detail": "Une photo par produit aide le commerçant à commander sans se tromper.",
            "done": len(with_photo) > 0,
            "action": "catalog",
        },
        {
            "key": "payment",
            "label": "Configurer " + " ou ".join(label for wallet, label in (("wave", "Wave"), ("orange_money", "Orange Money")) if mobile_money_platform.enabled(wallet)) + " (optionnel)",
            "detail": "Seulement si vous voulez être payé ainsi : sinon, aucun bouton ne sera proposé au commerçant.",
            "done": payment_configured,
            "action": "settings",
            "optional": True,
        },
        {
            "key": "merchant",
            "label": "Être rattaché à un commerçant",
            "detail": "Un commerçant vous invite, vous acceptez : ses commandes arrivent ensuite ici.",
            "done": linked_merchants > 0 or len(order_list) > 0,
            "action": "messages",
        },
        {
            "key": "first_order",
            "label": "Recevoir votre première commande",
            "detail": "Confirmez, expédiez, puis le commerçant réceptionne et paie.",
            "done": len(order_list) > 0,
            "action": "orders",
        },
    ]
    if not (mobile_money_platform.enabled("wave") or mobile_money_platform.enabled("orange_money")):
        steps = [step for step in steps if step["key"] != "payment"]
    required = [s for s in steps if not s.get("optional")]
    done_count = sum(1 for s in required if s["done"])
    next_step = next((s for s in steps if not s["done"]), None)
    return {
        "country_code": COUNTRY_CODE,
        "country_label": COUNTRY_LABEL,
        "currency_code": CURRENCY_CODE,
        "currency_label": CURRENCY_LABEL,
        "steps": steps,
        "done_count": done_count,
        "total_count": len(required),
        "complete": done_count == len(required),
        "next_step": next_step,
    }


def pending_age_hours(order: Dict[str, Any], now: Optional[datetime] = None) -> Optional[float]:
    created = _aware(order.get("created_at"))
    if created is None:
        return None
    reference = now or datetime.now(timezone.utc)
    return max(0.0, (reference - created).total_seconds() / 3600.0)


def annotate_orders(orders: Iterable[Dict[str, Any]],
                    now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Âge et ancienneté de chaque commande en attente, sans rien masquer."""
    annotated = []
    for order in orders or []:
        entry = dict(order)
        age = pending_age_hours(entry, now) if entry.get("status") == "pending" else None
        entry["pending_age_hours"] = round(age, 1) if age is not None else None
        entry["pending_age_days"] = int(age // 24) if age is not None else None
        entry["is_old_pending"] = bool(age is not None and age >= OLD_PENDING_HOURS)
        entry["status_label"] = STATUS_LABELS.get(entry.get("status") or "", "Statut inconnu")
        annotated.append(entry)
    return annotated


def sort_orders_visible(orders: Iterable[Dict[str, Any]],
                        now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """En attente d'abord, les plus anciennes en tête ; puis le reste,
    du plus récent au plus ancien. Aucune fenêtre de dates ne masque
    une commande en attente, même ancienne."""
    annotated = annotate_orders(orders, now)

    def created(order: Dict[str, Any]) -> datetime:
        return _aware(order.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc)

    pending = sorted([o for o in annotated if o.get("status") == "pending"], key=created)
    others = sorted([o for o in annotated if o.get("status") != "pending"],
                    key=created, reverse=True)
    return pending + others


def dashboard_actions(
    checklist: Dict[str, Any],
    orders: Iterable[Dict[str, Any]],
    unread_messages: int = 0,
    unpaid_invoices: int = 0,
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Actions cliquables du tableau de bord, dans l'ordre d'urgence."""
    annotated = annotate_orders(orders, now)
    pending = [o for o in annotated if o.get("status") == "pending"]
    old_pending = [o for o in pending if o["is_old_pending"]]
    confirmed = [o for o in annotated if o.get("status") == "confirmed"]
    actions: List[Dict[str, Any]] = []
    if old_pending:
        actions.append({
            "key": "old_pending_orders",
            "label": f"{len(old_pending)} commande(s) en attente depuis plus de 48 h",
            "detail": "Les plus anciennes sont en tête de la liste : confirmez ou annulez.",
            "count": len(old_pending),
            "action": "orders",
            "urgent": True,
        })
    elif pending:
        actions.append({
            "key": "pending_orders",
            "label": f"{len(pending)} commande(s) à confirmer",
            "detail": "Le commerçant attend votre réponse.",
            "count": len(pending),
            "action": "orders",
            "urgent": True,
        })
    if confirmed:
        actions.append({
            "key": "orders_to_ship",
            "label": f"{len(confirmed)} commande(s) confirmée(s) à expédier",
            "detail": "Préparez les produits, puis marquez comme expédiée.",
            "count": len(confirmed),
            "action": "orders",
            "urgent": False,
        })
    if unread_messages:
        actions.append({
            "key": "unread_messages",
            "label": f"{unread_messages} message(s) non lu(s)",
            "detail": "Répondez à vos commerçants.",
            "count": unread_messages,
            "action": "messages",
            "urgent": False,
        })
    if unpaid_invoices:
        actions.append({
            "key": "unpaid_invoices",
            "label": f"{unpaid_invoices} facture(s) non payée(s)",
            "detail": "Vérifiez le reste à payer de chaque commande livrée.",
            "count": unpaid_invoices,
            "action": "invoices",
            "urgent": False,
        })
    next_step = (checklist or {}).get("next_step")
    if next_step and not (checklist or {}).get("complete"):
        actions.append({
            "key": f"onboarding_{next_step['key']}",
            "label": next_step["label"],
            "detail": next_step["detail"],
            "count": None,
            "action": next_step["action"],
            "urgent": False,
        })
    return actions


def delivery_detail(
    order: Dict[str, Any],
    merchant: Optional[Dict[str, Any]] = None,
    store: Optional[Dict[str, Any]] = None,
    viewer_role: str = "supplier",
) -> Dict[str, Any]:
    """Adresse et téléphone de livraison du détail commande, plus la
    suite concrète. Rien n'est inventé : un champ absent reste absent
    et l'écran demande de le compléter."""
    merchant = merchant or {}
    store = store or {}
    address = (_text(order.get("delivery_address")) or _text(store.get("address"))
               or _text(merchant.get("address")))
    city = _text(order.get("delivery_city")) or _text(store.get("city")) or _text(merchant.get("city"))
    phone = (_text(order.get("delivery_phone")) or _text(store.get("phone"))
             or _text(merchant.get("phone")))
    contact = (_text(order.get("delivery_contact_name")) or _text(store.get("name"))
               or _text(merchant.get("name")))
    status = order.get("status") or "pending"
    role = "merchant" if viewer_role == "merchant" else "supplier"
    missing = []
    if not address:
        missing.append("adresse de livraison")
    if not phone:
        missing.append("téléphone de livraison")
    return {
        "delivery_address": address,
        "delivery_city": city,
        "delivery_phone": phone,
        "delivery_contact_name": contact,
        "delivery_complete": not missing,
        "delivery_missing": missing,
        "status": status,
        "status_label": STATUS_LABELS.get(status, "Statut inconnu"),
        "next_step": NEXT_STEPS.get(status, {}).get(role, ""),
        "country_label": COUNTRY_LABEL,
        "currency_label": CURRENCY_LABEL,
    }


def format_fcfa(amount: Any) -> str:
    try:
        value = float(amount or 0)
    except (TypeError, ValueError):
        value = 0.0
    return f"{value:,.0f}".replace(",", " ") + f" {CURRENCY_LABEL}"


def purchase_order_text(
    order: Dict[str, Any],
    items: Iterable[Dict[str, Any]],
    supplier_name: str,
    merchant_name: str,
    delivery: Optional[Dict[str, Any]] = None,
) -> str:
    """Bon de commande en texte, prêt à envoyer depuis l'écran
    (partage, WhatsApp, email) : mêmes mots et mêmes montants FCFA
    que la commande enregistrée."""
    lines = [
        f"Bon de commande {order.get('order_id') or ''}".strip(),
        f"Commerçant : {merchant_name or 'Non précisé'}",
        f"Fournisseur : {supplier_name or 'Non précisé'}",
        f"Statut : {STATUS_LABELS.get(order.get('status') or '', 'Statut inconnu')}",
        "",
    ]
    total = 0.0
    for item in items or []:
        quantity = item.get("quantity") or 0
        unit_price = float(item.get("unit_price") or 0)
        line_total = float(item.get("total_price") or (quantity * unit_price))
        total += line_total
        lines.append(
            f"- {item.get('product_name') or 'Produit'} : {quantity} × "
            f"{format_fcfa(unit_price)} = {format_fcfa(line_total)}")
    lines.append("")
    lines.append(f"Total : {format_fcfa(order.get('total_amount') if order.get('total_amount') is not None else total)}")
    expected = _aware(order.get("expected_delivery"))
    if expected:
        lines.append(f"Livraison attendue : {expected.strftime('%d/%m/%Y')}")
    detail = delivery or {}
    if detail.get("delivery_address"):
        address = detail["delivery_address"]
        if detail.get("delivery_city"):
            address = f"{address}, {detail['delivery_city']}"
        lines.append(f"Adresse de livraison : {address}")
    if detail.get("delivery_phone"):
        lines.append(f"Téléphone de livraison : {detail['delivery_phone']}")
    if _text(order.get("notes")):
        lines.append(f"Notes : {_text(order.get('notes'))}")
    lines.append("")
    lines.append("Envoyé depuis Stockman Pro.")
    return "\n".join(lines)


def _normalize_name(value: Any) -> str:
    text = unicodedata.normalize("NFKD", _text(value).lower())
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _normalize_phone(value: Any) -> str:
    digits = re.sub(r"\D", "", _text(value))
    if digits.startswith("00221"):
        digits = digits[5:]
    elif digits.startswith("221") and len(digits) > 9:
        digits = digits[3:]
    return digits


def duplicate_reasons(first: Dict[str, Any], second: Dict[str, Any]) -> List[str]:
    """Pourquoi deux fiches semblent être le même fournisseur."""
    reasons = []
    email_a = _text(first.get("email")).lower()
    email_b = _text(second.get("email")).lower()
    if email_a and email_a == email_b:
        reasons.append("même adresse email")
    phone_a = _normalize_phone(first.get("phone"))
    phone_b = _normalize_phone(second.get("phone"))
    if phone_a and phone_a == phone_b:
        reasons.append("même numéro de téléphone")
    name_a = _normalize_name(first.get("name"))
    name_b = _normalize_name(second.get("name"))
    if name_a and name_a == name_b:
        reasons.append("même nom")
    linked_a = _text(first.get("linked_user_id"))
    linked_b = _text(second.get("linked_user_id"))
    if linked_a and linked_a == linked_b:
        reasons.append("même compte fournisseur connecté")
    return reasons


def find_duplicates(fiches: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Paires de fiches en double probable, avec la raison de l'alerte."""
    active = [f for f in (fiches or []) if f.get("is_active") is not False]
    pairs = []
    for index, first in enumerate(active):
        for second in active[index + 1:]:
            reasons = duplicate_reasons(first, second)
            if reasons:
                pairs.append({
                    "supplier_id": first.get("supplier_id"),
                    "supplier_name": first.get("name"),
                    "duplicate_id": second.get("supplier_id"),
                    "duplicate_name": second.get("name"),
                    "reasons": reasons,
                    "alert": (
                        f"« {first.get('name')} » et « {second.get('name')} » semblent "
                        f"être le même fournisseur ({', '.join(reasons)}). "
                        "Fusionnez-les pour garder une seule fiche."),
                })
    return pairs


def merge_fiche_fields(primary: Dict[str, Any], duplicate: Dict[str, Any]) -> Dict[str, Any]:
    """Champs de la fiche conservée après fusion : les valeurs de la
    fiche principale d'abord, les trous comblés par le doublon, aucun
    rattachement connecté perdu."""
    merged: Dict[str, Any] = {}
    for field in ("name", "contact_name", "email", "phone", "address", "notes",
                  "linked_user_id"):
        merged[field] = _text(primary.get(field)) or _text(duplicate.get(field)) or None
    for field in ("delivery_delay", "payment_conditions"):
        merged[field] = _text(primary.get(field)) or _text(duplicate.get(field))
    supplied = []
    for source in (primary, duplicate):
        for part in re.split(r"[,;]", _text(source.get("products_supplied"))):
            cleaned = part.strip()
            if cleaned and cleaned not in supplied:
                supplied.append(cleaned)
    merged["products_supplied"] = ", ".join(supplied)
    return merged
