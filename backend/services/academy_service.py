# -*- coding: utf-8 -*-
"""
Service métier de Stockman Academy :
- Pilotage complet depuis l'admin : activation globale, par plan (Starter/Pro/Enterprise),
  activation de l'examen, signataire, seuil, durée, codes d'accès / cohortes partenaires
- Évaluation réelle des missions pratiques sur les données MongoDB du commerçant
- Suivi des leçons, quiz de module, entonnoir par module et tableau des apprenants
- Examens chronométrés randomisés (25 questions, 5 par module)
- Émission, vérification publique, révocation et export PDF/QR des certificats
"""

from datetime import datetime, timedelta, timezone
import copy
import os
import random
import re
import secrets
from typing import Any, Dict, List, Optional

from constants.academy_curriculum import (
    ACADEMY_DEFAULT_SIGNATORY,
    ACADEMY_TRACKS,
    get_track,
)
from services.certificate_pdf import generate_certificate_pdf


DEFAULT_TRACK_ID = "fondamentaux_commerce"
SETTINGS_DOC_ID = "stockman_academy_global"
EXAM_NETWORK_GRACE_SECONDS = 90
VALID_PLANS = ("starter", "pro", "enterprise")
VALID_EXAM_ACCESS_MODES = ("free", "enterprise_only", "invite_code")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Any) -> Optional[str]:
    if dt is None:
        return None
    if isinstance(dt, datetime):
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()
    return str(dt)


def _owner_id(user: Any) -> str:
    return getattr(user, "parent_user_id", None) or getattr(user, "user_id", "")


def _is_admin_user(user: Any) -> bool:
    return getattr(user, "role", None) in {"admin", "superadmin"}


def _effective_plan(user: Any) -> str:
    raw = getattr(user, "effective_plan", None) or getattr(user, "plan", None) or "starter"
    normalized = str(raw).strip().lower()
    if normalized == "premium":
        return "enterprise"
    return normalized


def _public_base_url() -> str:
    base = (
        os.environ.get("ACADEMY_PUBLIC_BASE_URL")
        or os.environ.get("PUBLIC_WEB_URL")
        or os.environ.get("PAYMENT_REDIRECT_BASE_URL")
        or "https://stockman.pro"
    )
    return base.rstrip("/")


def certificate_verify_url(certificate_code: str) -> str:
    return f"{_public_base_url()}/certificat/{certificate_code}"


