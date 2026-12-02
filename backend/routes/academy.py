# -*- coding: utf-8 -*-
"""
Routes FastAPI de Stockman Academy :
- Statut & accès public : /api/academy/status, /api/academy/public/overview, vérification QR & PDF
- Apprenants (Starter, Pro, Enterprise — soumis à l'activation admin, aperçu toujours ouvert aux admins)
- Administration : activer/désactiver globalement ou par plan, réglages, codes d'accès/cohortes, suivi apprenants et certificats
"""

from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from services import academy_service


class QuizSubmission(BaseModel):
    answers: Dict[str, int] = Field(default_factory=dict)


class ExamStartRequest(BaseModel):
    track_id: str = academy_service.DEFAULT_TRACK_ID


class ExamSubmission(BaseModel):
    answers: Dict[str, int] = Field(default_factory=dict)
    recipient_name: Optional[str] = None
    store_name: Optional[str] = None
    show_store_name: bool = True


class AccessCodeRedeemRequest(BaseModel):
    code: str
    track_id: str = academy_service.DEFAULT_TRACK_ID


class AdminAcademySettingsUpdate(BaseModel):
    enabled: Optional[bool] = None
    enabled_plans: Optional[List[str]] = None
    exam_enabled: Optional[bool] = None
    exam_access_mode: Optional[str] = None
    signatory: Optional[str] = None
    passing_score_percent: Optional[int] = None
    exam_duration_minutes: Optional[int] = None
    partner_name: Optional[str] = None
    partner_signatory: Optional[str] = None
    track_settings: Optional[Dict[str, Dict[str, Any]]] = None


class AdminAccessCodeCreate(BaseModel):
    code: Optional[str] = None
    label: str = "Cohorte Stockman Academy"
    max_uses: int = 50
    partner_name: Optional[str] = None
    partner_signatory: Optional[str] = None
    allowed_tracks: Optional[List[str]] = None


class AdminAccessCodeToggle(BaseModel):
    active: bool


class AdminCertificateStatusUpdate(BaseModel):
    status: str
    reason: Optional[str] = None


