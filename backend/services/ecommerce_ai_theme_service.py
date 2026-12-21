"""Service léger d'assistance IA pour la personnalisation de la boutique en ligne.

Conçu pour rester très économique :
- L'extraction des couleurs dominantes du logo est 100 % locale (Pillow, 0 appel LLM).
- La génération utilise au maximum 1 appel JSON compact vers Gemini (gemini-2.5-flash)
  uniquement à la demande du commerçant, avec quota mensuel et repli déterministe.
- N'invente jamais de produits, prix ni faux avis clients ; ne publie jamais sans aperçu.
"""

from __future__ import annotations

import colorsys
import copy
import io
import json
import logging
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence

from PIL import Image, UnidentifiedImageError

import ecommerce_themes
from enterprise_access import normalize_plan

logger = logging.getLogger("stockman.ecommerce_ai_theme")

SECTION_MODEL_IDS = ("atelier", "marche", "vitrine", "eclat", "prestige", "bazar", "restaurant-braise", "restaurant-table", "restaurant-comptoir")
COLOR_SCHEMES = ("light", "cream", "sand", "dark", "midnight")
FONT_PAIRINGS = ("modern", "editorial", "friendly", "technical", "condensed")
HEADING_SCALES = ("standard", "large", "extra-large")
CORNER_STYLES = ("rounded", "square")
BUTTON_STYLES = ("solid", "outline", "soft")
SECTION_SPACINGS = ("compact", "normal", "airy")
CARD_RATIOS = ("square", "portrait", "landscape")
TRUST_ICONS = ("truck", "shield", "clock", "sparkles", "card", "whatsapp")

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def ai_theme_limit_for_plan(plan: Optional[str]) -> int:
    return 15 if normalize_plan(plan) == "enterprise" else 5


def _current_month_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


async def get_ai_theme_quota(db: Any, owner_user_id: str, plan: Optional[str]) -> Dict[str, Any]:
    month = _current_month_key()
    limit = ai_theme_limit_for_plan(plan)
    doc = await db.ecommerce_ai_theme_usage.find_one(
        {"owner_user_id": owner_user_id, "month": month},
        {"_id": 0, "used": 1},
    )
    used = int((doc or {}).get("used") or 0)
    return {
        "used": used,
        "limit": limit,
        "remaining": max(0, limit - used),
        "month": month,
    }


async def record_ai_theme_usage(db: Any, owner_user_id: str, slug: str, plan: Optional[str]) -> Dict[str, Any]:
    month = _current_month_key()
    limit = ai_theme_limit_for_plan(plan)
    now = datetime.now(timezone.utc)
    await db.ecommerce_ai_theme_usage.update_one(
        {"owner_user_id": owner_user_id, "month": month},
        {
            "$inc": {"used": 1},
            "$set": {"updated_at": now, "last_slug": slug, "plan": normalize_plan(plan)},
            "$setOnInsert": {"owner_user_id": owner_user_id, "month": month, "created_at": now},
        },
        upsert=True,
    )
    doc = await db.ecommerce_ai_theme_usage.find_one(
        {"owner_user_id": owner_user_id, "month": month},
        {"_id": 0, "used": 1},
    )
    used = int((doc or {}).get("used") or 0)
    return {
        "used": used,
        "limit": limit,
        "remaining": max(0, limit - used),
        "month": month,
    }


def _to_hex(rgb: Sequence[int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def _color_distance(a: Sequence[int], b: Sequence[int]) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])