def _default_track_settings(global_settings: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    n1_plans = [p for p in (global_settings.get("enabled_plans") or []) if p in VALID_PLANS]
    exam_enabled = bool(global_settings.get("exam_enabled", True))
    exam_mode = str(global_settings.get("exam_access_mode") or "free").strip().lower()
    if exam_mode not in VALID_EXAM_ACCESS_MODES:
        exam_mode = "free"
    passing = max(50, min(100, int(global_settings.get("passing_score_percent") or 80)))
    global_dur = max(10, min(120, int(global_settings.get("exam_duration_minutes") or 30)))

    out: Dict[str, Dict[str, Any]] = {}
    for t in ACADEMY_TRACKS:
        tid = t["track_id"]
        default_plans = list(n1_plans) if t.get("required_plan") != "enterprise" else ["enterprise"]
        track_dur = int(t.get("exam_duration_minutes") or 30)
        eff_dur = track_dur if global_dur == 30 else global_dur
        out[tid] = {
            "enabled": True,
            "enabled_plans": default_plans,
            "exam_enabled": exam_enabled,
            "exam_access_mode": exam_mode,
            "passing_score_percent": passing,
            "exam_duration_minutes": eff_dur,
        }
    return out


def get_track_settings(settings: Optional[Dict[str, Any]], track_id: str) -> Dict[str, Any]:
    base_settings = settings or _default_settings()
    defaults = _default_track_settings(base_settings)
    fallback = defaults.get(
        track_id,
        {
            "enabled": True,
            "enabled_plans": ["starter", "pro", "enterprise"],
            "exam_enabled": bool(base_settings.get("exam_enabled", True)),
            "exam_access_mode": base_settings.get("exam_access_mode", "free"),
            "passing_score_percent": int(base_settings.get("passing_score_percent") or 80),
            "exam_duration_minutes": int(base_settings.get("exam_duration_minutes") or 30),
        },
    )
    stored = (base_settings.get("track_settings") or {}).get(track_id)
    if not isinstance(stored, dict):
        return fallback
    plans = [p for p in (stored.get("enabled_plans") if isinstance(stored.get("enabled_plans"), list) else fallback["enabled_plans"]) if p in VALID_PLANS]
    mode = str(stored.get("exam_access_mode") or fallback["exam_access_mode"]).strip().lower()
    if mode not in VALID_EXAM_ACCESS_MODES:
        mode = fallback["exam_access_mode"]
    return {
        "enabled": bool(stored.get("enabled", fallback["enabled"])),
        "enabled_plans": list(dict.fromkeys(plans)),
        "exam_enabled": bool(stored.get("exam_enabled", fallback["exam_enabled"])),
        "exam_access_mode": mode,
        "passing_score_percent": max(50, min(100, int(stored.get("passing_score_percent") or fallback["passing_score_percent"]))),
        "exam_duration_minutes": max(10, min(120, int(stored.get("exam_duration_minutes") or fallback["exam_duration_minutes"]))),
    }


def _default_settings() -> Dict[str, Any]:
    env_mode = (os.environ.get("ACADEMY_EXAM_ACCESS_MODE") or "free").strip().lower()
    if env_mode not in VALID_EXAM_ACCESS_MODES:
        env_mode = "free"
    base = {
        "settings_id": SETTINGS_DOC_ID,
        # Désactivée par défaut jusqu'à activation explicite dans Admin > Academy
        "enabled": False,
        "enabled_plans": ["starter", "pro", "enterprise"],
        "exam_enabled": True,
        "exam_access_mode": env_mode,
        "signatory": (os.environ.get("ACADEMY_SIGNATORY") or ACADEMY_DEFAULT_SIGNATORY).strip(),
        "passing_score_percent": 80,
        "exam_duration_minutes": 30,
        "partner_name": None,
        "partner_signatory": None,
        "updated_at": None,
        "updated_by": None,
    }
    base["track_settings"] = _default_track_settings(base)
    return base


async def get_academy_settings(db: Any) -> Dict[str, Any]:
    defaults = _default_settings()
    stored = await db.academy_settings.find_one({"settings_id": SETTINGS_DOC_ID}, {"_id": 0})
    if not stored:
        return defaults
    merged = {**defaults, **stored}
    merged["enabled"] = bool(merged.get("enabled", False))
    merged["exam_enabled"] = bool(merged.get("exam_enabled", True))
    plans = [p for p in (merged.get("enabled_plans") or []) if p in VALID_PLANS]
    merged["enabled_plans"] = plans
    if merged.get("exam_access_mode") not in VALID_EXAM_ACCESS_MODES:
        merged["exam_access_mode"] = "free"
    merged["passing_score_percent"] = max(50, min(100, int(merged.get("passing_score_percent") or 80)))
    merged["exam_duration_minutes"] = max(10, min(120, int(merged.get("exam_duration_minutes") or 30)))
    merged["signatory"] = (merged.get("signatory") or ACADEMY_DEFAULT_SIGNATORY).strip()
    merged["updated_at"] = _iso(merged.get("updated_at"))
    merged["track_settings"] = {
        t["track_id"]: get_track_settings(merged, t["track_id"]) for t in ACADEMY_TRACKS
    }
    return merged


async def update_academy_settings(db: Any, updates: Dict[str, Any], admin_user: Any = None) -> Dict[str, Any]:
    current = await get_academy_settings(db)
    next_doc = dict(current)

    if "enabled" in updates and updates["enabled"] is not None:
        next_doc["enabled"] = bool(updates["enabled"])
    if "exam_enabled" in updates and updates["exam_enabled"] is not None:
        next_doc["exam_enabled"] = bool(updates["exam_enabled"])
    if "enabled_plans" in updates and updates["enabled_plans"] is not None:
        cleaned_plans = [str(p).strip().lower() for p in updates["enabled_plans"] if str(p).strip().lower() in VALID_PLANS]
        next_doc["enabled_plans"] = list(dict.fromkeys(cleaned_plans))
    if "exam_access_mode" in updates and updates["exam_access_mode"] is not None:
        mode = str(updates["exam_access_mode"]).strip().lower()
        if mode not in VALID_EXAM_ACCESS_MODES:
            raise ValueError("Mode d'accès examen invalide (free, enterprise_only, invite_code).")
        next_doc["exam_access_mode"] = mode
    if "signatory" in updates and updates["signatory"] is not None:
        sig = str(updates["signatory"]).strip()
        if not sig:
            raise ValueError("Le signataire du certificat ne peut pas être vide.")
        next_doc["signatory"] = sig
    if "passing_score_percent" in updates and updates["passing_score_percent"] is not None:
        score = int(updates["passing_score_percent"])
        if score < 50 or score > 100:
            raise ValueError("Le seuil de réussite doit être compris entre 50 et 100 %.")
        next_doc["passing_score_percent"] = score
    if "exam_duration_minutes" in updates and updates["exam_duration_minutes"] is not None:
        dur = int(updates["exam_duration_minutes"])
        if dur < 10 or dur > 120:
            raise ValueError("La durée de l'examen doit être comprise entre 10 et 120 minutes.")
        next_doc["exam_duration_minutes"] = dur
    if "partner_name" in updates:
        pn = (updates["partner_name"] or "").strip()
        next_doc["partner_name"] = pn or None
    if "partner_signatory" in updates:
        ps = (updates["partner_signatory"] or "").strip()
        next_doc["partner_signatory"] = ps or None

    next_track_settings = copy.deepcopy(current.get("track_settings") or _default_track_settings(current))
    if "track_settings" in updates and updates["track_settings"] is not None:
        raw_ts = updates["track_settings"]
        if not isinstance(raw_ts, dict):
            raise ValueError("Format des réglages par niveau invalide.")
        for tid, raw_cfg in raw_ts.items():
            if not get_track(tid):
                raise ValueError(f"Niveau inconnu dans les réglages : '{tid}'.")
            if not isinstance(raw_cfg, dict):
                raise ValueError(f"Réglages invalides pour le niveau '{tid}'.")
            prev_cfg = next_track_settings.get(tid) or get_track_settings(current, tid)
            t_enabled = bool(raw_cfg.get("enabled", prev_cfg["enabled"]))
            raw_plans = raw_cfg.get("enabled_plans")
            if raw_plans is not None:
                if not isinstance(raw_plans, list):
                    raise ValueError(f"Plans invalides pour le niveau '{tid}'.")
                t_plans = list(dict.fromkeys([str(p).strip().lower() for p in raw_plans if str(p).strip().lower() in VALID_PLANS]))
            else:
                t_plans = list(prev_cfg["enabled_plans"])
            t_exam_enabled = bool(raw_cfg.get("exam_enabled", prev_cfg["exam_enabled"]))
            t_mode = str(raw_cfg.get("exam_access_mode") or prev_cfg["exam_access_mode"]).strip().lower()
            if t_mode not in VALID_EXAM_ACCESS_MODES:
                raise ValueError("Mode d'accès examen invalide (free, enterprise_only, invite_code).")
            t_score = int(raw_cfg.get("passing_score_percent", prev_cfg["passing_score_percent"]))
            if t_score < 50 or t_score > 100:
                raise ValueError("Le seuil de réussite doit être compris entre 50 et 100 %.")
            t_dur = int(raw_cfg.get("exam_duration_minutes", prev_cfg["exam_duration_minutes"]))
            if t_dur < 10 or t_dur > 120:
                raise ValueError("La durée de l'examen doit être comprise entre 10 et 120 minutes.")
            next_track_settings[tid] = {
                "enabled": t_enabled,
                "enabled_plans": t_plans,
                "exam_enabled": t_exam_enabled,
                "exam_access_mode": t_mode,
                "passing_score_percent": t_score,
                "exam_duration_minutes": t_dur,
            }
        # Synchroniser les champs globaux hérités sur le Niveau 1 pour compatibilité
        if DEFAULT_TRACK_ID in next_track_settings:
            n1_cfg = next_track_settings[DEFAULT_TRACK_ID]
            next_doc["enabled_plans"] = list(n1_cfg["enabled_plans"])
            next_doc["exam_enabled"] = n1_cfg["exam_enabled"]
            next_doc["exam_access_mode"] = n1_cfg["exam_access_mode"]
            next_doc["passing_score_percent"] = n1_cfg["passing_score_percent"]
            next_doc["exam_duration_minutes"] = n1_cfg["exam_duration_minutes"]
    else:
        # Compatibilité avec les appels hérités mettant à jour les champs globaux directement
        if "enabled_plans" in updates and updates["enabled_plans"] is not None and DEFAULT_TRACK_ID in next_track_settings:
            next_track_settings[DEFAULT_TRACK_ID]["enabled_plans"] = list(next_doc["enabled_plans"])
        for tid in list(next_track_settings.keys()):
            if "exam_enabled" in updates and updates["exam_enabled"] is not None:
                next_track_settings[tid]["exam_enabled"] = next_doc["exam_enabled"]
            if "exam_access_mode" in updates and updates["exam_access_mode"] is not None:
                next_track_settings[tid]["exam_access_mode"] = next_doc["exam_access_mode"]
            if "passing_score_percent" in updates and updates["passing_score_percent"] is not None:
                next_track_settings[tid]["passing_score_percent"] = next_doc["passing_score_percent"]
            if "exam_duration_minutes" in updates and updates["exam_duration_minutes"] is not None:
                next_track_settings[tid]["exam_duration_minutes"] = next_doc["exam_duration_minutes"]

    next_doc["track_settings"] = next_track_settings

    now = _utc_now()
    next_doc["settings_id"] = SETTINGS_DOC_ID
    next_doc["updated_at"] = now
    if admin_user is not None:
        next_doc["updated_by"] = getattr(admin_user, "email", None) or getattr(admin_user, "user_id", None)

    await db.academy_settings.update_one(
        {"settings_id": SETTINGS_DOC_ID},
        {"$set": next_doc},
        upsert=True,
    )
    return await get_academy_settings(db)


def evaluate_user_access(settings: Dict[str, Any], user: Optional[Any]) -> Dict[str, Any]:
    """Détermine si un utilisateur (ou visiteur) a accès à Stockman Academy."""
    enabled = bool(settings.get("enabled", False))
    track_settings = settings.get("track_settings") or {}
    if track_settings:
        active_plans = list(
            dict.fromkeys(
                [
                    p
                    for cfg in track_settings.values()
                    if isinstance(cfg, dict) and cfg.get("enabled", True)
                    for p in (cfg.get("enabled_plans") or [])
                    if p in VALID_PLANS
                ]
            )
        )
    else:
        active_plans = settings.get("enabled_plans") or []

    enabled_plans = active_plans
    is_admin = _is_admin_user(user) if user is not None else False
    plan = _effective_plan(user) if user is not None else None

    if is_admin:
        return {
            "enabled": enabled,
            "available": True,
            "admin_preview": not enabled,
            "reason": None,
            "enabled_plans": enabled_plans,
            "exam_enabled": bool(settings.get("exam_enabled", True)),
            "exam_access_mode": settings.get("exam_access_mode", "free"),
        }

    if not enabled:
        return {
            "enabled": False,
            "available": False,
            "admin_preview": False,
            "reason": "Stockman Academy n'est pas encore activée.",
            "enabled_plans": enabled_plans,
            "exam_enabled": False,
            "exam_access_mode": settings.get("exam_access_mode", "free"),
        }

    if user is not None and plan not in enabled_plans:
        return {
            "enabled": True,
            "available": False,
            "admin_preview": False,
            "reason": f"Stockman Academy n'est pas activée pour le plan {plan}.",
            "enabled_plans": enabled_plans,
            "exam_enabled": bool(settings.get("exam_enabled", True)),
            "exam_access_mode": settings.get("exam_access_mode", "free"),
        }

    return {
        "enabled": True,
        "available": True,
        "admin_preview": False,
        "reason": None,
        "enabled_plans": enabled_plans,
        "exam_enabled": bool(settings.get("exam_enabled", True)),
        "exam_access_mode": settings.get("exam_access_mode", "free"),
    }


async def _assert_academy_access(db: Any, user: Any) -> Dict[str, Any]:
    settings = await get_academy_settings(db)
    access = evaluate_user_access(settings, user)
    if not access["available"]:
        raise PermissionError(access["reason"] or "Stockman Academy n'est pas disponible actuellement.")
    return settings


def _compute_mention(score_percent: float, track: Dict[str, Any]) -> str:
    if score_percent >= track.get("mention_tres_bien_percent", 92):
        return "Très bien"
    if score_percent >= track.get("mention_bien_percent", 85):
        return "Bien"
    return "Admis"


def _enterprise_gateway_info(plan: str) -> Dict[str, Any]:
    """Passerelle directe Starter -> Enterprise et Pro -> Enterprise (jamais Starter -> Pro)."""
    is_enterprise = plan == "enterprise"
    return {
        "current_plan": plan,
        "is_enterprise": is_enterprise,
        "next_track": {
            "track_id": "pilotage_enterprise",
            "level": 2,
            "code": "N2",
            "status": "available",
            "required_plan": "enterprise",
            "title": "Pilotage, CA & Marges, Compta complète, Fournisseurs, Alertes & Équipe",
            "certificate_title": "Direction Commerciale & Pilotage Avancé — Niveau Confirmé",
            "summary": (
                "Conçu pour exploiter toute la puissance de Stockman Enterprise (web + mobile) : "
                "pilotage par KPIs, chiffre d'affaires, marges et pertes, comptabilité complète et registre inaltérable, "
                "fournisseurs et stock avancé, alertes intelligentes et gestion d'équipe (le multi-boutiques est en Niveau 3)."
            ),
            "upgrade_cta": (
                None
                if is_enterprise
                else (
                    "Passer de Pro à Enterprise pour débloquer l'espace web complet et le Niveau 2."
                    if plan == "pro"
                    else "Passer de Starter à Enterprise pour débloquer l'espace web complet et le Niveau 2."
                )
            ),
        },
    }


def _track_exam_duration(settings: Dict[str, Any], track: Dict[str, Any]) -> int:
    t_cfg = get_track_settings(settings, track["track_id"])
    return int(t_cfg.get("exam_duration_minutes") or track.get("exam_duration_minutes") or 30)


def _track_plan_unlocked(
    track: Dict[str, Any],
    user: Any,
    progress: Optional[Dict[str, Any]] = None,
    settings: Optional[Dict[str, Any]] = None,
) -> tuple[bool, Optional[str]]:
    if _is_admin_user(user):
        return True, None
    level = int(track.get("level") or 1)
    t_cfg = get_track_settings(settings, track["track_id"]) if settings is not None else None
    if t_cfg is not None and not t_cfg.get("enabled", True):
        return False, f"Le Niveau {level} est temporairement désactivé par l'administrateur."

    if t_cfg is not None:
        allowed_plans = t_cfg.get("enabled_plans") or []
    elif track.get("required_plan") == "enterprise":
        allowed_plans = ["enterprise"]
    else:
        allowed_plans = list(VALID_PLANS)

    plan = _effective_plan(user)
    if plan in allowed_plans:
        return True, None
    if progress and progress.get("redeemed_access_code"):
        return True, None

    if allowed_plans == ["enterprise"]:
        if plan == "pro":
            return False, f"Le Niveau {level} est inclus avec le plan Enterprise. Passez de Pro à Enterprise (ou utilisez un code cohorte) pour y accéder."
        return False, f"Le Niveau {level} est inclus avec le plan Enterprise. Passez de Starter à Enterprise (ou utilisez un code cohorte) pour y accéder."
    return False, f"Le Niveau {level} n'est pas activé pour le plan {plan} actuellement (ou utilisez un code cohorte)."


VALID_STEP_KINDS = {"story", "explain", "calculator", "check", "practice"}

CALCULATOR_CATALOG: List[Dict[str, str]] = [
    {"id": "margin_discount", "label": "Marge nette & impact d'une remise"},
    {"id": "min_stock", "label": "Stock minimum & alerte de rupture"},
    {"id": "cash_close", "label": "Clôture & contrôle de caisse"},
    {"id": "avg_cost", "label": "Coût moyen pondéré (CMP)"},
    {"id": "credit_impact", "label": "Impact des crédits clients sur la trésorerie"},
    {"id": "profit_cash", "label": "Vrai bénéfice vs ventes & charges"},
    {"id": "stock_rotation", "label": "Rotation du stock & capital immobilisé"},
    {"id": "margin_leaks", "label": "Fuites de marge (pertes & remises)"},
    {"id": "full_pnl", "label": "Compte de résultat complet & seuil de rentabilité"},
    {"id": "reorder_qty", "label": "Quantité exacte à commander fournisseur"},
    {"id": "expiry_promo", "label": "Promo anti-gaspillage avant péremption"},
    {"id": "store_compare", "label": "Comparateur de rentabilité multi-boutiques"},
    {"id": "ecom_funnel", "label": "Entonnoir boutique en ligne (E-com)"},
    {"id": "loyalty_roi", "label": "Retour sur investissement fidélisation / CRM"},
    {"id": "vat_b2b", "label": "TVA & facturation B2B (HT / TVA / TTC)"},
    {"id": "loan_capacity", "label": "Capacité de remboursement & dossier bancaire"},
]
VALID_CALCULATOR_IDS = {c["id"] for c in CALCULATOR_CATALOG}

MISSION_CATALOG: List[Dict[str, Any]] = [
    {
        "mission_id": "none",
        "label": "Aucune mission pratique obligatoire (validée automatiquement)",
        "level": 0,
        "default_target": 1,
        "default_unit_label": "étape validée",
        "default_app_hint": "Aucune action requise dans l'application pour ce module.",
    },
    {
        "mission_id": "catalog_structured",
        "label": "N1 · Enregistrer au moins 3 produits complets (prix achat + vente)",
        "level": 1,
        "default_target": 3,
        "default_unit_label": "produits complets",
        "default_app_hint": "Onglet Produits > Ajouter ou modifier un produit (prix d'achat > 0 et prix de vente > 0).",
    },
    {
        "mission_id": "first_sale_recorded",
        "label": "N1 · Enregistrer au moins 1 vente en caisse",
        "level": 1,
        "default_target": 1,
        "default_unit_label": "vente enregistrée",
        "default_app_hint": "Onglet Caisse (POS) > Enregistrer une vente.",
    },
    {
        "mission_id": "stock_movement_tracked",
        "label": "N1 · Enregistrer au moins 1 mouvement de stock (entrée ou ajustement)",
        "level": 1,
        "default_target": 1,
        "default_unit_label": "mouvement de stock",
        "default_app_hint": "Onglet Stock / Produits > Ajouter une entrée de stock ou un ajustement.",
    },
    {
        "mission_id": "customer_created",
        "label": "N1 · Créer au moins 1 fiche client",
        "level": 1,
        "default_target": 1,
        "default_unit_label": "client créé",
        "default_app_hint": "Onglet Clients > Nouveau client.",
    },
    {
        "mission_id": "finance_initialized",
        "label": "N1 · Initialiser la caisse ou saisir une dépense",
        "level": 1,
        "default_target": 1,
        "default_unit_label": "opération finance",
        "default_app_hint": "Onglet Finances / Caisse > Ouvrir la caisse ou enregistrer une dépense.",
    },
    {
        "mission_id": "n2_pilotage_ready",
        "label": "N2 · 5 produits complets et 3 ventes enregistrées",
        "level": 2,
        "default_target": 8,
        "default_unit_label": "éléments actifs",
        "default_app_hint": "Complétez au moins 5 fiches produits et enregistrez 3 ventes réelles.",
    },
    {
        "mission_id": "n2_profitability_tracked",
        "label": "N2 · 5 produits complets avec prix d'achat/vente et mouvements ou ventes",
        "level": 2,
        "default_target": 5,
        "default_unit_label": "produits rentables suivis",
        "default_app_hint": "Renseignez les prix d'achat et de vente d'au moins 5 produits puis passez une vente ou un mouvement.",
    },
    {
        "mission_id": "n2_compta_complete",
        "label": "N2 · Ouverture de caisse et au moins 1 dépense ou facture",
        "level": 2,
        "default_target": 2,
        "default_unit_label": "pièces comptables",
        "default_app_hint": "Finances > Ouverture de caisse + Dépenses ou Factures.",
    },
    {
        "mission_id": "n2_stock_replenishment",
        "label": "N2 · Seuils min_stock sur 3 produits ou commande/fournisseur",
        "level": 2,
        "default_target": 3,
        "default_unit_label": "seuils ou commandes",
        "default_app_hint": "Définissez un stock minimum sur 3 articles ou créez un fournisseur/une commande.",
    },
    {
        "mission_id": "n2_alerts_active",
        "label": "N2 · 3 produits avec stock minimum ou 1 règle d'alerte",
        "level": 2,
        "default_target": 3,
        "default_unit_label": "alertes configurées",
        "default_app_hint": "Paramètres / Alertes ou seuils min_stock sur 3 produits.",
    },
    {
        "mission_id": "n2_team_control",
        "label": "N2 · 1 membre d'équipe ou 5 actions tracées",
        "level": 2,
        "default_target": 1,
        "default_unit_label": "contrôle actif",
        "default_app_hint": "Équipe > Inviter un collaborateur ou accumuler 5 ventes/mouvements tracés.",
    },
    {
        "mission_id": "n3_multi_store_ready",
        "label": "N3 · Multi-boutiques (2 boutiques ou 1 boutique + 5 produits)",
        "level": 3,
        "default_target": 1,
        "default_unit_label": "structure prête",
        "default_app_hint": "Paramètres > Boutiques / Multi-sites.",
    },
    {
        "mission_id": "n3_ecom_ready",
        "label": "N3 · Boutique en ligne activée ou catalogue structuré (5 produits)",
        "level": 3,
        "default_target": 1,
        "default_unit_label": "boutique prête",
        "default_app_hint": "Module E-commerce > Activer la vitrine ou compléter 5 produits.",
    },
    {
        "mission_id": "n3_crm_ready",
        "label": "N3 · Base CRM active (au moins 1 fiche client)",
        "level": 3,
        "default_target": 1,
        "default_unit_label": "client CRM",
        "default_app_hint": "Onglet Clients > Enregistrer un client.",
    },
    {
        "mission_id": "n3_b2b_fiscal_ready",
        "label": "N3 · Suivi fiscal B2B (caisse + dépense ou facture)",
        "level": 3,
        "default_target": 2,
        "default_unit_label": "justificatifs",
        "default_app_hint": "Enregistrez une ouverture de caisse et une dépense ou facture.",
    },
    {
        "mission_id": "n3_bankability_ready",
        "label": "N3 · Dossier bancable (caisse + dépense + 5 ventes)",
        "level": 3,
        "default_target": 3,
        "default_unit_label": "piliers validés",
        "default_app_hint": "Caisse initialisée, dépense notée et au moins 5 ventes enregistrées.",
    },
    {
        "mission_id": "n3_growth_ready",
        "label": "N3 · Pilotage croissance (5 produits + 1 client + 3 ventes)",
        "level": 3,
        "default_target": 3,
        "default_unit_label": "indicateurs actifs",
        "default_app_hint": "5 produits actifs, 1 fiche client et 3 ventes enregistrées.",
    },
]
VALID_MISSION_IDS = {m["mission_id"] for m in MISSION_CATALOG}


def _visible_modules(track: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [m for m in (track.get("modules") or []) if not m.get("hidden")]


def _visible_lessons(mod: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [l for l in (mod.get("lessons") or []) if not l.get("hidden")]


def _merge_track_override(base: Dict[str, Any], override: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    merged = copy.deepcopy(base)
    if not override:
        merged["customized"] = False
        merged["updated_at"] = None
        merged["updated_by"] = None
        return merged

    editable_scalar_keys = (
        "title",
        "certificate_title",
        "subtitle",
        "estimated_hours",
        "module_quiz_passing_percent",
        "exam_questions_per_module",
        "exam_question_count",
        "exam_duration_minutes",
        "competencies",
        "modules",
        "exam_bank",
    )
    for key in editable_scalar_keys:
        if key in override and override[key] is not None:
            merged[key] = copy.deepcopy(override[key])
    merged["customized"] = True
    merged["updated_at"] = _iso(override.get("updated_at"))
    merged["updated_by"] = override.get("updated_by")
    return merged


async def list_effective_tracks(db: Optional[Any]) -> List[Dict[str, Any]]:
    overrides_by_id: Dict[str, Dict[str, Any]] = {}
    if db is not None:
        docs = await db.academy_curricula.find({}, {"_id": 0}).to_list(50)
        for doc in docs:
            tid = doc.get("track_id")
            if tid:
                overrides_by_id[tid] = doc
    return [_merge_track_override(base, overrides_by_id.get(base["track_id"])) for base in ACADEMY_TRACKS]


async def get_effective_track(db: Optional[Any], track_id: str) -> Optional[Dict[str, Any]]:
    base = get_track(track_id)
    if not base:
        return None
    override = None
    if db is not None:
        override = await db.academy_curricula.find_one({"track_id": track_id}, {"_id": 0})
    return _merge_track_override(base, override)


async def find_effective_module(db: Optional[Any], module_id: str) -> tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    for track in await list_effective_tracks(db):
        for mod in _visible_modules(track):
            if mod["module_id"] == module_id:
                return track, mod
    return None, None


async def find_effective_lesson(db: Optional[Any], lesson_id: str) -> tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    for track in await list_effective_tracks(db):
        for mod in _visible_modules(track):
            for lesson in _visible_lessons(mod):
                if lesson["lesson_id"] == lesson_id:
                    return track, mod, lesson
    return None, None, None


async def ensure_academy_indexes(db: Any) -> None:
    await db.academy_settings.create_index("settings_id", unique=True)
    await db.academy_curricula.create_index("track_id", unique=True)
    await db.academy_access_codes.create_index("code", unique=True)
    await db.academy_progress.create_index([("user_id", 1), ("track_id", 1)], unique=True)
    await db.academy_exam_attempts.create_index([("user_id", 1), ("track_id", 1), ("started_at", -1)])
    await db.academy_exam_attempts.create_index("attempt_id", unique=True)
    await db.academy_certificates.create_index("certificate_code", unique=True)
    await db.academy_certificates.create_index([("user_id", 1), ("track_id", 1)])
    await db.academy_certificates.create_index("issued_at")


def _sanitize_lesson(lesson: Dict[str, Any], completed_ids: set[str]) -> Dict[str, Any]:
    return {
        "lesson_id": lesson["lesson_id"],
        "order": lesson["order"],
        "title": lesson["title"],
        "duration_minutes": lesson["duration_minutes"],
        "summary": lesson["summary"],
        "objectives": lesson.get("objectives", []),
        "video_url": lesson.get("video_url"),
        "steps": lesson.get("steps", []),
        "sections": lesson.get("sections", []),
        "memo": lesson.get("memo", []),
        "completed": lesson["lesson_id"] in completed_ids,
    }


def _sanitize_quiz_questions(questions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [
        {
            "question_id": q["question_id"],
            "module_id": q.get("module_id"),
            "prompt": q["prompt"],
            "options": q["options"],
        }
        for q in questions
    ]


async def get_public_overview(db: Optional[Any] = None) -> Dict[str, Any]:
    settings = await get_academy_settings(db) if db is not None else _default_settings()
    tracks_out = []
    for track in await list_effective_tracks(db):
        modules_out = []
        total_lessons = 0
        vis_mods = _visible_modules(track)
        for idx, mod in enumerate(vis_mods, start=1):
            vis_lessons = _visible_lessons(mod)
            total_lessons += len(vis_lessons)
            modules_out.append(
                {
                    "module_id": mod["module_id"],
                    "order": idx,
                    "title": mod["title"],
                    "short_title": mod["short_title"],
                    "summary": mod["summary"],
                    "estimated_minutes": mod["estimated_minutes"],
                    "lessons_count": len(vis_lessons),
                    "quiz_count": len(mod.get("quiz") or []),
                    "mission": mod["mission"],
                    "lesson_titles": [l["title"] for l in vis_lessons],
                }
            )
        t_cfg = get_track_settings(settings, track["track_id"])
        tracks_out.append(
            {
                "track_id": track["track_id"],
                "level": track["level"],
                "code": track["code"],
                "required_plan": track.get("required_plan"),
                "track_enabled": t_cfg["enabled"],
                "enabled_plans": t_cfg["enabled_plans"],
                "title": track["title"],
                "certificate_title": track["certificate_title"],
                "subtitle": track["subtitle"],
                "language": track["language"],
                "estimated_hours": track["estimated_hours"],
                "passing_score_percent": t_cfg["passing_score_percent"],
                "exam_question_count": track["exam_question_count"],
                "exam_duration_minutes": _track_exam_duration(settings, track),
                "signatory": settings["signatory"],
                "competencies": track["competencies"],
                "total_lessons": total_lessons,
                "total_modules": len(vis_mods),
                "exam_enabled": t_cfg["exam_enabled"],
                "exam_access_mode": t_cfg["exam_access_mode"],
                "modules": modules_out,
            }
        )
    return {
        "brand": "Stockman Academy",
        "enabled": settings["enabled"],
        "enabled_plans": settings["enabled_plans"],
        "tracks": tracks_out,
        "enterprise_gateway": _enterprise_gateway_info("starter"),
    }


async def evaluate_practical_missions(db: Any, user: Any) -> Dict[str, Dict[str, Any]]:
    """
    Évalue les missions pratiques réelles (Niveau 1 et Niveau 2) à partir des vraies données
    du commerçant dans MongoDB (aucune donnée fictive ou simulée).
    """
    owner_id = _owner_id(user)
    not_demo = {"is_demo": {"$ne": True}}
    not_deleted = {"deleted": {"$ne": True}}
    active_product_filter = {
        "user_id": owner_id,
        **not_demo,
        **not_deleted,
        "is_deleted": {"$ne": True},
    }

    products_count = await db.products.count_documents(
        {
            **active_product_filter,
            "purchase_price": {"$gt": 0},
            "selling_price": {"$gt": 0},
        }
    )
    min_stock_products_count = await db.products.count_documents(
        {
            **active_product_filter,
            "min_stock": {"$gt": 0},
        }
    )
    sales_count = await db.sales.count_documents(
        {
            "user_id": owner_id,
            **not_demo,
            "status": {"$ne": "cancelled"},
        }
    )
    movements_count = await db.stock_movements.count_documents(
        {
            "user_id": owner_id,
            **not_demo,
        }
    )
    customers_count = await db.customers.count_documents(
        {
            "user_id": owner_id,
            **not_demo,
            **not_deleted,
        }
    )
    opening_cash_count = await db.opening_cash.count_documents({"user_id": owner_id})
    expenses_count = await db.expenses.count_documents({"user_id": owner_id, **not_demo})
    invoices_count = await db.invoices.count_documents({"user_id": owner_id, **not_demo})
    suppliers_count = await db.suppliers.count_documents({"user_id": owner_id, **not_demo, **not_deleted})
    orders_count = await db.orders.count_documents({"user_id": owner_id, **not_demo})
    alert_rules_count = await db.alert_rules.count_documents({"user_id": owner_id})
    staff_count = await db.users.count_documents(
        {"parent_user_id": owner_id, **not_deleted, "is_deleted": {"$ne": True}}
    )
    stores_count = await db.stores.count_documents({"user_id": owner_id, **not_deleted, "is_deleted": {"$ne": True}})
    ecom_enabled_count = await db.ecommerce_sites.count_documents({"user_id": owner_id, "enabled": True})

    finance_count = opening_cash_count + expenses_count

    # Niveau 2 : évaluations réelles
    n2_pilotage_current = min(int(products_count), 5) + min(int(sales_count), 3)
    n2_pilotage_done = products_count >= 5 and sales_count >= 3

    n2_profitability_current = min(int(products_count), 5)
    n2_profitability_done = products_count >= 5 and (sales_count + movements_count) >= 1

    n2_compta_current = (1 if opening_cash_count >= 1 else 0) + (1 if (expenses_count + invoices_count) >= 1 else 0)
    n2_compta_done = opening_cash_count >= 1 and (expenses_count + invoices_count) >= 1

    has_supplier_flow = (suppliers_count + orders_count) >= 1
    n2_stock_replenishment_current = 3 if has_supplier_flow else min(int(min_stock_products_count), 3)
    n2_stock_replenishment_done = min_stock_products_count >= 3 or has_supplier_flow

    n2_alerts_current = 3 if alert_rules_count >= 1 else min(int(min_stock_products_count), 3)
    n2_alerts_done = min_stock_products_count >= 3 or alert_rules_count >= 1

    traced_actions = int(sales_count) + int(movements_count)
    n2_team_done = staff_count >= 1 or traced_actions >= 5
    n2_team_current = 1 if n2_team_done else 0

    # Niveau 3 : évaluations réelles
    n3_multi_store_done = stores_count >= 2 or (stores_count >= 1 and products_count >= 5)
    n3_multi_store_current = 1 if n3_multi_store_done else 0

    n3_ecom_done = ecom_enabled_count >= 1 or products_count >= 5
    n3_ecom_current = 1 if n3_ecom_done else 0

    n3_crm_done = customers_count >= 1
    n3_crm_current = 1 if n3_crm_done else 0

    n3_b2b_fiscal_current = (1 if opening_cash_count >= 1 else 0) + (1 if (expenses_count + invoices_count) >= 1 else 0)
    n3_b2b_fiscal_done = n3_b2b_fiscal_current >= 2

    n3_bankability_current = (
        (1 if opening_cash_count >= 1 else 0)
        + (1 if expenses_count >= 1 else 0)
        + (1 if sales_count >= 5 else 0)
    )
    n3_bankability_done = n3_bankability_current >= 3

    n3_growth_current = (
        (1 if products_count >= 5 else 0)
        + (1 if customers_count >= 1 else 0)
        + (1 if sales_count >= 3 else 0)
    )
    n3_growth_done = n3_growth_current >= 3

    return {
        "none": {"current": 1, "target": 1, "completed": True},
        # Niveau 1
        "catalog_structured": {"current": int(products_count), "target": 3, "completed": products_count >= 3},
        "first_sale_recorded": {"current": int(sales_count), "target": 1, "completed": sales_count >= 1},
        "stock_movement_tracked": {"current": int(movements_count), "target": 1, "completed": movements_count >= 1},
        "customer_created": {"current": int(customers_count), "target": 1, "completed": customers_count >= 1},
        "finance_initialized": {"current": int(finance_count), "target": 1, "completed": finance_count >= 1},
        # Niveau 2
        "n2_pilotage_ready": {"current": n2_pilotage_current, "target": 8, "completed": n2_pilotage_done},
        "n2_profitability_tracked": {
            "current": n2_profitability_current,
            "target": 5,
            "completed": n2_profitability_done,
        },
        "n2_compta_complete": {"current": n2_compta_current, "target": 2, "completed": n2_compta_done},
        "n2_stock_replenishment": {
            "current": n2_stock_replenishment_current,
            "target": 3,
            "completed": n2_stock_replenishment_done,
        },
        "n2_alerts_active": {"current": n2_alerts_current, "target": 3, "completed": n2_alerts_done},
        "n2_team_control": {"current": n2_team_current, "target": 1, "completed": n2_team_done},
        # Niveau 3
        "n3_multi_store_ready": {"current": n3_multi_store_current, "target": 1, "completed": n3_multi_store_done},
        "n3_ecom_ready": {"current": n3_ecom_current, "target": 1, "completed": n3_ecom_done},
        "n3_crm_ready": {"current": n3_crm_current, "target": 1, "completed": n3_crm_done},
        "n3_b2b_fiscal_ready": {"current": n3_b2b_fiscal_current, "target": 2, "completed": n3_b2b_fiscal_done},
        "n3_bankability_ready": {"current": n3_bankability_current, "target": 3, "completed": n3_bankability_done},
        "n3_growth_ready": {"current": n3_growth_current, "target": 3, "completed": n3_growth_done},
    }


async def _get_or_init_progress(db: Any, user_id: str, track_id: str) -> Dict[str, Any]:
    doc = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id}, {"_id": 0})
    if doc:
        return doc
    return {
        "user_id": user_id,
        "track_id": track_id,
        "completed_lessons": [],
        "module_quizzes": {},
        "redeemed_access_code": None,
        "updated_at": _utc_now(),
    }


async def _get_active_store_name(db: Any, user: Any) -> Optional[str]:
    owner_id = _owner_id(user)
    active_store_id = getattr(user, "active_store_id", None)
    store = None
    if active_store_id:
        store = await db.stores.find_one({"store_id": active_store_id, "user_id": owner_id}, {"_id": 0, "name": 1})
    if not store:
        store = await db.stores.find_one({"user_id": owner_id}, {"_id": 0, "name": 1})
    return (store or {}).get("name")


def _serialize_certificate(cert: Dict[str, Any]) -> Dict[str, Any]:
    code = cert["certificate_code"]
    return {
        "certificate_code": code,
        "track_id": cert["track_id"],
        "level": cert.get("level", 1),
        "track_title": cert.get("track_title", ""),
        "certificate_title": cert.get("certificate_title", ""),
        "recipient_name": cert.get("recipient_name", ""),
        "store_name": cert.get("store_name") if cert.get("show_store_name", True) else None,
        "show_store_name": cert.get("show_store_name", True),
        "score_percent": cert.get("score_percent"),
        "mention": cert.get("mention", "Admis"),
        "competencies": cert.get("competencies", []),
        "signatory": cert.get("signatory") or ACADEMY_DEFAULT_SIGNATORY,
        "partner_name": cert.get("partner_name"),
        "partner_signatory": cert.get("partner_signatory"),
        "status": cert.get("status", "valid"),
        "revoked_reason": cert.get("revoked_reason"),
        "issued_at": _iso(cert.get("issued_at")),
        "verify_url": certificate_verify_url(code),
        "pdf_path": f"/api/academy/certificates/{code}/pdf",
    }


def _check_exam_access_policy(
    settings: Dict[str, Any],
    user: Any,
    progress: Dict[str, Any],
    track_id: str = DEFAULT_TRACK_ID,
) -> tuple[bool, Optional[str]]:
    if _is_admin_user(user):
        return True, None
    t_cfg = get_track_settings(settings, track_id)
    if not t_cfg.get("exam_enabled", True):
        return False, "Le passage de l'examen final est temporairement en pause pour ce niveau."
    mode = t_cfg.get("exam_access_mode", "free")
    plan = _effective_plan(user)
    if mode == "free":
        return True, None
    if mode == "enterprise_only":
        if plan == "enterprise" or progress.get("redeemed_access_code"):
            return True, None
        return False, "L'examen final est actuellement réservé aux comptes Enterprise (ou sur code d'accès)."
    if mode == "invite_code":
        if progress.get("redeemed_access_code"):
            return True, None
        return False, "Un code d'accès Stockman Academy est requis pour lancer l'examen final."
    return True, None


async def get_user_dashboard(db: Any, user: Any, track_id: str = DEFAULT_TRACK_ID) -> Dict[str, Any]:
    track = await get_effective_track(db, track_id)
    if not track:
        raise ValueError("Parcours introuvable.")

    settings = await _assert_academy_access(db, user)
    access = evaluate_user_access(settings, user)
    user_id = getattr(user, "user_id", "")
    plan = _effective_plan(user)
    progress = await _get_or_init_progress(db, user_id, track_id)
    missions_state = await evaluate_practical_missions(db, user)
    completed_lessons = set(progress.get("completed_lessons") or [])
    module_quizzes = progress.get("module_quizzes") or {}

    vis_modules = _visible_modules(track)
    modules_out = []
    total_lessons = 0
    done_lessons = 0
    passed_quizzes = 0
    done_missions = 0

    for mod_idx, mod in enumerate(vis_modules, start=1):
        mid = mod["module_id"]
        vis_lessons = _visible_lessons(mod)
        lessons_out = []
        for l_idx, lesson in enumerate(vis_lessons, start=1):
            sanitized = _sanitize_lesson(lesson, completed_lessons)
            sanitized["order"] = l_idx
            lessons_out.append(sanitized)
        mod_done_lessons = sum(1 for l in lessons_out if l["completed"])
        total_lessons += len(lessons_out)
        done_lessons += mod_done_lessons

        mod_quiz_questions = mod.get("quiz") or []
        quiz_record = module_quizzes.get(mid) or {}
        quiz_passed = True if len(mod_quiz_questions) == 0 else bool(quiz_record.get("passed"))
        if quiz_passed:
            passed_quizzes += 1

        mission_def = mod["mission"]
        m_eval = missions_state.get(mission_def["mission_id"], {"current": 0, "target": mission_def["target"], "completed": False})
        if m_eval["completed"]:
            done_missions += 1

        modules_out.append(
            {
                "module_id": mid,
                "order": mod_idx,
                "title": mod["title"],
                "short_title": mod["short_title"],
                "summary": mod["summary"],
                "estimated_minutes": mod["estimated_minutes"],
                "lessons": lessons_out,
                "lessons_completed": mod_done_lessons,
                "lessons_total": len(lessons_out),
                "quiz": {
                    "questions": _sanitize_quiz_questions(mod_quiz_questions),
                    "passing_score_percent": track["module_quiz_passing_percent"],
                    "passed": quiz_passed,
                    "best_score_percent": quiz_record.get("best_score_percent"),
                    "attempts_count": quiz_record.get("attempts_count", 0),
                },
                "mission": {
                    **mission_def,
                    "current": m_eval["current"],
                    "completed": m_eval["completed"],
                },
                "module_completed": (mod_done_lessons == len(lessons_out)) and quiz_passed and m_eval["completed"],
            }
        )

    total_modules = len(vis_modules)
    total_steps = total_lessons + total_modules * 2
    done_steps = done_lessons + passed_quizzes + done_missions
    overall_percent = int(round((done_steps / total_steps) * 100)) if total_steps else 0

    all_lessons_done = done_lessons == total_lessons
    all_quizzes_passed = passed_quizzes == total_modules
    all_missions_done = done_missions == total_modules
    pedagogical_eligible = all_lessons_done and all_quizzes_passed and all_missions_done
    track_unlocked, track_lock_reason = _track_plan_unlocked(track, user, progress, settings=settings)
    exam_policy_ok, exam_policy_reason = _check_exam_access_policy(settings, user, progress, track_id=track_id)
    if not track_unlocked:
        exam_policy_ok = False
        exam_policy_reason = track_lock_reason
    exam_eligible = track_unlocked and pedagogical_eligible and exam_policy_ok

    attempts_docs = (
        await db.academy_exam_attempts.find(
            {"user_id": user_id, "track_id": track_id},
            {"_id": 0, "question_ids": 0, "answers": 0},
        )
        .sort("started_at", -1)
        .limit(10)
        .to_list(10)
    )
    attempts = [
        {
            "attempt_id": a["attempt_id"],
            "status": a.get("status", "in_progress"),
            "started_at": _iso(a.get("started_at")),
            "expires_at": _iso(a.get("expires_at")),
            "submitted_at": _iso(a.get("submitted_at")),
            "score_percent": a.get("score_percent"),
            "correct_count": a.get("correct_count"),
            "total_questions": a.get("total_questions"),
            "passed": a.get("passed", False),
            "mention": a.get("mention"),
            "module_breakdown": a.get("module_breakdown", []),
        }
        for a in attempts_docs
    ]

    cert_docs = (
        await db.academy_certificates.find({"user_id": user_id}, {"_id": 0})
        .sort("issued_at", -1)
        .to_list(20)
    )
    certificates = [_serialize_certificate(c) for c in cert_docs]
    track_certificate = next((c for c in certificates if c["track_id"] == track_id and c["status"] == "valid"), None)
    valid_cert_tracks = {c["track_id"] for c in certificates if c["status"] == "valid"}
    store_name = await _get_active_store_name(db, user)

    available_tracks = []
    for t in await list_effective_tracks(db):
        t_prog = progress if t["track_id"] == track_id else await _get_or_init_progress(db, user_id, t["track_id"])
        t_unlocked, t_lock_reason = _track_plan_unlocked(t, user, t_prog, settings=settings)
        t_track_cfg = get_track_settings(settings, t["track_id"])
        t_vis_mods = _visible_modules(t)
        t_vis_lesson_ids = {l["lesson_id"] for m in t_vis_mods for l in _visible_lessons(m)}
        t_total_lessons = len(t_vis_lesson_ids)
        t_done_lessons = len(set(t_prog.get("completed_lessons") or []) & t_vis_lesson_ids)
        available_tracks.append(
            {
                "track_id": t["track_id"],
                "level": t["level"],
                "code": t["code"],
                "title": t["title"],
                "required_plan": t.get("required_plan"),
                "track_enabled": t_track_cfg["enabled"],
                "enabled_plans": t_track_cfg["enabled_plans"],
                "unlocked": t_unlocked,
                "lock_reason": t_lock_reason,
                "total_modules": len(t_vis_mods),
                "total_lessons": t_total_lessons,
                "lessons_completed": t_done_lessons,
                "estimated_hours": t["estimated_hours"],
                "certified": t["track_id"] in valid_cert_tracks,
            }
        )

    t_cfg = get_track_settings(settings, track["track_id"])
    return {
        "admin_preview": access["admin_preview"],
        "available_tracks": available_tracks,
        "track_locked": not track_unlocked,
        "track_lock_reason": track_lock_reason,
        "learner": {
            "user_id": user_id,
            "name": getattr(user, "name", "") or "",
            "email": getattr(user, "email", "") or "",
            "store_name": store_name or "",
            "plan": plan,
            "redeemed_access_code": progress.get("redeemed_access_code"),
        },
        "track": {
            "track_id": track["track_id"],
            "level": track["level"],
            "code": track["code"],
            "required_plan": track.get("required_plan"),
            "track_enabled": t_cfg["enabled"],
            "enabled_plans": t_cfg["enabled_plans"],
            "title": track["title"],
            "certificate_title": track["certificate_title"],
            "subtitle": track["subtitle"],
            "estimated_hours": track["estimated_hours"],
            "passing_score_percent": t_cfg["passing_score_percent"],
            "exam_question_count": track["exam_question_count"],
            "exam_duration_minutes": _track_exam_duration(settings, track),
            "signatory": settings["signatory"],
            "competencies": track["competencies"],
            "exam_enabled": t_cfg["exam_enabled"],
            "exam_access_mode": t_cfg["exam_access_mode"],
        },
        "progress": {
            "overall_percent": overall_percent,
            "lessons_completed": done_lessons,
            "lessons_total": total_lessons,
            "quizzes_passed": passed_quizzes,
            "quizzes_total": total_modules,
            "missions_completed": done_missions,
            "missions_total": total_modules,
            "all_lessons_done": all_lessons_done,
            "all_quizzes_passed": all_quizzes_passed,
            "all_missions_done": all_missions_done,
            "pedagogical_eligible": pedagogical_eligible,
            "exam_policy_ok": exam_policy_ok,
            "exam_policy_reason": exam_policy_reason,
            "exam_eligible": exam_eligible,
        },
        "modules": modules_out,
        "exam_attempts": attempts,
        "certificate": track_certificate,
        "certificates": certificates,
        "enterprise_gateway": _enterprise_gateway_info(plan),
    }


async def complete_lesson(db: Any, user: Any, lesson_id: str) -> Dict[str, Any]:
    settings = await _assert_academy_access(db, user)
    track, mod, lesson = await find_effective_lesson(db, lesson_id)
    if not track or not mod or not lesson:
        raise ValueError("Leçon introuvable.")

    user_id = getattr(user, "user_id", "")
    track_id = track["track_id"]
    now = _utc_now()
    existing = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id})
    unlocked, lock_reason = _track_plan_unlocked(track, user, existing, settings=settings)
    if not unlocked:
        raise PermissionError(lock_reason or "Ce parcours est réservé au plan Enterprise.")
    completed = list(dict.fromkeys([*(existing.get("completed_lessons") or []), lesson_id])) if existing else [lesson_id]
    module_quizzes = (existing.get("module_quizzes") or {}) if existing else {}

    await db.academy_progress.update_one(
        {"user_id": user_id, "track_id": track_id},
        {
            "$set": {
                "user_id": user_id,
                "owner_id": _owner_id(user),
                "user_name": getattr(user, "name", "") or "",
                "user_email": getattr(user, "email", "") or "",
                "plan": _effective_plan(user),
                "track_id": track_id,
                "completed_lessons": completed,
                "module_quizzes": module_quizzes,
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    return {
        "lesson_id": lesson_id,
        "module_id": mod["module_id"],
        "track_id": track_id,
        "completed": True,
        "completed_lessons_count": len(completed),
    }


async def submit_module_quiz(db: Any, user: Any, module_id: str, answers: Dict[str, int]) -> Dict[str, Any]:
    settings = await _assert_academy_access(db, user)
    track, mod = await find_effective_module(db, module_id)
    if not track or not mod:
        raise ValueError("Module introuvable.")

    user_id = getattr(user, "user_id", "")
    track_id = track["track_id"]
    existing = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id})
    unlocked, lock_reason = _track_plan_unlocked(track, user, existing, settings=settings)
    if not unlocked:
        raise PermissionError(lock_reason or "Ce parcours est réservé au plan Enterprise.")

    questions = mod["quiz"]
    correct_count = 0
    results = []
    for q in questions:
        qid = q["question_id"]
        chosen = answers.get(qid)
        is_correct = chosen is not None and int(chosen) == int(q["correct_index"])
        if is_correct:
            correct_count += 1
        results.append(
            {
                "question_id": qid,
                "chosen_index": chosen,
                "correct_index": q["correct_index"],
                "is_correct": is_correct,
                "explanation": q["explanation"],
            }
        )

    total = len(questions)
    score_percent = round((correct_count / total) * 100, 1) if total else 0.0
    passing_threshold = track["module_quiz_passing_percent"]
    passed = score_percent >= passing_threshold

    now = _utc_now()
    completed_lessons = list((existing or {}).get("completed_lessons") or [])
    module_quizzes = dict((existing or {}).get("module_quizzes") or {})
    prev = module_quizzes.get(module_id) or {}
    best_score = max(float(prev.get("best_score_percent") or 0.0), score_percent)

    module_quizzes[module_id] = {
        "passed": bool(prev.get("passed")) or passed,
        "last_score_percent": score_percent,
        "best_score_percent": best_score,
        "attempts_count": int(prev.get("attempts_count") or 0) + 1,
        "updated_at": now.isoformat(),
    }

    await db.academy_progress.update_one(
        {"user_id": user_id, "track_id": track_id},
        {
            "$set": {
                "user_id": user_id,
                "owner_id": _owner_id(user),
                "user_name": getattr(user, "name", "") or "",
                "user_email": getattr(user, "email", "") or "",
                "plan": _effective_plan(user),
                "track_id": track_id,
                "completed_lessons": completed_lessons,
                "module_quizzes": module_quizzes,
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )

    return {
        "module_id": module_id,
        "score_percent": score_percent,
        "passing_score_percent": passing_threshold,
        "correct_count": correct_count,
        "total_questions": total,
        "passed": passed,
        "results": results,
    }


async def redeem_access_code(db: Any, user: Any, raw_code: str, track_id: str = DEFAULT_TRACK_ID) -> Dict[str, Any]:
    await _assert_academy_access(db, user)
    code = (raw_code or "").strip().upper()
    if not code:
        raise ValueError("Saisissez un code d'accès valide.")

    doc = await db.academy_access_codes.find_one({"code": code})
    if not doc or not doc.get("active", True):
        raise ValueError("Code d'accès introuvable ou désactivé.")

    allowed_tracks = [t for t in (doc.get("allowed_tracks") or []) if get_track(t)]
    if allowed_tracks and track_id not in allowed_tracks:
        allowed_codes = [get_track(t)["code"] for t in allowed_tracks if get_track(t)]
        raise ValueError(f"Ce code d'accès est réservé aux niveaux : {', '.join(allowed_codes)}.")

    max_uses = int(doc.get("max_uses") or 0)
    used_count = int(doc.get("used_count") or 0)
    if max_uses > 0 and used_count >= max_uses:
        raise ValueError("Ce code d'accès a atteint sa limite d'utilisation.")

    user_id = getattr(user, "user_id", "")
    now = _utc_now()
    existing = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id})
    already_redeemed = (existing or {}).get("redeemed_access_code")

    await db.academy_progress.update_one(
        {"user_id": user_id, "track_id": track_id},
        {
            "$set": {
                "user_id": user_id,
                "owner_id": _owner_id(user),
                "user_name": getattr(user, "name", "") or "",
                "user_email": getattr(user, "email", "") or "",
                "plan": _effective_plan(user),
                "track_id": track_id,
                "redeemed_access_code": code,
                "partner_name": doc.get("partner_name"),
                "partner_signatory": doc.get("partner_signatory"),
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now, "completed_lessons": [], "module_quizzes": {}},
        },
        upsert=True,
    )

    if already_redeemed != code:
        await db.academy_access_codes.update_one(
            {"code": code},
            {"$set": {"used_count": used_count + 1, "last_used_at": now}},
        )

    return {
        "code": code,
        "partner_name": doc.get("partner_name"),
        "redeemed": True,
    }


def _draw_exam_questions(track: Dict[str, Any]) -> List[Dict[str, Any]]:
    per_mod = int(track.get("exam_questions_per_module", 5))
    bank = track["exam_bank"]
    by_mod: Dict[str, List[Dict[str, Any]]] = {}
    for q in bank:
        by_mod.setdefault(q["module_id"], []).append(q)

    selected: List[Dict[str, Any]] = []
    for mod in _visible_modules(track):
        pool = list(by_mod.get(mod["module_id"], []))
        random.shuffle(pool)
        selected.extend(pool[:per_mod])
    random.shuffle(selected)
    return selected


async def start_exam(db: Any, user: Any, track_id: str = DEFAULT_TRACK_ID) -> Dict[str, Any]:
    track = await get_effective_track(db, track_id)
    if not track:
        raise ValueError("Parcours introuvable.")

    settings = await _assert_academy_access(db, user)
    dashboard = await get_user_dashboard(db, user, track_id=track_id)
    if dashboard.get("track_locked"):
        raise PermissionError(dashboard.get("track_lock_reason") or "Ce parcours est réservé au plan Enterprise.")
    if not dashboard["progress"]["pedagogical_eligible"]:
        mod_count = len(_visible_modules(track))
        raise PermissionError(
            f"Terminez toutes les leçons, validez les {mod_count} quiz de module et accomplissez les {mod_count} missions pratiques avant de lancer l'examen."
        )
    if not dashboard["progress"]["exam_policy_ok"]:
        raise PermissionError(dashboard["progress"]["exam_policy_reason"] or "Accès à l'examen non autorisé.")

    user_id = getattr(user, "user_id", "")
    now = _utc_now()
    t_cfg = get_track_settings(settings, track_id)
    duration_min = _track_exam_duration(settings, track)
    passing_score = int(t_cfg["passing_score_percent"])
    expires_at = now + timedelta(minutes=duration_min)

    questions = _draw_exam_questions(track)
    attempt_id = f"exam_{secrets.token_hex(8)}"

    attempt_doc = {
        "attempt_id": attempt_id,
        "user_id": user_id,
        "owner_id": _owner_id(user),
        "track_id": track_id,
        "status": "in_progress",
        "question_ids": [q["question_id"] for q in questions],
        "total_questions": len(questions),
        "duration_minutes": duration_min,
        "passing_score_percent": passing_score,
        "started_at": now,
        "expires_at": expires_at,
        "submitted_at": None,
        "score_percent": None,
        "passed": False,
    }
    await db.academy_exam_attempts.insert_one(attempt_doc)

    return {
        "attempt_id": attempt_id,
        "track_id": track_id,
        "duration_minutes": duration_min,
        "passing_score_percent": passing_score,
        "started_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
        "questions": _sanitize_quiz_questions(questions),
    }


async def _generate_unique_certificate_code(db: Any) -> str:
    year = _utc_now().year
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(15):
        suffix = "".join(secrets.choice(alphabet) for _ in range(6))
        code = f"STK-ACAD-{year}-{suffix}"
        exists = await db.academy_certificates.find_one({"certificate_code": code}, {"_id": 1})
        if not exists:
            return code
    return f"STK-ACAD-{year}-{secrets.token_hex(4).upper()}"


async def submit_exam(
    db: Any,
    user: Any,
    attempt_id: str,
    answers: Dict[str, int],
    recipient_name: Optional[str] = None,
    store_name: Optional[str] = None,
    show_store_name: bool = True,
) -> Dict[str, Any]:
    settings = await _assert_academy_access(db, user)
    user_id = getattr(user, "user_id", "")
    attempt = await db.academy_exam_attempts.find_one({"attempt_id": attempt_id, "user_id": user_id})
    if not attempt:
        raise ValueError("Session d'examen introuvable.")
    if attempt.get("status") == "submitted":
        raise ValueError("Cet examen a déjà été soumis.")

    track = await get_effective_track(db, attempt["track_id"])
    if not track:
        raise ValueError("Parcours introuvable.")

    now = _utc_now()
    expires_at = attempt.get("expires_at")
    if isinstance(expires_at, datetime):
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        timed_out = now > (expires_at + timedelta(seconds=EXAM_NETWORK_GRACE_SECONDS))
    else:
        timed_out = False

    t_cfg = get_track_settings(settings, attempt["track_id"])
    passing_score = int(attempt.get("passing_score_percent") or t_cfg["passing_score_percent"])
    bank_map = {q["question_id"]: q for q in track["exam_bank"]}
    module_titles = {m["module_id"]: m["short_title"] for m in track["modules"]}

    correct_count = 0
    per_mod_stats: Dict[str, Dict[str, int]] = {}
    question_review = []

    for qid in attempt.get("question_ids") or []:
        q = bank_map.get(qid)
        if not q:
            continue
        mid = q["module_id"]
        stat = per_mod_stats.setdefault(mid, {"correct": 0, "total": 0})
        stat["total"] += 1

        chosen = answers.get(qid)
        is_correct = (not timed_out) and (chosen is not None) and int(chosen) == int(q["correct_index"])
        if is_correct:
            correct_count += 1
            stat["correct"] += 1

        question_review.append(
            {
                "question_id": qid,
                "module_id": mid,
                "prompt": q["prompt"],
                "chosen_index": chosen,
                "correct_index": q["correct_index"],
                "is_correct": is_correct,
                "explanation": q["explanation"],
            }
        )

    total = len(question_review)
    score_percent = round((correct_count / total) * 100, 1) if total else 0.0
    passed = (not timed_out) and (score_percent >= passing_score)
    mention = _compute_mention(score_percent, track) if passed else None

    module_breakdown = [
        {
            "module_id": m["module_id"],
            "title": module_titles[m["module_id"]],
            "correct": per_mod_stats.get(m["module_id"], {}).get("correct", 0),
            "total": per_mod_stats.get(m["module_id"], {}).get("total", 0),
            "percent": round(
                (per_mod_stats.get(m["module_id"], {}).get("correct", 0) / per_mod_stats.get(m["module_id"], {}).get("total", 1)) * 100,
                1,
            ),
        }
        for m in track["modules"]
        if m["module_id"] in per_mod_stats
    ]

    await db.academy_exam_attempts.update_one(
        {"attempt_id": attempt_id},
        {
            "$set": {
                "status": "submitted",
                "submitted_at": now,
                "timed_out": timed_out,
                "answers": answers,
                "correct_count": correct_count,
                "total_questions": total,
                "score_percent": score_percent,
                "passed": passed,
                "mention": mention,
                "module_breakdown": module_breakdown,
            }
        },
    )

    certificate_out = None
    if passed:
        final_name = (recipient_name or getattr(user, "name", "") or "Commerçant Stockman").strip()
        final_store = (store_name if store_name is not None else await _get_active_store_name(db, user)) or ""
        progress = await _get_or_init_progress(db, user_id, track["track_id"])
        partner_name = progress.get("partner_name") or settings.get("partner_name")
        partner_signatory = progress.get("partner_signatory") or settings.get("partner_signatory")

        existing_cert = await db.academy_certificates.find_one(
            {"user_id": user_id, "track_id": track["track_id"], "status": "valid"},
            {"_id": 0},
        )
        if existing_cert:
            best_score = max(float(existing_cert.get("score_percent") or 0.0), score_percent)
            best_mention = _compute_mention(best_score, track)
            await db.academy_certificates.update_one(
                {"certificate_code": existing_cert["certificate_code"]},
                {
                    "$set": {
                        "recipient_name": final_name,
                        "store_name": final_store.strip(),
                        "show_store_name": bool(show_store_name),
                        "score_percent": best_score,
                        "mention": best_mention,
                        "signatory": settings["signatory"],
                        "partner_name": partner_name,
                        "partner_signatory": partner_signatory,
                        "updated_at": now,
                    }
                },
            )
            updated = await db.academy_certificates.find_one({"certificate_code": existing_cert["certificate_code"]}, {"_id": 0})
            certificate_out = _serialize_certificate(updated)
        else:
            code = await _generate_unique_certificate_code(db)
            cert_doc = {
                "certificate_code": code,
                "user_id": user_id,
                "owner_id": _owner_id(user),
                "user_email": getattr(user, "email", ""),
                "plan_at_issue": _effective_plan(user),
                "track_id": track["track_id"],
                "level": track["level"],
                "track_title": track["title"],
                "certificate_title": track["certificate_title"],
                "recipient_name": final_name,
                "store_name": final_store.strip(),
                "show_store_name": bool(show_store_name),
                "score_percent": score_percent,
                "mention": mention,
                "competencies": track["competencies"],
                "signatory": settings["signatory"],
                "partner_id": None,
                "partner_name": partner_name,
                "partner_signatory": partner_signatory,
                "attempt_id": attempt_id,
                "status": "valid",
                "revoked_reason": None,
                "issued_at": now,
                "updated_at": now,
            }
            await db.academy_certificates.insert_one(cert_doc)
            certificate_out = _serialize_certificate(cert_doc)

    return {
        "attempt_id": attempt_id,
        "timed_out": timed_out,
        "score_percent": score_percent,
        "passing_score_percent": passing_score,
        "correct_count": correct_count,
        "total_questions": total,
        "passed": passed,
        "mention": mention,
        "module_breakdown": module_breakdown,
        "review": question_review,
        "certificate": certificate_out,
    }


async def verify_certificate(db: Any, certificate_code: str) -> Optional[Dict[str, Any]]:
    normalized = (certificate_code or "").strip().upper()
    if not normalized:
        return None
    cert = await db.academy_certificates.find_one({"certificate_code": normalized}, {"_id": 0})
    if not cert:
        return None
    return _serialize_certificate(cert)


async def build_certificate_pdf(db: Any, certificate_code: str) -> Optional[tuple[bytes, str]]:
    normalized = (certificate_code or "").strip().upper()
    cert = await db.academy_certificates.find_one({"certificate_code": normalized}, {"_id": 0})
    if not cert:
        return None
    if cert.get("status") != "valid":
        raise PermissionError("Ce certificat n'est plus valide.")
    pdf_bytes = generate_certificate_pdf(cert, certificate_verify_url(normalized))
    filename = f"Certificat_Stockman_Academy_{normalized}.pdf"
    return pdf_bytes, filename


async def create_access_code(
    db: Any,
    code: Optional[str],
    label: str,
    max_uses: int = 50,
    partner_name: Optional[str] = None,
    partner_signatory: Optional[str] = None,
    allowed_tracks: Optional[List[str]] = None,
    admin_user: Any = None,
) -> Dict[str, Any]:
    cleaned = (code or "").strip().upper().replace(" ", "")
    if not cleaned:
        cleaned = f"ACAD-{secrets.token_hex(3).upper()}"
    if len(cleaned) < 4 or len(cleaned) > 32:
        raise ValueError("Le code doit contenir entre 4 et 32 caractères.")
    exists = await db.academy_access_codes.find_one({"code": cleaned}, {"_id": 1})
    if exists:
        raise ValueError("Ce code d'accès existe déjà.")

    valid_allowed_tracks: List[str] = []
    if allowed_tracks:
        valid_allowed_tracks = list(dict.fromkeys([str(t).strip() for t in allowed_tracks if get_track(str(t).strip())]))

    now = _utc_now()
    doc = {
        "code": cleaned,
        "label": (label or cleaned).strip(),
        "max_uses": max(0, int(max_uses or 0)),
        "used_count": 0,
        "partner_name": (partner_name or "").strip() or None,
        "partner_signatory": (partner_signatory or "").strip() or None,
        "allowed_tracks": valid_allowed_tracks,
        "active": True,
        "created_at": now,
        "created_by": getattr(admin_user, "email", None) if admin_user is not None else None,
        "last_used_at": None,
    }
    await db.academy_access_codes.insert_one(doc)
    return {
        **{k: v for k, v in doc.items() if k != "_id"},
        "created_at": _iso(doc["created_at"]),
        "last_used_at": None,
    }


async def set_access_code_active(db: Any, code: str, active: bool) -> Optional[Dict[str, Any]]:
    cleaned = (code or "").strip().upper()
    existing = await db.academy_access_codes.find_one({"code": cleaned}, {"_id": 0})
    if not existing:
        return None
    await db.academy_access_codes.update_one({"code": cleaned}, {"$set": {"active": bool(active)}})
    updated = await db.academy_access_codes.find_one({"code": cleaned}, {"_id": 0})
    updated["created_at"] = _iso(updated.get("created_at"))
    updated["last_used_at"] = _iso(updated.get("last_used_at"))
    return updated


async def get_admin_summary(db: Any, limit: int = 100, track_id: Optional[str] = None) -> Dict[str, Any]:
    settings = await get_academy_settings(db)
    selected_track_id = track_id or DEFAULT_TRACK_ID
    effective_tracks = await list_effective_tracks(db)
    tracks_by_id = {t["track_id"]: t for t in effective_tracks}
    track = tracks_by_id.get(selected_track_id) or tracks_by_id.get(DEFAULT_TRACK_ID) or (effective_tracks[0] if effective_tracks else None)

    progress_query = {"track_id": track_id} if track_id else {}
    progress_docs = (
        await db.academy_progress.find(progress_query, {"_id": 0})
        .sort("updated_at", -1)
        .limit(limit)
        .to_list(limit)
    )
    learners_count = await db.academy_progress.count_documents(progress_query)
    attempts_filter = {"status": "submitted", **({"track_id": track_id} if track_id else {})}
    attempts_submitted = await db.academy_exam_attempts.count_documents(attempts_filter)
    attempts_passed = await db.academy_exam_attempts.count_documents({**attempts_filter, "passed": True})
    certs_filter_base = {"track_id": track_id} if track_id else {}
    certs_valid = await db.academy_certificates.count_documents({**certs_filter_base, "status": "valid"})
    certs_revoked = await db.academy_certificates.count_documents({**certs_filter_base, "status": "revoked"})

    pass_rate = round((attempts_passed / attempts_submitted) * 100, 1) if attempts_submitted else 0.0

    certs_docs = (
        await db.academy_certificates.find(certs_filter_base, {"_id": 0})
        .sort("issued_at", -1)
        .limit(limit)
        .to_list(limit)
    )
    cert_by_user_track = {
        (c.get("user_id"), c.get("track_id")): c for c in certs_docs if c.get("status") == "valid"
    }

    # Entonnoir par module (pour le parcours sélectionné) & répartition par plan
    plan_breakdown = {"starter": 0, "pro": 0, "enterprise": 0}
    module_funnel = []
    if track:
        funnel_progress = [p for p in progress_docs if (p.get("track_id") or DEFAULT_TRACK_ID) == track["track_id"]]
        for mod in _visible_modules(track):
            mid = mod["module_id"]
            mod_lesson_ids = {l["lesson_id"] for l in _visible_lessons(mod)}
            lessons_done_learners = 0
            quiz_passed_learners = 0
            for p in funnel_progress:
                completed = set(p.get("completed_lessons") or [])
                if mod_lesson_ids.issubset(completed):
                    lessons_done_learners += 1
                if ((p.get("module_quizzes") or {}).get(mid) or {}).get("passed"):
                    quiz_passed_learners += 1
            module_funnel.append(
                {
                    "module_id": mid,
                    "order": mod["order"],
                    "title": mod["short_title"],
                    "lessons_completed_learners": lessons_done_learners,
                    "quiz_passed_learners": quiz_passed_learners,
                }
            )

    # Liste des apprenants avec enrichissement profil si présent
    learners = []
    for p in progress_docs:
        uid = p.get("user_id")
        p_track_id = p.get("track_id") or DEFAULT_TRACK_ID
        p_track = tracks_by_id.get(p_track_id) or track
        p_vis_mods = _visible_modules(p_track) if p_track else []
        p_total_lessons = sum(len(_visible_lessons(m)) for m in p_vis_mods) if p_track else 15
        p_total_modules = len(p_vis_mods) if p_track else 5

        user_doc = await db.users.find_one({"user_id": uid}, {"_id": 0, "name": 1, "email": 1, "plan": 1, "effective_plan": 1})
        plan = (
            (user_doc or {}).get("effective_plan")
            or (user_doc or {}).get("plan")
            or p.get("plan")
            or "starter"
        ).lower()
        if plan == "premium":
            plan = "enterprise"
        if plan in plan_breakdown:
            plan_breakdown[plan] += 1

        completed_count = len(p.get("completed_lessons") or [])
        quizzes_passed_count = sum(1 for q in (p.get("module_quizzes") or {}).values() if isinstance(q, dict) and q.get("passed"))
        cert_info = cert_by_user_track.get((uid, p_track_id))

        learners.append(
            {
                "user_id": uid,
                "track_id": p_track_id,
                "track_code": (p_track or {}).get("code", "N1"),
                "name": (user_doc or {}).get("name") or p.get("user_name") or "—",
                "email": (user_doc or {}).get("email") or p.get("user_email") or "—",
                "plan": plan,
                "lessons_completed": completed_count,
                "lessons_total": p_total_lessons,
                "quizzes_passed": quizzes_passed_count,
                "quizzes_total": p_total_modules,
                "redeemed_access_code": p.get("redeemed_access_code"),
                "certified": bool(cert_info),
                "certificate_code": cert_info["certificate_code"] if cert_info else None,
                "updated_at": _iso(p.get("updated_at")),
            }
        )

    certificates = [
        {
            **_serialize_certificate(c),
            "user_id": c.get("user_id"),
            "user_email": c.get("user_email"),
            "plan_at_issue": c.get("plan_at_issue"),
        }
        for c in certs_docs
    ]

    codes_docs = (
        await db.academy_access_codes.find({}, {"_id": 0})
        .sort("created_at", -1)
        .limit(100)
        .to_list(100)
    )
    access_codes = [
        {
            **c,
            "created_at": _iso(c.get("created_at")),
            "last_used_at": _iso(c.get("last_used_at")),
        }
        for c in codes_docs
    ]

    return {
        "settings": settings,
        "selected_track_id": track["track_id"] if track else DEFAULT_TRACK_ID,
        "tracks": [
            {
                "track_id": t["track_id"],
                "level": t["level"],
                "code": t["code"],
                "title": t["title"],
                "customized": bool(t.get("customized")),
                "modules_count": len(_visible_modules(t)),
                "lessons_count": sum(len(_visible_lessons(m)) for m in _visible_modules(t)),
            }
            for t in effective_tracks
        ],
        "stats": {
            "active_learners": learners_count,
            "exams_submitted": attempts_submitted,
            "exams_passed": attempts_passed,
            "pass_rate_percent": pass_rate,
            "certificates_valid": certs_valid,
            "certificates_revoked": certs_revoked,
            "plan_breakdown": plan_breakdown,
            "exam_access_mode": settings["exam_access_mode"],
            "enabled": settings["enabled"],
        },
        "module_funnel": module_funnel,
        "learners": learners,
        "certificates": certificates,
        "access_codes": access_codes,
    }


async def set_certificate_status(
    db: Any,
    certificate_code: str,
    status: str,
    reason: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    normalized = (certificate_code or "").strip().upper()
    if status not in {"valid", "revoked"}:
        raise ValueError("Statut invalide (valeurs autorisées : valid, revoked).")

    existing = await db.academy_certificates.find_one({"certificate_code": normalized}, {"_id": 0})
    if not existing:
        return None

    now = _utc_now()
    await db.academy_certificates.update_one(
        {"certificate_code": normalized},
        {
            "$set": {
                "status": status,
                "revoked_reason": (reason or "").strip() if status == "revoked" else None,
                "updated_at": now,
            }
        },
    )
    updated = await db.academy_certificates.find_one({"certificate_code": normalized}, {"_id": 0})
    return _serialize_certificate(updated)


# ==============================================================================
# Éditeur de programme (CMS Admin > Academy)
# ==============================================================================


def _slugify_id(raw: str, prefix: str, used: set[str]) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]+", "_", (raw or "").strip().lower()).strip("_")
    base = cleaned or f"{prefix}_{secrets.token_hex(3)}"
    candidate = base
    idx = 2
    while candidate in used:
        candidate = f"{base}_{idx}"
        idx += 1
    used.add(candidate)
    return candidate


def _clean_str_list(values: Any) -> List[str]:
    if not isinstance(values, list):
        return []
    return [str(v).strip() for v in values if str(v).strip()]


def _sanitize_step(raw: Any, lesson_id: str, idx: int, used_step_ids: set[str]) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError(f"Étape {idx} de la leçon '{lesson_id}' invalide.")
    kind = str(raw.get("kind") or "explain").strip().lower()
    if kind not in VALID_STEP_KINDS:
        raise ValueError(f"Type d'étape invalide ({kind}). Valeurs autorisées : {', '.join(sorted(VALID_STEP_KINDS))}.")
    sid = _slugify_id(str(raw.get("step_id") or f"{lesson_id}_s{idx}"), f"{lesson_id}_s{idx}", used_step_ids)
    title = str(raw.get("title") or "").strip()
    if not title:
        raise ValueError(f"Le titre de l'étape {idx} ({lesson_id}) ne peut pas être vide.")

    step_out: Dict[str, Any] = {
        "step_id": sid,
        "kind": kind,
        "badge": str(raw.get("badge") or "Étape").strip(),
        "title": title,
    }
    paragraphs = _clean_str_list(raw.get("paragraphs"))
    if paragraphs:
        step_out["paragraphs"] = paragraphs
    bullets = _clean_str_list(raw.get("bullets"))
    if bullets:
        step_out["bullets"] = bullets
    highlight = str(raw.get("highlight") or "").strip()
    if highlight:
        step_out["highlight"] = highlight
    memo = _clean_str_list(raw.get("memo"))
    if memo:
        step_out["memo"] = memo

    comp = raw.get("comparison")
    if isinstance(comp, dict):
        bad_items = _clean_str_list(comp.get("bad_items"))
        good_items = _clean_str_list(comp.get("good_items"))
        if bad_items or good_items or str(comp.get("bad_label") or "").strip() or str(comp.get("good_label") or "").strip():
            step_out["comparison"] = {
                "bad_label": str(comp.get("bad_label") or "À éviter").strip(),
                "bad_items": bad_items,
                "good_label": str(comp.get("good_label") or "Recommandé").strip(),
                "good_items": good_items,
            }

    if kind == "calculator":
        calc_type = str(raw.get("calculator_type") or "").strip()
        if calc_type not in VALID_CALCULATOR_IDS:
            raise ValueError(f"Calculateur inconnu '{calc_type}' dans l'étape '{title}'.")
        step_out["calculator_type"] = calc_type
        intro = str(raw.get("intro") or "").strip()
        if intro:
            step_out["intro"] = intro

    if kind == "check":
        prompt = str(raw.get("prompt") or "").strip()
        options = _clean_str_list(raw.get("options"))
        if not prompt:
            raise ValueError(f"La question de l'étape interactive '{title}' ne peut pas être vide.")
        if len(options) < 2:
            raise ValueError(f"L'étape interactive '{title}' doit contenir au moins 2 choix de réponse.")
        try:
            correct_index = int(raw.get("correct_index", 0))
        except (TypeError, ValueError):
            raise ValueError(f"Indice de bonne réponse invalide pour '{title}'.")
        if correct_index < 0 or correct_index >= len(options):
            raise ValueError(f"La bonne réponse de '{title}' doit correspondre à l'une des options.")
        step_out["prompt"] = prompt
        step_out["options"] = options
        step_out["correct_index"] = correct_index
        step_out["feedback_correct"] = str(raw.get("feedback_correct") or "Bonne réponse !").strip()
        step_out["feedback_wrong"] = str(raw.get("feedback_wrong") or "Vérifiez bien ce point et réessayez.").strip()

    return step_out


def _sanitize_question(raw: Any, fallback_prefix: str, module_id: str, used_qids: set[str]) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("Format de question invalide.")
    qid = _slugify_id(str(raw.get("question_id") or ""), fallback_prefix, used_qids)
    prompt = str(raw.get("prompt") or "").strip()
    if not prompt:
        raise ValueError(f"L'énoncé de la question '{qid}' ne peut pas être vide.")
    options = _clean_str_list(raw.get("options"))
    if len(options) < 2:
        raise ValueError(f"La question '{prompt[:40]}' doit contenir au moins 2 options.")
    try:
        correct_index = int(raw.get("correct_index", 0))
    except (TypeError, ValueError):
        raise ValueError(f"Indice de réponse invalide sur la question '{prompt[:40]}'.")
    if correct_index < 0 or correct_index >= len(options):
        raise ValueError(f"La bonne réponse de '{prompt[:40]}' est hors limites.")
    explanation = str(raw.get("explanation") or "").strip() or "Voir la leçon associée dans Stockman Academy."
    return {
        "question_id": qid,
        "module_id": module_id,
        "prompt": prompt,
        "options": options,
        "correct_index": correct_index,
        "explanation": explanation,
    }


def _sanitize_and_validate_track_payload(base_track: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Charge utile de programme invalide.")

    title = str(payload.get("title") or base_track["title"]).strip()
    if not title:
        raise ValueError("Le titre du parcours ne peut pas être vide.")
    certificate_title = str(payload.get("certificate_title") or base_track["certificate_title"]).strip()
    if not certificate_title:
        raise ValueError("L'intitulé du certificat ne peut pas être vide.")
    subtitle = str(payload.get("subtitle") or base_track["subtitle"]).strip()

    try:
        estimated_hours = max(1, min(100, int(payload.get("estimated_hours", base_track.get("estimated_hours", 4)))))
        quiz_passing = max(50, min(100, int(payload.get("module_quiz_passing_percent", base_track.get("module_quiz_passing_percent", 75)))))
        per_mod = max(1, min(20, int(payload.get("exam_questions_per_module", base_track.get("exam_questions_per_module", 5)))))
        exam_dur = max(10, min(120, int(payload.get("exam_duration_minutes", base_track.get("exam_duration_minutes", 30)))))
    except (TypeError, ValueError):
        raise ValueError("Les paramètres numériques du parcours sont invalides.")

    competencies = _clean_str_list(payload.get("competencies")) or list(base_track.get("competencies") or [])

    raw_modules = payload.get("modules")
    if not isinstance(raw_modules, list) or len(raw_modules) == 0:
        raise ValueError("Le parcours doit contenir au moins un module.")

    mission_catalog_map = {m["mission_id"]: m for m in MISSION_CATALOG}
    used_module_ids: set[str] = set()
    used_lesson_ids: set[str] = set()
    used_quiz_ids: set[str] = set()
    sanitized_modules: List[Dict[str, Any]] = []

    for m_idx, raw_mod in enumerate(raw_modules, start=1):
        if not isinstance(raw_mod, dict):
            raise ValueError(f"Module #{m_idx} invalide.")
        mid = _slugify_id(str(raw_mod.get("module_id") or ""), f"{base_track['code'].lower()}_mod_{m_idx}", used_module_ids)
        m_title = str(raw_mod.get("title") or "").strip()
        if not m_title:
            raise ValueError(f"Le titre du module #{m_idx} ne peut pas être vide.")
        m_short = str(raw_mod.get("short_title") or m_title[:32]).strip()
        m_summary = str(raw_mod.get("summary") or "").strip()
        try:
            m_minutes = max(5, min(600, int(raw_mod.get("estimated_minutes") or 30)))
        except (TypeError, ValueError):
            m_minutes = 30
        m_hidden = bool(raw_mod.get("hidden", False))

        raw_mission = raw_mod.get("mission") if isinstance(raw_mod.get("mission"), dict) else {}
        mission_id = str(raw_mission.get("mission_id") or "none").strip()
        if mission_id not in VALID_MISSION_IDS:
            raise ValueError(f"Type de mission Stockman invalide : '{mission_id}'.")
        cat_m = mission_catalog_map[mission_id]
        try:
            m_target = max(1, int(raw_mission.get("target") or cat_m["default_target"] or 1))
        except (TypeError, ValueError):
            m_target = int(cat_m["default_target"] or 1)
        mission_out = {
            "mission_id": mission_id,
            "title": str(raw_mission.get("title") or cat_m["label"]).strip(),
            "description": str(raw_mission.get("description") or cat_m["default_app_hint"]).strip(),
            "target": m_target,
            "unit_label": str(raw_mission.get("unit_label") or cat_m["default_unit_label"]).strip(),
            "app_hint": str(raw_mission.get("app_hint") or cat_m["default_app_hint"]).strip(),
        }

        raw_lessons = raw_mod.get("lessons") if isinstance(raw_mod.get("lessons"), list) else []
        sanitized_lessons: List[Dict[str, Any]] = []
        for l_idx, raw_lesson in enumerate(raw_lessons, start=1):
            if not isinstance(raw_lesson, dict):
                raise ValueError(f"Leçon #{l_idx} du module '{m_title}' invalide.")
            lid = _slugify_id(str(raw_lesson.get("lesson_id") or ""), f"{mid}_l{l_idx}", used_lesson_ids)
            l_title = str(raw_lesson.get("title") or "").strip()
            if not l_title:
                raise ValueError(f"Le titre de la leçon #{l_idx} dans '{m_title}' ne peut pas être vide.")
            try:
                l_duration = max(1, min(180, int(raw_lesson.get("duration_minutes") or 5)))
            except (TypeError, ValueError):
                l_duration = 5
            raw_steps = raw_lesson.get("steps") if isinstance(raw_lesson.get("steps"), list) else []
            used_step_ids: set[str] = set()
            steps_out = [_sanitize_step(s, lid, s_idx, used_step_ids) for s_idx, s in enumerate(raw_steps, start=1)]
            if not steps_out:
                steps_out = [
                    {
                        "step_id": f"{lid}_s1",
                        "kind": "explain",
                        "badge": "Essentiel",
                        "title": l_title,
                        "paragraphs": [str(raw_lesson.get("summary") or l_title).strip()],
                    }
                ]
            video_url = str(raw_lesson.get("video_url") or "").strip() or None
            sanitized_lessons.append(
                {
                    "lesson_id": lid,
                    "order": l_idx,
                    "title": l_title,
                    "duration_minutes": l_duration,
                    "summary": str(raw_lesson.get("summary") or "").strip(),
                    "objectives": _clean_str_list(raw_lesson.get("objectives")),
                    "video_url": video_url,
                    "hidden": bool(raw_lesson.get("hidden", False)),
                    "steps": steps_out,
                    "sections": raw_lesson.get("sections") if isinstance(raw_lesson.get("sections"), list) else [],
                    "memo": _clean_str_list(raw_lesson.get("memo")),
                }
            )

        raw_quiz = raw_mod.get("quiz") if isinstance(raw_mod.get("quiz"), list) else []
        sanitized_quiz = [
            _sanitize_question(q, f"qz_{mid}_{q_idx}", mid, used_quiz_ids)
            for q_idx, q in enumerate(raw_quiz, start=1)
        ]

        sanitized_modules.append(
            {
                "module_id": mid,
                "order": m_idx,
                "title": m_title,
                "short_title": m_short,
                "summary": m_summary,
                "estimated_minutes": m_minutes,
                "hidden": m_hidden,
                "mission": mission_out,
                "lessons": sanitized_lessons,
                "quiz": sanitized_quiz,
            }
        )

    visible_mods = [m for m in sanitized_modules if not m.get("hidden")]
    if not visible_mods:
        raise ValueError("Au moins un module doit rester visible dans le parcours.")

    valid_module_ids = {m["module_id"] for m in sanitized_modules}
    raw_exam_bank = payload.get("exam_bank") if isinstance(payload.get("exam_bank"), list) else []
    used_exam_ids: set[str] = set()
    sanitized_exam_bank: List[Dict[str, Any]] = []
    for e_idx, raw_eq in enumerate(raw_exam_bank, start=1):
        if not isinstance(raw_eq, dict):
            raise ValueError(f"Question d'examen #{e_idx} invalide.")
        eq_mid = str(raw_eq.get("module_id") or "").strip()
        if eq_mid not in valid_module_ids:
            raise ValueError(f"La question d'examen #{e_idx} pointe vers un module inexistant ('{eq_mid}').")
        sanitized_exam_bank.append(_sanitize_question(raw_eq, f"ex_{eq_mid}_{e_idx}", eq_mid, used_exam_ids))

    bank_counts: Dict[str, int] = {}
    for q in sanitized_exam_bank:
        bank_counts[q["module_id"]] = bank_counts.get(q["module_id"], 0) + 1
    computed_exam_count = sum(min(per_mod, bank_counts.get(m["module_id"], 0)) for m in visible_mods)

    return {
        "track_id": base_track["track_id"],
        "title": title,
        "certificate_title": certificate_title,
        "subtitle": subtitle,
        "estimated_hours": estimated_hours,
        "module_quiz_passing_percent": quiz_passing,
        "exam_questions_per_module": per_mod,
        "exam_question_count": computed_exam_count,
        "exam_duration_minutes": exam_dur,
        "competencies": competencies,
        "modules": sanitized_modules,
        "exam_bank": sanitized_exam_bank,
    }


async def get_admin_curriculum(db: Any) -> Dict[str, Any]:
    return {
        "tracks": await list_effective_tracks(db),
        "calculators": CALCULATOR_CATALOG,
        "missions": MISSION_CATALOG,
    }


async def save_track_curriculum(
    db: Any,
    track_id: str,
    payload: Dict[str, Any],
    admin_user: Any = None,
) -> Dict[str, Any]:
    base = get_track(track_id)
    if not base:
        raise ValueError("Parcours introuvable.")

    cleaned = _sanitize_and_validate_track_payload(base, payload)
    now = _utc_now()
    cleaned["updated_at"] = now
    cleaned["updated_by"] = (
        getattr(admin_user, "email", None) or getattr(admin_user, "user_id", None)
        if admin_user is not None
        else None
    )

    await db.academy_curricula.update_one(
        {"track_id": track_id},
        {"$set": cleaned},
        upsert=True,
    )
    saved = await get_effective_track(db, track_id)
    return saved


async def reset_track_curriculum(db: Any, track_id: str) -> Dict[str, Any]:
    base = get_track(track_id)
    if not base:
        raise ValueError("Parcours introuvable.")
    await db.academy_curricula.delete_one({"track_id": track_id})
    restored = await get_effective_track(db, track_id)
    return restored