def create_academy_routers(
    db: Any,
    require_auth: Callable[..., Any],
    require_admin_or_superadmin: Callable[..., Any],
    get_current_user: Optional[Callable[..., Any]] = None,
) -> tuple[APIRouter, APIRouter]:
    """Construit (academy_router, admin_academy_router) prêts à être montés sur FastAPI."""

    router = APIRouter(prefix="/api/academy", tags=["academy"])

    @router.get("/status")
    async def academy_status(request: Request):
        user = None
        if get_current_user is not None:
            try:
                user = await get_current_user(request)
            except Exception:
                user = None
        settings = await academy_service.get_academy_settings(db)
        return academy_service.evaluate_user_access(settings, user)

    @router.get("/public/overview")
    async def academy_public_overview():
        return await academy_service.get_public_overview(db)

    @router.get("/certificates/verify/{certificate_code}")
    async def academy_verify_certificate(certificate_code: str):
        cert = await academy_service.verify_certificate(db, certificate_code)
        if not cert:
            raise HTTPException(status_code=404, detail="Certificat introuvable.")
        return cert

    @router.get("/certificates/{certificate_code}/pdf")
    async def academy_download_certificate_pdf(certificate_code: str):
        try:
            built = await academy_service.build_certificate_pdf(db, certificate_code)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        if not built:
            raise HTTPException(status_code=404, detail="Certificat introuvable.")
        pdf_bytes, filename = built
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    @router.get("/dashboard")
    async def academy_dashboard(
        track_id: str = academy_service.DEFAULT_TRACK_ID,
        user: Any = Depends(require_auth),
    ):
        try:
            return await academy_service.get_user_dashboard(db, user, track_id=track_id)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))

    @router.post("/lessons/{lesson_id}/complete")
    async def academy_complete_lesson(lesson_id: str, user: Any = Depends(require_auth)):
        try:
            return await academy_service.complete_lesson(db, user, lesson_id)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))

    @router.post("/modules/{module_id}/quiz")
    async def academy_submit_module_quiz(
        module_id: str,
        payload: QuizSubmission,
        user: Any = Depends(require_auth),
    ):
        try:
            return await academy_service.submit_module_quiz(db, user, module_id, payload.answers)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))

    @router.post("/access-codes/redeem")
    async def academy_redeem_access_code(
        payload: AccessCodeRedeemRequest,
        user: Any = Depends(require_auth),
    ):
        try:
            return await academy_service.redeem_access_code(db, user, payload.code, track_id=payload.track_id)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @router.post("/exams/start")
    async def academy_start_exam(
        payload: ExamStartRequest,
        user: Any = Depends(require_auth),
    ):
        try:
            return await academy_service.start_exam(db, user, track_id=payload.track_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        except PermissionError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @router.post("/exams/{attempt_id}/submit")
    async def academy_submit_exam(
        attempt_id: str,
        payload: ExamSubmission,
        user: Any = Depends(require_auth),
    ):
        try:
            return await academy_service.submit_exam(
                db,
                user,
                attempt_id=attempt_id,
                answers=payload.answers,
                recipient_name=payload.recipient_name,
                store_name=payload.store_name,
                show_store_name=payload.show_store_name,
            )
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    # --- Routes d'administration (activer, gérer, suivre) ---
    admin_router = APIRouter(prefix="/api/admin/academy", tags=["admin-academy"])

    @admin_router.get("/summary")
    async def admin_academy_summary(
        limit: int = 100,
        track_id: Optional[str] = None,
        _admin: Any = Depends(require_admin_or_superadmin),
    ):
        return await academy_service.get_admin_summary(
            db,
            limit=max(1, min(limit, 500)),
            track_id=track_id or None,
        )

    @admin_router.put("/settings")
    async def admin_academy_update_settings(
        payload: AdminAcademySettingsUpdate,
        admin_user: Any = Depends(require_admin_or_superadmin),
    ):
        try:
            updates = payload.model_dump(exclude_unset=True)
            return await academy_service.update_academy_settings(db, updates, admin_user=admin_user)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @admin_router.post("/access-codes")
    async def admin_academy_create_code(
        payload: AdminAccessCodeCreate,
        admin_user: Any = Depends(require_admin_or_superadmin),
    ):
        try:
            return await academy_service.create_access_code(
                db,
                code=payload.code,
                label=payload.label,
                max_uses=payload.max_uses,
                partner_name=payload.partner_name,
                partner_signatory=payload.partner_signatory,
                allowed_tracks=payload.allowed_tracks,
                admin_user=admin_user,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @admin_router.patch("/access-codes/{code}")
    async def admin_academy_toggle_code(
        code: str,
        payload: AdminAccessCodeToggle,
        _admin: Any = Depends(require_admin_or_superadmin),
    ):
        updated = await academy_service.set_access_code_active(db, code, payload.active)
        if not updated:
            raise HTTPException(status_code=404, detail="Code d'accès introuvable.")
        return updated

    @admin_router.patch("/certificates/{certificate_code}")
    async def admin_academy_update_certificate(
        certificate_code: str,
        payload: AdminCertificateStatusUpdate,
        _admin: Any = Depends(require_admin_or_superadmin),
    ):
        try:
            updated = await academy_service.set_certificate_status(
                db,
                certificate_code=certificate_code,
                status=payload.status,
                reason=payload.reason,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if not updated:
            raise HTTPException(status_code=404, detail="Certificat introuvable.")
        return updated

    @admin_router.get("/curriculum")
    async def admin_academy_get_curriculum(_admin: Any = Depends(require_admin_or_superadmin)):
        return await academy_service.get_admin_curriculum(db)

    @admin_router.put("/curriculum/{track_id}")
    async def admin_academy_save_curriculum(
        track_id: str,
        payload: Dict[str, Any],
        admin_user: Any = Depends(require_admin_or_superadmin),
    ):
        try:
            return await academy_service.save_track_curriculum(db, track_id, payload, admin_user=admin_user)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @admin_router.delete("/curriculum/{track_id}")
    async def admin_academy_reset_curriculum(
        track_id: str,
        _admin: Any = Depends(require_admin_or_superadmin),
    ):
        try:
            return await academy_service.reset_track_curriculum(db, track_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))

    return router, admin_router
