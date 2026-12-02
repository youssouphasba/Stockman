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
import os
import random
import secrets
from typing import Any, Dict, List, Optional

from constants.academy_curriculum import (
    ACADEMY_DEFAULT_SIGNATORY,
    ACADEMY_TRACKS,
    find_lesson,
    find_module,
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


def _default_settings() -> Dict[str, Any]:
    env_mode = (os.environ.get("ACADEMY_EXAM_ACCESS_MODE") or "free").strip().lower()
    if env_mode not in VALID_EXAM_ACCESS_MODES:
        env_mode = "free"
    return {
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
    enabled_plans = settings.get("enabled_plans") or []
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
    admin_duration = int(settings.get("exam_duration_minutes") or 30)
    track_default = int(track.get("exam_duration_minutes") or 30)
    if admin_duration == 30:
        return track_default
    return admin_duration


def _track_plan_unlocked(track: Dict[str, Any], user: Any, progress: Optional[Dict[str, Any]] = None) -> tuple[bool, Optional[str]]:
    required_plan = track.get("required_plan")
    if required_plan != "enterprise":
        return True, None
    if _is_admin_user(user):
        return True, None
    plan = _effective_plan(user)
    if plan == "enterprise":
        return True, None
    if progress and progress.get("redeemed_access_code"):
        return True, None
    level = int(track.get("level") or 2)
    if plan == "pro":
        return False, f"Le Niveau {level} est inclus avec le plan Enterprise. Passez de Pro à Enterprise (ou utilisez un code cohorte) pour y accéder."
    return False, f"Le Niveau {level} est inclus avec le plan Enterprise. Passez de Starter à Enterprise (ou utilisez un code cohorte) pour y accéder."


async def ensure_academy_indexes(db: Any) -> None:
    await db.academy_settings.create_index("settings_id", unique=True)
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
    for track in ACADEMY_TRACKS:
        modules_out = []
        total_lessons = 0
        for mod in track["modules"]:
            total_lessons += len(mod["lessons"])
            modules_out.append(
                {
                    "module_id": mod["module_id"],
                    "order": mod["order"],
                    "title": mod["title"],
                    "short_title": mod["short_title"],
                    "summary": mod["summary"],
                    "estimated_minutes": mod["estimated_minutes"],
                    "lessons_count": len(mod["lessons"]),
                    "quiz_count": len(mod["quiz"]),
                    "mission": mod["mission"],
                    "lesson_titles": [l["title"] for l in mod["lessons"]],
                }
            )
        tracks_out.append(
            {
                "track_id": track["track_id"],
                "level": track["level"],
                "code": track["code"],
                "required_plan": track.get("required_plan"),
                "title": track["title"],
                "certificate_title": track["certificate_title"],
                "subtitle": track["subtitle"],
                "language": track["language"],
                "estimated_hours": track["estimated_hours"],
                "passing_score_percent": settings["passing_score_percent"],
                "exam_question_count": track["exam_question_count"],
                "exam_duration_minutes": _track_exam_duration(settings, track),
                "signatory": settings["signatory"],
                "competencies": track["competencies"],
                "total_lessons": total_lessons,
                "total_modules": len(track["modules"]),
                "exam_enabled": settings["exam_enabled"],
                "exam_access_mode": settings["exam_access_mode"],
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


def _check_exam_access_policy(settings: Dict[str, Any], user: Any, progress: Dict[str, Any]) -> tuple[bool, Optional[str]]:
    if _is_admin_user(user):
        return True, None
    if not settings.get("exam_enabled", True):
        return False, "Le passage de l'examen final est temporairement en pause."
    mode = settings.get("exam_access_mode", "free")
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
    track = get_track(track_id)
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

    modules_out = []
    total_lessons = 0
    done_lessons = 0
    passed_quizzes = 0
    done_missions = 0

    for mod in track["modules"]:
        mid = mod["module_id"]
        lessons_out = [_sanitize_lesson(lesson, completed_lessons) for lesson in mod["lessons"]]
        mod_done_lessons = sum(1 for l in lessons_out if l["completed"])
        total_lessons += len(lessons_out)
        done_lessons += mod_done_lessons

        quiz_record = module_quizzes.get(mid) or {}
        quiz_passed = bool(quiz_record.get("passed"))
        if quiz_passed:
            passed_quizzes += 1

        mission_def = mod["mission"]
        m_eval = missions_state.get(mission_def["mission_id"], {"current": 0, "target": mission_def["target"], "completed": False})
        if m_eval["completed"]:
            done_missions += 1

        modules_out.append(
            {
                "module_id": mid,
                "order": mod["order"],
                "title": mod["title"],
                "short_title": mod["short_title"],
                "summary": mod["summary"],
                "estimated_minutes": mod["estimated_minutes"],
                "lessons": lessons_out,
                "lessons_completed": mod_done_lessons,
                "lessons_total": len(lessons_out),
                "quiz": {
                    "questions": _sanitize_quiz_questions(mod["quiz"]),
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

    total_modules = len(track["modules"])
    total_steps = total_lessons + total_modules * 2
    done_steps = done_lessons + passed_quizzes + done_missions
    overall_percent = int(round((done_steps / total_steps) * 100)) if total_steps else 0

    all_lessons_done = done_lessons == total_lessons
    all_quizzes_passed = passed_quizzes == total_modules
    all_missions_done = done_missions == total_modules
    pedagogical_eligible = all_lessons_done and all_quizzes_passed and all_missions_done
    track_unlocked, track_lock_reason = _track_plan_unlocked(track, user, progress)
    exam_policy_ok, exam_policy_reason = _check_exam_access_policy(settings, user, progress)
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
    for t in ACADEMY_TRACKS:
        t_prog = progress if t["track_id"] == track_id else await _get_or_init_progress(db, user_id, t["track_id"])
        t_unlocked, t_lock_reason = _track_plan_unlocked(t, user, t_prog)
        t_total_lessons = sum(len(m["lessons"]) for m in t["modules"])
        t_done_lessons = len(set(t_prog.get("completed_lessons") or []))
        available_tracks.append(
            {
                "track_id": t["track_id"],
                "level": t["level"],
                "code": t["code"],
                "title": t["title"],
                "required_plan": t.get("required_plan"),
                "unlocked": t_unlocked,
                "lock_reason": t_lock_reason,
                "total_modules": len(t["modules"]),
                "total_lessons": t_total_lessons,
                "lessons_completed": t_done_lessons,
                "estimated_hours": t["estimated_hours"],
                "certified": t["track_id"] in valid_cert_tracks,
            }
        )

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
            "title": track["title"],
            "certificate_title": track["certificate_title"],
            "subtitle": track["subtitle"],
            "estimated_hours": track["estimated_hours"],
            "passing_score_percent": settings["passing_score_percent"],
            "exam_question_count": track["exam_question_count"],
            "exam_duration_minutes": _track_exam_duration(settings, track),
            "signatory": settings["signatory"],
            "competencies": track["competencies"],
            "exam_enabled": settings["exam_enabled"],
            "exam_access_mode": settings["exam_access_mode"],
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
    await _assert_academy_access(db, user)
    track, mod, lesson = find_lesson(lesson_id)
    if not track or not mod or not lesson:
        raise ValueError("Leçon introuvable.")

    user_id = getattr(user, "user_id", "")
    track_id = track["track_id"]
    now = _utc_now()
    existing = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id})
    unlocked, lock_reason = _track_plan_unlocked(track, user, existing)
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
    await _assert_academy_access(db, user)
    track, mod = find_module(module_id)
    if not track or not mod:
        raise ValueError("Module introuvable.")

    user_id = getattr(user, "user_id", "")
    track_id = track["track_id"]
    existing = await db.academy_progress.find_one({"user_id": user_id, "track_id": track_id})
    unlocked, lock_reason = _track_plan_unlocked(track, user, existing)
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
    for mod in track["modules"]:
        pool = list(by_mod.get(mod["module_id"], []))
        random.shuffle(pool)
        selected.extend(pool[:per_mod])
    random.shuffle(selected)
    return selected


async def start_exam(db: Any, user: Any, track_id: str = DEFAULT_TRACK_ID) -> Dict[str, Any]:
    track = get_track(track_id)
    if not track:
        raise ValueError("Parcours introuvable.")

    settings = await _assert_academy_access(db, user)
    dashboard = await get_user_dashboard(db, user, track_id=track_id)
    if dashboard.get("track_locked"):
        raise PermissionError(dashboard.get("track_lock_reason") or "Ce parcours est réservé au plan Enterprise.")
    if not dashboard["progress"]["pedagogical_eligible"]:
        mod_count = len(track["modules"])
        raise PermissionError(
            f"Terminez toutes les leçons, validez les {mod_count} quiz de module et accomplissez les {mod_count} missions pratiques avant de lancer l'examen."
        )
    if not dashboard["progress"]["exam_policy_ok"]:
        raise PermissionError(dashboard["progress"]["exam_policy_reason"] or "Accès à l'examen non autorisé.")

    user_id = getattr(user, "user_id", "")
    now = _utc_now()
    duration_min = _track_exam_duration(settings, track)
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
        "passing_score_percent": settings["passing_score_percent"],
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
        "passing_score_percent": settings["passing_score_percent"],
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

    track = get_track(attempt["track_id"])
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

    passing_score = int(attempt.get("passing_score_percent") or settings["passing_score_percent"])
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

    now = _utc_now()
    doc = {
        "code": cleaned,
        "label": (label or cleaned).strip(),
        "max_uses": max(0, int(max_uses or 0)),
        "used_count": 0,
        "partner_name": (partner_name or "").strip() or None,
        "partner_signatory": (partner_signatory or "").strip() or None,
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
    track = get_track(selected_track_id) or get_track(DEFAULT_TRACK_ID)
    tracks_by_id = {t["track_id"]: t for t in ACADEMY_TRACKS}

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
        for mod in track["modules"]:
            mid = mod["module_id"]
            mod_lesson_ids = {l["lesson_id"] for l in mod["lessons"]}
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
        p_total_lessons = sum(len(m["lessons"]) for m in p_track["modules"]) if p_track else 15
        p_total_modules = len(p_track["modules"]) if p_track else 5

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
                "modules_count": len(t["modules"]),
                "lessons_count": sum(len(m["lessons"]) for m in t["modules"]),
            }
            for t in ACADEMY_TRACKS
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