def extract_dominant_colors_from_bytes(image_bytes: bytes) -> Optional[Dict[str, str]]:
    """Extrait une couleur primaire et secondaire depuis les octets du logo (100 % local)."""
    if not image_bytes:
        return None
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            rgba = img.convert("RGBA").resize((48, 48), Image.Resampling.BILINEAR)
            pixels = list(rgba.getdata())
    except (UnidentifiedImageError, OSError, ValueError):
        return None

    buckets: Counter[tuple[int, int, int]] = Counter()
    for r, g, b, a in pixels:
        if a < 128:
            continue
        # Ignorer blancs quasi purs et noirs quasi purs (fonds)
        if (r > 238 and g > 238 and b > 238) or (r < 18 and g < 18 and b < 18):
            continue
        # Quantifier par pas de 16 pour regrouper les nuances proches
        qr, qg, qb = (r // 16) * 16 + 8, (g // 16) * 16 + 8, (b // 16) * 16 + 8
        buckets[(min(255, qr), min(255, qg), min(255, qb))] += 1

    if not buckets:
        return None

    # Favoriser les couleurs vives quand il y en a
    def score(item: tuple[tuple[int, int, int], int]) -> float:
        (r, g, b), count = item
        _, s, _ = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        return float(count) * (1.0 + s * 1.8)

    ranked = [rgb for rgb, _ in sorted(buckets.items(), key=score, reverse=True)]
    primary = ranked[0]
    secondary = next((c for c in ranked[1:] if _color_distance(primary, c) >= 90), None)
    if secondary is None:
        h, s, v = colorsys.rgb_to_hsv(primary[0] / 255.0, primary[1] / 255.0, primary[2] / 255.0)
        alt_v = min(0.92, v + 0.22) if v < 0.6 else max(0.25, v - 0.25)
        r2, g2, b2 = colorsys.hsv_to_rgb((h + 0.08) % 1.0, max(0.2, s * 0.8), alt_v)
        secondary = (int(r2 * 255), int(g2 * 255), int(b2 * 255))

    return {
        "brand_color": _to_hex(primary),
        "secondary_color": _to_hex(secondary),
    }


def _clean_text(value: Any, max_length: int) -> Optional[str]:
    if not isinstance(value, str):
        return None
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", value).strip()
    if not cleaned:
        return None
    return cleaned[:max_length]


def _pick_enum(value: Any, allowed: Sequence[str], fallback: str) -> str:
    return value if isinstance(value, str) and value in allowed else fallback


def _pick_color(value: Any, fallback: str) -> str:
    if isinstance(value, str) and HEX_COLOR_RE.fullmatch(value.strip()):
        return value.strip().upper()
    return fallback


def _deterministic_plan(
    *,
    store_name: str,
    prompt: str,
    categories: Sequence[str],
    preferred_model_id: Optional[str],
) -> Dict[str, Any]:
    text = f"{prompt} {' '.join(categories)}".lower()

    if any(k in text for k in ("mode", "vetement", "vêtement", "robe", "couture", "chaussure", "bijou", "sac", "tissu")):
        model_id, scheme, font, corner, ratio, btn = "atelier", "cream", "editorial", "square", "portrait", "solid"
        brand, secondary = "#1F2937", "#B45309"
    elif any(k in text for k in ("beaute", "beauté", "cosmet", "cosmét", "parfum", "savon", "soin", "peau", "cheveux")):
        model_id, scheme, font, corner, ratio, btn = "eclat", "sand", "editorial", "rounded", "portrait", "soft"
        brand, secondary = "#9D174D", "#D97706"
    elif any(k in text for k in ("fast-food", "fast food", "burger", "pizza", "tacos", "snack", "comptoir", "kebab", "sandwich")):
        model_id, scheme, font, corner, ratio, btn = "restaurant-comptoir", "light", "friendly", "rounded", "square", "solid"
        brand, secondary = "#DC2626", "#F59E0B"
    elif any(k in text for k in ("restaurant", "traiteur", "brasserie", "bistrot", "grill", "cuisine", "chef", "menu", "plats")):
        if any(k in text for k in ("clair", "lumineux", "élégant", "elegant", "table", "gastronomique")):
            model_id, scheme, font, corner, ratio, btn = "restaurant-table", "cream", "editorial", "rounded", "portrait", "outline"
            brand, secondary = "#7C2D12", "#166534"
        else:
            model_id, scheme, font, corner, ratio, btn = "restaurant-braise", "dark", "condensed", "square", "landscape", "solid"
            brand, secondary = "#F97316", "#FACC15"
    elif any(k in text for k in ("food", "epicerie", "épicerie", "fruits", "patisserie", "pâtisserie", "boisson", "manger")):
        model_id, scheme, font, corner, ratio, btn = "marche", "light", "friendly", "rounded", "square", "solid"
        brand, secondary = "#047857", "#EA580C"
    elif any(k in text for k in ("tech", "electronique", "électronique", "telephone", "téléphone", "pc", "informatique", "audio", "gaming")):
        model_id, scheme, font, corner, ratio, btn = "vitrine", "midnight", "technical", "square", "square", "solid"
        brand, secondary = "#2563EB", "#0EA5E9"
    elif any(k in text for k in ("luxe", "prestige", "montre", "or ", "artisanat", "deco", "déco", "mobilier")):
        model_id, scheme, font, corner, ratio, btn = "prestige", "dark", "editorial", "square", "portrait", "outline"
        brand, secondary = "#D97706", "#F59E0B"
    else:
        model_id, scheme, font, corner, ratio, btn = "vitrine", "light", "modern", "rounded", "square", "solid"
        brand, secondary = "#0F766E", "#EA580C"

    if preferred_model_id in SECTION_MODEL_IDS:
        model_id = preferred_model_id

    if any(k in text for k in ("sombre", "dark", "nuit", "noir")):
        scheme = "midnight" if model_id == "vitrine" else "dark"
    elif any(k in text for k in ("sable", "chaud", "chaleureux", "beige")):
        scheme = "sand"
    elif any(k in text for k in ("creme", "crème", "pastel", "doux")):
        scheme = "cream"

    cat_hint = f" · {', '.join(list(categories)[:3])}" if categories else ""
    safe_store = store_name.strip() or "Notre boutique"
    return {
        "model_id": model_id,
        "brand_color": brand,
        "secondary_color": secondary,
        "color_scheme": scheme,
        "font_pairing": font,
        "heading_scale": "extra-large" if model_id == "restaurant-braise" else "large" if model_id.startswith("restaurant-") else "standard",
        "corner_style": corner,
        "button_style": btn,
        "section_spacing": "normal",
        "card_image_ratio": ratio,
        "announcement_text": f"Commandez en ligne chez {safe_store} · Paiement simple et livraison rapide",
        "hero_heading": f"Bienvenue chez {safe_store}",
        "hero_subheading": f"Découvrez nos articles sélectionnés avec soin{cat_hint}. Commandez en quelques clics et suivez votre livraison en temps réel.",
        "hero_button_label": "Découvrir le catalogue",
        "footer_text": f"{safe_store} — Commandez en toute confiance, paiement direct et suivi de commande intégré.",
        "trust_items": [
            {"icon": "truck", "title": "Livraison rapide", "text": "Expédition suivie vers votre quartier ou en point relais."},
            {"icon": "card", "title": "Paiement sécurisé", "text": "Réglez facilement par Orange Money, Wave ou à la réception."},
            {"icon": "whatsapp", "title": "Service client réactif", "text": "Une question avant de commander ? Écrivez-nous directement."},
        ],
        "faq_items": [
            {"question": "Comment passer commande sur la boutique ?", "answer": "Ajoutez vos articles au panier, choisissez votre mode de livraison puis validez votre commande en quelques secondes."},
            {"question": "Quels moyens de paiement sont acceptés ?", "answer": "Vous pouvez payer selon les options proposées par la boutique (Orange Money, Wave ou à la livraison)."},
            {"question": "Comment suivre ma livraison ?", "answer": "Dès votre commande validée, son statut et les informations de livraison s'affichent automatiquement sur votre page de suivi."},
        ],
        "source": "fallback",
    }


def _extract_json_block(raw_text: str) -> Optional[Dict[str, Any]]:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _normalize_plan_output(
    raw: Optional[Mapping[str, Any]],
    fallback: Dict[str, Any],
    *,
    preferred_model_id: Optional[str],
    extracted_colors: Optional[Mapping[str, str]],
) -> Dict[str, Any]:
    data = raw or {}
    model_id = _pick_enum(data.get("model_id"), SECTION_MODEL_IDS, fallback["model_id"])
    if preferred_model_id in SECTION_MODEL_IDS:
        model_id = preferred_model_id

    brand_color = (
        extracted_colors.get("brand_color")
        if extracted_colors and HEX_COLOR_RE.fullmatch(str(extracted_colors.get("brand_color") or ""))
        else _pick_color(data.get("brand_color"), fallback["brand_color"])
    )
    secondary_color = (
        extracted_colors.get("secondary_color")
        if extracted_colors and HEX_COLOR_RE.fullmatch(str(extracted_colors.get("secondary_color") or ""))
        else _pick_color(data.get("secondary_color"), fallback["secondary_color"])
    )

    trust_raw = data.get("trust_items") if isinstance(data.get("trust_items"), list) else []
    trust_items = []
    for item in trust_raw[:3]:
        if not isinstance(item, Mapping):
            continue
        title = _clean_text(item.get("title"), 60)
        txt = _clean_text(item.get("text"), 140)
        if title and txt:
            trust_items.append({"icon": _pick_enum(item.get("icon"), TRUST_ICONS, "shield"), "title": title, "text": txt})
    if not trust_items:
        trust_items = fallback["trust_items"]

    faq_raw = data.get("faq_items") if isinstance(data.get("faq_items"), list) else []
    faq_items = []
    for item in faq_raw[:3]:
        if not isinstance(item, Mapping):
            continue
        q = _clean_text(item.get("question"), 140)
        a = _clean_text(item.get("answer"), 600)
        if q and a:
            faq_items.append({"question": q, "answer": a})
    if not faq_items:
        faq_items = fallback["faq_items"]

    return {
        "model_id": model_id,
        "brand_color": brand_color,
        "secondary_color": secondary_color,
        "color_scheme": _pick_enum(data.get("color_scheme"), COLOR_SCHEMES, fallback["color_scheme"]),
        "font_pairing": _pick_enum(data.get("font_pairing"), FONT_PAIRINGS, fallback["font_pairing"]),
        "heading_scale": _pick_enum(data.get("heading_scale"), HEADING_SCALES, fallback.get("heading_scale", "standard")),
        "corner_style": _pick_enum(data.get("corner_style"), CORNER_STYLES, fallback["corner_style"]),
        "button_style": _pick_enum(data.get("button_style"), BUTTON_STYLES, fallback["button_style"]),
        "section_spacing": _pick_enum(data.get("section_spacing"), SECTION_SPACINGS, fallback["section_spacing"]),
        "card_image_ratio": _pick_enum(data.get("card_image_ratio"), CARD_RATIOS, fallback["card_image_ratio"]),
        "announcement_text": _clean_text(data.get("announcement_text"), 120) or fallback["announcement_text"],
        "hero_heading": _clean_text(data.get("hero_heading"), 120) or fallback["hero_heading"],
        "hero_subheading": _clean_text(data.get("hero_subheading"), 600) or fallback["hero_subheading"],
        "hero_button_label": _clean_text(data.get("hero_button_label"), 32) or fallback["hero_button_label"],
        "footer_text": _clean_text(data.get("footer_text"), 300) or fallback["footer_text"],
        "trust_items": trust_items,
        "faq_items": faq_items,
        "source": "gemini" if raw else "fallback",
    }


async def generate_ai_theme_plan(
    *,
    store_name: str,
    prompt: str,
    product_names: Sequence[str],
    categories: Sequence[str],
    gemini_model: Any = None,
    extracted_colors: Optional[Mapping[str, str]] = None,
    preferred_model_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Génère la direction artistique et les textes de la boutique en 1 appel compact Gemini."""
    fallback = _deterministic_plan(
        store_name=store_name,
        prompt=prompt,
        categories=categories,
        preferred_model_id=preferred_model_id,
    )

    if gemini_model is None:
        return _normalize_plan_output(None, fallback, preferred_model_id=preferred_model_id, extracted_colors=extracted_colors)

    system_prompt = (
        "Tu es un directeur artistique e-commerce francophone. "
        "Retourne UNIQUEMENT un objet JSON valide (sans markdown) pour configurer une boutique.\n"
        f"Boutique : {store_name}\n"
        f"Consigne commerçant : {prompt[:400]}\n"
        f"Catégories réelles : {', '.join(list(categories)[:10]) or 'Non renseignées'}\n"
        f"Exemples de produits réels : {', '.join(list(product_names)[:12]) or 'Non renseignés'}\n"
        "Contraintes :\n"
        f"- model_id parmi {list(SECTION_MODEL_IDS)}\n"
        f"- color_scheme parmi {list(COLOR_SCHEMES)}\n"
        f"- font_pairing parmi {list(FONT_PAIRINGS)}\n"
        f"- heading_scale parmi {list(HEADING_SCALES)}\n"
        "- restaurant-braise : restaurant premium sombre ; restaurant-table : restaurant clair éditorial ; restaurant-comptoir : fast-food/comptoir\n"
        f"- corner_style parmi {list(CORNER_STYLES)}\n"
        f"- button_style parmi {list(BUTTON_STYLES)}\n"
        f"- section_spacing parmi {list(SECTION_SPACINGS)}\n"
        f"- card_image_ratio parmi {list(CARD_RATIOS)}\n"
        "- brand_color et secondary_color au format #RRGGBB\n"
        "- announcement_text <= 100 car., hero_heading <= 90 car., hero_subheading <= 240 car., hero_button_label <= 28 car., footer_text <= 220 car.\n"
        f"- trust_items : liste de 3 objets {{icon parmi {list(TRUST_ICONS)}, title <= 50 car., text <= 120 car.}}\n"
        "- faq_items : liste de 3 objets {question <= 120 car., answer <= 320 car.}\n"
        "Ne jamais inventer de faux prix, de fausses promos ou de faux avis clients."
    )

    try:
        response = gemini_model.generate_content(system_prompt)
        raw_text = getattr(response, "text", None) or ""
        parsed = _extract_json_block(raw_text)
        return _normalize_plan_output(parsed, fallback, preferred_model_id=preferred_model_id, extracted_colors=extracted_colors)
    except Exception as exc:
        logger.warning("Fallback déterministe suite à une erreur Gemini AI theme : %s", exc)
        return _normalize_plan_output(None, fallback, preferred_model_id=preferred_model_id, extracted_colors=extracted_colors)


def apply_ai_plan_to_document(
    base_document: Mapping[str, Any],
    plan: Mapping[str, Any],
    *,
    can_edit_structure: bool,
) -> Dict[str, Any]:
    """Applique la proposition IA à un document de thème sans écraser le logo ni les pages perso."""
    doc = copy.deepcopy(dict(base_document))
    gs = doc.setdefault("global_settings", {})
    for key in (
        "brand_color",
        "secondary_color",
        "color_scheme",
        "font_pairing",
        "heading_scale",
        "corner_style",
        "button_style",
        "section_spacing",
        "card_image_ratio",
        "announcement_text",
        "footer_text",
    ):
        if plan.get(key):
            gs[key] = plan[key]
    gs.setdefault("show_payment_badges", True)

    home = next((p for p in doc.get("pages", []) if p.get("kind") == "home"), None)
    if home is None:
        return ecommerce_themes.validate_theme_document(doc)

    sections = home.setdefault("sections", [])
    hero = next((s for s in sections if s.get("type") == "hero"), None)
    if hero is not None:
        hs = hero.setdefault("settings", {})
        if plan.get("hero_heading"):
            hs["heading"] = plan["hero_heading"]
        if plan.get("hero_subheading"):
            hs["subheading"] = plan["hero_subheading"]
        if plan.get("hero_button_label"):
            hs["button_label"] = plan["hero_button_label"]

    trust_blocks = [
        {
            "id": f"ai-trust-{idx + 1}",
            "type": "trust-item",
            "type_version": 1,
            "settings": {
                "icon": item["icon"],
                "title": item["title"],
                "text": item["text"],
            },
        }
        for idx, item in enumerate(plan.get("trust_items") or [])
    ]

    if can_edit_structure and trust_blocks:
        trust_sec = next((s for s in sections if s.get("type") == "trust-bar"), None)
        if trust_sec is not None:
            trust_sec["blocks"] = trust_blocks
            trust_sec.setdefault("settings", {})["surface_tone"] = "tinted"
        else:
            new_trust = {
                "id": "trust-bar-ai",
                "type": "trust-bar",
                "type_version": 1,
                "settings": {"surface_tone": "tinted"},
                "blocks": trust_blocks,
            }
            hero_idx = next((i for i, s in enumerate(sections) if s.get("type") == "hero"), -1)
            sections.insert(hero_idx + 1, new_trust)
    elif trust_blocks:
        # Mode guidé (mobile Starter/Pro) : on renseigne les blocs features existants s'ils y sont
        feat_sec = next((s for s in sections if s.get("type") == "features"), None)
        if feat_sec is not None and isinstance(feat_sec.get("blocks"), list):
            for idx, blk in enumerate(feat_sec["blocks"][:3]):
                if idx < len(plan.get("trust_items") or []):
                    item = plan["trust_items"][idx]
                    bs = blk.setdefault("settings", {})
                    bs["title"] = item["title"][:40]
                    bs["text"] = item["text"]

    faq_sec = next((s for s in sections if s.get("type") == "faq"), None)
    faq_items = plan.get("faq_items") or []
    if faq_sec is not None and faq_items:
        if can_edit_structure:
            faq_sec["blocks"] = [
                {
                    "id": f"ai-faq-{idx + 1}",
                    "type": "question",
                    "type_version": 1,
                    "settings": {"question": item["question"], "answer": item["answer"]},
                }
                for idx, item in enumerate(faq_items)
            ]
        else:
            for idx, blk in enumerate(faq_sec.get("blocks") or []):
                if idx < len(faq_items):
                    bs = blk.setdefault("settings", {})
                    bs["question"] = faq_items[idx]["question"]
                    bs["answer"] = faq_items[idx]["answer"]

    return ecommerce_themes.validate_theme_document(doc)
