# -*- coding: utf-8 -*-
"""Tests unitaires et d'intégration de Stockman Academy (activation admin, plans, missions, examen, certificat PDF/QR, cohortes, suivi)."""

import asyncio
from pathlib import Path
import sys
from types import SimpleNamespace

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from constants.academy_curriculum import get_track
from services import academy_service
from tests.fake_mongo import FakeDatabase


def _make_user(user_id="user_starter_1", plan="starter", name="Fatou Sall", store_id="store_1", role="shopkeeper"):
    return SimpleNamespace(
        user_id=user_id,
        parent_user_id=None,
        name=name,
        email=f"{user_id}@boutique.sn",
        role=role,
        plan=plan,
        effective_plan=plan,
        active_store_id=store_id,
    )


def test_curriculum_integrity():
    track = get_track("fondamentaux_commerce")
    assert track is not None
    assert track["level"] == 1
    assert len(track["modules"]) == 5

    lesson_ids = []
    quiz_ids = []
    module_ids = set()
    for mod in track["modules"]:
        module_ids.add(mod["module_id"])
        assert len(mod["lessons"]) == 3
        for lesson in mod["lessons"]:
            lesson_ids.append(lesson["lesson_id"])
        assert len(mod["quiz"]) == 4
        for q in mod["quiz"]:
            quiz_ids.append(q["question_id"])
            assert 0 <= q["correct_index"] < len(q["options"])
            assert q["explanation"].strip()

    assert len(lesson_ids) == len(set(lesson_ids)) == 15
    assert len(quiz_ids) == len(set(quiz_ids)) == 20

    exam_bank = track["exam_bank"]
    assert len(exam_bank) == 60
    per_mod = {}
    exam_ids = set()
    for q in exam_bank:
        assert q["question_id"] not in exam_ids
        exam_ids.add(q["question_id"])
        assert q["module_id"] in module_ids
        assert 0 <= q["correct_index"] < len(q["options"])
        per_mod[q["module_id"]] = per_mod.get(q["module_id"], 0) + 1
    assert all(count == 12 for count in per_mod.values())


def test_gateway_is_direct_to_enterprise_only():
    starter_gw = academy_service._enterprise_gateway_info("starter")
    pro_gw = academy_service._enterprise_gateway_info("pro")
    ent_gw = academy_service._enterprise_gateway_info("enterprise")

    assert starter_gw["next_track"]["required_plan"] == "enterprise"
    assert "Starter" in starter_gw["next_track"]["upgrade_cta"]
    assert "Enterprise" in starter_gw["next_track"]["upgrade_cta"]
    assert "Pro" not in starter_gw["next_track"]["upgrade_cta"]

    assert "Pro" in pro_gw["next_track"]["upgrade_cta"]
    assert "Enterprise" in pro_gw["next_track"]["upgrade_cta"]
    assert ent_gw["next_track"]["upgrade_cta"] is None


def test_admin_activation_per_plan_and_preview():
    async def _run():
        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        starter = _make_user(user_id="u_starter", plan="starter")
        enterprise = _make_user(user_id="u_ent", plan="enterprise")
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")

        # Désactivée par défaut pour les commerçants, mais aperçu ouvert pour l'admin
        settings = await academy_service.get_academy_settings(db)
        assert settings["enabled"] is False
        assert academy_service.evaluate_user_access(settings, starter)["available"] is False
        assert academy_service.evaluate_user_access(settings, enterprise)["available"] is False
        admin_access = academy_service.evaluate_user_access(settings, admin)
        assert admin_access["available"] is True
        assert admin_access["admin_preview"] is True

        with pytest.raises(PermissionError):
            await academy_service.get_user_dashboard(db, starter)

        # L'admin peut prévisualiser même quand c'est désactivé
        admin_dash = await academy_service.get_user_dashboard(db, admin)
        assert admin_dash["admin_preview"] is True

        # Activation uniquement pour Enterprise d'abord
        updated = await academy_service.update_academy_settings(
            db,
            {"enabled": True, "enabled_plans": ["enterprise"], "signatory": "Fondateur de Stockman"},
            admin_user=admin,
        )
        assert updated["enabled"] is True
        assert academy_service.evaluate_user_access(updated, starter)["available"] is False
        assert academy_service.evaluate_user_access(updated, enterprise)["available"] is True

        # Puis ouverture à tous les plans
        updated_all = await academy_service.update_academy_settings(
            db,
            {"enabled_plans": ["starter", "pro", "enterprise"]},
            admin_user=admin,
        )
        assert academy_service.evaluate_user_access(updated_all, starter)["available"] is True

    asyncio.run(_run())


def test_full_academy_flow_with_invite_code_and_admin_tracking():
    async def _run():
        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")
        user = _make_user(plan="starter")
        await db.stores.insert_one({"store_id": "store_1", "user_id": user.user_id, "name": "Boutique Teranga"})
        await db.users.insert_one({"user_id": user.user_id, "name": user.name, "email": user.email, "plan": "starter"})

        # L'admin active l'académie en mode code d'accès pour l'examen et crée un code cohorte
        await academy_service.update_academy_settings(
            db,
            {"enabled": True, "enabled_plans": ["starter", "pro", "enterprise"], "exam_access_mode": "invite_code"},
            admin_user=admin,
        )
        code_doc = await academy_service.create_access_code(
            db,
            code="PILOTE2026",
            label="Cohorte Pilote Dakar",
            max_uses=10,
            partner_name="Chambre de Commerce",
            admin_user=admin,
        )
        assert code_doc["code"] == "PILOTE2026"

        # 1. Données de démonstration ignorées par les missions réelles
        for idx in range(3):
            await db.products.insert_one(
                {"user_id": user.user_id, "is_demo": True, "purchase_price": 500, "selling_price": 800, "name": f"Demo {idx}"}
            )

        dash0 = await academy_service.get_user_dashboard(db, user)
        assert dash0["progress"]["missions_completed"] == 0
        assert dash0["progress"]["exam_eligible"] is False

        with pytest.raises(PermissionError):
            await academy_service.start_exam(db, user)

        # 2. Valider toutes les leçons et les 5 quiz de module
        track = get_track("fondamentaux_commerce")
        for mod in track["modules"]:
            for lesson in mod["lessons"]:
                res = await academy_service.complete_lesson(db, user, lesson["lesson_id"])
                assert res["completed"] is True

            if mod["module_id"] == "m1_catalogue_marges":
                wrong_answers = {q["question_id"]: (q["correct_index"] + 1) % len(q["options"]) for q in mod["quiz"]}
                fail_res = await academy_service.submit_module_quiz(db, user, mod["module_id"], wrong_answers)
                assert fail_res["passed"] is False

            good_answers = {q["question_id"]: q["correct_index"] for q in mod["quiz"]}
            pass_res = await academy_service.submit_module_quiz(db, user, mod["module_id"], good_answers)
            assert pass_res["passed"] is True

        # 3. Accomplir les 5 missions réelles sur la boutique
        for idx in range(3):
            await db.products.insert_one(
                {"user_id": user.user_id, "purchase_price": 1000, "selling_price": 1500, "name": f"Article {idx}"}
            )
        await db.sales.insert_one({"user_id": user.user_id, "status": "completed", "total": 1500})
        await db.stock_movements.insert_one({"user_id": user.user_id, "type": "in", "quantity": 10})
        await db.customers.insert_one({"user_id": user.user_id, "name": "Moussa Diop"})
        await db.opening_cash.insert_one({"user_id": user.user_id, "store_id": "store_1", "amount": 150000})

        # En mode invite_code, bloqué tant que le code n'est pas saisi
        dash_before_code = await academy_service.get_user_dashboard(db, user)
        assert dash_before_code["progress"]["pedagogical_eligible"] is True
        assert dash_before_code["progress"]["exam_policy_ok"] is False
        assert dash_before_code["progress"]["exam_eligible"] is False

        # Saisie du code cohorte -> débloque l'examen et attache le partenaire
        redeemed = await academy_service.redeem_access_code(db, user, "PILOTE2026")
        assert redeemed["redeemed"] is True
        dash_ready = await academy_service.get_user_dashboard(db, user)
        assert dash_ready["progress"]["exam_eligible"] is True

        # 4. Lancer l'examen (25 questions : 5 par module)
        session = await academy_service.start_exam(db, user)
        assert len(session["questions"]) == 25

        # 5. Soumettre avec 24/25 bonnes réponses (96 % -> Mention Très bien)
        bank_map = {q["question_id"]: q for q in track["exam_bank"]}
        answers = {}
        for i, q in enumerate(session["questions"]):
            correct = bank_map[q["question_id"]]["correct_index"]
            answers[q["question_id"]] = correct if i < 24 else (correct + 1) % 4

        result = await academy_service.submit_exam(
            db,
            user,
            attempt_id=session["attempt_id"],
            answers=answers,
            recipient_name="Fatou Sall",
            store_name="Boutique Teranga",
            show_store_name=True,
        )
        assert result["passed"] is True
        assert result["score_percent"] == 96.0
        assert result["mention"] == "Très bien"
        cert = result["certificate"]
        assert cert["certificate_code"].startswith("STK-ACAD-")
        assert cert["signatory"] == "Fondateur de Stockman"
        assert cert["partner_name"] == "Chambre de Commerce"

        # 6. Vérification publique + génération PDF/QR (reste vérifiable même si l'académie est désactivée ensuite)
        await academy_service.update_academy_settings(db, {"enabled": False}, admin_user=admin)
        verified = await academy_service.verify_certificate(db, cert["certificate_code"])
        assert verified is not None and verified["status"] == "valid"

        built = await academy_service.build_certificate_pdf(db, cert["certificate_code"])
        assert built is not None
        pdf_bytes, filename = built
        assert pdf_bytes.startswith(b"%PDF-") and len(pdf_bytes) > 2000

        # 7. Admin : suivi complet (apprenants, entonnoir, codes, certificats)
        summary = await academy_service.get_admin_summary(db)
        assert summary["stats"]["active_learners"] == 1
        assert summary["stats"]["plan_breakdown"]["starter"] == 1
        assert summary["stats"]["certificates_valid"] == 1
        assert len(summary["module_funnel"]) == 5
        assert summary["module_funnel"][0]["quiz_passed_learners"] == 1
        assert len(summary["learners"]) == 1
        assert summary["learners"][0]["certified"] is True
        assert summary["learners"][0]["redeemed_access_code"] == "PILOTE2026"
        assert summary["access_codes"][0]["used_count"] == 1

        # Révocation et réactivation
        revoked = await academy_service.set_certificate_status(db, cert["certificate_code"], "revoked", "Test révocation")
        assert revoked["status"] == "revoked"
        with pytest.raises(PermissionError):
            await academy_service.build_certificate_pdf(db, cert["certificate_code"])
        restored = await academy_service.set_certificate_status(db, cert["certificate_code"], "valid")
        assert restored["status"] == "valid"

    asyncio.run(_run())


def test_level2_curriculum_integrity():
    track = get_track("pilotage_enterprise")
    assert track is not None
    assert track["level"] == 2
    assert track["code"] == "N2"
    assert track["required_plan"] == "enterprise"
    assert len(track["modules"]) == 6

    lesson_ids = []
    quiz_ids = []
    calculators = set()
    module_ids = set()
    for mod in track["modules"]:
        module_ids.add(mod["module_id"])
        assert len(mod["lessons"]) == 3
        for lesson in mod["lessons"]:
            lesson_ids.append(lesson["lesson_id"])
            assert len(lesson.get("steps") or []) >= 4
            for step in lesson.get("steps") or []:
                if step.get("kind") == "calculator":
                    calculators.add(step.get("calculator_type"))
        assert len(mod["quiz"]) == 4
        for q in mod["quiz"]:
            quiz_ids.append(q["question_id"])
            assert 0 <= q["correct_index"] < len(q["options"])
            assert q["explanation"].strip()

    assert len(lesson_ids) == len(set(lesson_ids)) == 18
    assert len(quiz_ids) == len(set(quiz_ids)) == 24
    assert "n2_m2_ca_marges_pertes" in module_ids
    assert "n2_m6_multi_boutiques" not in module_ids
    assert {"stock_rotation", "margin_leaks", "full_pnl", "reorder_qty", "expiry_promo"}.issubset(calculators)

    exam_bank = track["exam_bank"]
    assert len(exam_bank) == 60
    per_mod = {}
    exam_ids = set()
    for q in exam_bank:
        assert q["question_id"] not in exam_ids
        exam_ids.add(q["question_id"])
        assert q["module_id"] in module_ids
        assert 0 <= q["correct_index"] < len(q["options"])
        per_mod[q["module_id"]] = per_mod.get(q["module_id"], 0) + 1
    assert all(count == 10 for count in per_mod.values())


def test_level2_enterprise_gating_and_full_certification():
    async def _run():
        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")
        starter = _make_user(user_id="u_starter", plan="starter", name="Awa Ndiaye")
        ent = _make_user(user_id="u_ent", plan="enterprise", name="Ousmane Ba")

        await academy_service.update_academy_settings(
            db,
            {"enabled": True, "enabled_plans": ["starter", "pro", "enterprise"], "exam_access_mode": "free"},
            admin_user=admin,
        )

        # Starter voit le programme Niveau 2 verrouillé (passerelle directe vers Enterprise)
        starter_dash = await academy_service.get_user_dashboard(db, starter, track_id="pilotage_enterprise")
        assert starter_dash["track_locked"] is True
        assert "Enterprise" in (starter_dash["track_lock_reason"] or "")
        assert len(starter_dash["available_tracks"]) == 3

        with pytest.raises(PermissionError):
            await academy_service.complete_lesson(db, starter, "n2_m1_l1")

        # Enterprise a accès complet au Niveau 2
        await db.stores.insert_one({"store_id": "store_1", "user_id": ent.user_id, "name": "Boutique Plateau"})
        await db.stores.insert_one({"store_id": "store_2", "user_id": ent.user_id, "name": "Boutique Almadies"})
        await db.users.insert_one({"user_id": ent.user_id, "name": ent.name, "email": ent.email, "plan": "enterprise"})
        await db.users.insert_one({"user_id": "staff_1", "parent_user_id": ent.user_id, "name": "Caissier 1"})

        for idx in range(5):
            await db.products.insert_one(
                {
                    "user_id": ent.user_id,
                    "purchase_price": 1000,
                    "selling_price": 1500,
                    "min_stock": 5,
                    "name": f"Produit N2 {idx}",
                }
            )
        for idx in range(3):
            await db.sales.insert_one({"user_id": ent.user_id, "status": "completed", "total": 3000})
        await db.opening_cash.insert_one({"user_id": ent.user_id, "store_id": "store_1", "amount": 500000})
        await db.expenses.insert_one({"user_id": ent.user_id, "amount": 150000, "category": "loyer"})

        track = get_track("pilotage_enterprise")
        for mod in track["modules"]:
            for lesson in mod["lessons"]:
                res = await academy_service.complete_lesson(db, ent, lesson["lesson_id"])
                assert res["completed"] is True
            good_answers = {q["question_id"]: q["correct_index"] for q in mod["quiz"]}
            pass_res = await academy_service.submit_module_quiz(db, ent, mod["module_id"], good_answers)
            assert pass_res["passed"] is True

        ent_dash = await academy_service.get_user_dashboard(db, ent, track_id="pilotage_enterprise")
        assert ent_dash["track_locked"] is False
        assert ent_dash["progress"]["missions_completed"] == 6
        assert ent_dash["progress"]["exam_eligible"] is True

        # Examen Niveau 2 : 30 questions (5 par module) en 35 minutes
        session = await academy_service.start_exam(db, ent, track_id="pilotage_enterprise")
        assert len(session["questions"]) == 30
        assert session["duration_minutes"] == 35

        bank_map = {q["question_id"]: q for q in track["exam_bank"]}
        answers = {q["question_id"]: bank_map[q["question_id"]]["correct_index"] for q in session["questions"]}
        result = await academy_service.submit_exam(
            db,
            ent,
            attempt_id=session["attempt_id"],
            answers=answers,
            recipient_name="Ousmane Ba",
            store_name="Boutique Plateau",
        )
        assert result["passed"] is True
        assert result["score_percent"] == 100.0
        assert result["certificate"]["level"] == 2
        assert result["certificate"]["track_id"] == "pilotage_enterprise"

        built = await academy_service.build_certificate_pdf(db, result["certificate"]["certificate_code"])
        assert built is not None and built[0].startswith(b"%PDF-")

        summary_n2 = await academy_service.get_admin_summary(db, track_id="pilotage_enterprise")
        assert len(summary_n2["module_funnel"]) == 6
        assert summary_n2["learners"][0]["track_code"] == "N2"
        assert summary_n2["learners"][0]["certified"] is True

    asyncio.run(_run())


def test_level3_curriculum_integrity():
    track = get_track("expansion_enterprise")
    assert track is not None
    assert track["level"] == 3
    assert track["code"] == "N3"
    assert track["required_plan"] == "enterprise"
    assert len(track["modules"]) == 6

    lesson_ids = []
    quiz_ids = []
    calculators = set()
    module_ids = set()
    for mod in track["modules"]:
        module_ids.add(mod["module_id"])
        assert len(mod["lessons"]) == 3
        for lesson in mod["lessons"]:
            lesson_ids.append(lesson["lesson_id"])
            assert len(lesson.get("steps") or []) >= 4
            for step in lesson.get("steps") or []:
                if step.get("kind") == "calculator":
                    calculators.add(step.get("calculator_type"))
        assert len(mod["quiz"]) == 4
        for q in mod["quiz"]:
            quiz_ids.append(q["question_id"])
            assert 0 <= q["correct_index"] < len(q["options"])
            assert q["explanation"].strip()

    assert len(lesson_ids) == len(set(lesson_ids)) == 18
    assert len(quiz_ids) == len(set(quiz_ids)) == 24
    assert {"n3_m1_multi_boutiques", "n3_m2_ecommerce", "n3_m3_fidelisation_crm", "n3_m4_fiscalite_b2b", "n3_m5_bancabilite", "n3_m6_ia_strategie"} == module_ids
    assert {"store_compare", "ecom_funnel", "loyalty_roi", "vat_b2b", "loan_capacity"}.issubset(calculators)

    exam_bank = track["exam_bank"]
    assert len(exam_bank) == 60
    per_mod = {}
    exam_ids = set()
    for q in exam_bank:
        assert q["question_id"] not in exam_ids
        exam_ids.add(q["question_id"])
        assert q["module_id"] in module_ids
        assert 0 <= q["correct_index"] < len(q["options"])
        per_mod[q["module_id"]] = per_mod.get(q["module_id"], 0) + 1
    assert all(count == 10 for count in per_mod.values())


def test_level3_certification_flow():
    async def _run():
        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")
        starter = _make_user(user_id="u_starter", plan="starter", name="Awa Ndiaye")
        ent = _make_user(user_id="u_ent", plan="enterprise", name="Mariama Diallo")

        await academy_service.update_academy_settings(
            db,
            {"enabled": True, "enabled_plans": ["starter", "pro", "enterprise"], "exam_access_mode": "free"},
            admin_user=admin,
        )

        # Starter voit le Niveau 3 verrouillé
        starter_dash = await academy_service.get_user_dashboard(db, starter, track_id="expansion_enterprise")
        assert starter_dash["track_locked"] is True
        assert "Niveau 3" in (starter_dash["track_lock_reason"] or "")

        # Enterprise : données réelles pour les 6 missions N3
        await db.stores.insert_one({"store_id": "store_1", "user_id": ent.user_id, "name": "Boutique Dakar"})
        await db.stores.insert_one({"store_id": "store_2", "user_id": ent.user_id, "name": "Boutique Thiès"})
        await db.ecommerce_sites.insert_one({"user_id": ent.user_id, "enabled": True, "slug": "dakar-shop"})
        await db.users.insert_one({"user_id": ent.user_id, "name": ent.name, "email": ent.email, "plan": "enterprise"})
        await db.customers.insert_one({"user_id": ent.user_id, "name": "Client Pro B2B"})
        await db.opening_cash.insert_one({"user_id": ent.user_id, "store_id": "store_1", "amount": 500000})
        await db.expenses.insert_one({"user_id": ent.user_id, "amount": 100000, "category": "loyer"})
        for idx in range(5):
            await db.products.insert_one(
                {"user_id": ent.user_id, "purchase_price": 1000, "selling_price": 1500, "name": f"Produit N3 {idx}"}
            )
            await db.sales.insert_one({"user_id": ent.user_id, "status": "completed", "total": 4500})

        track = get_track("expansion_enterprise")
        for mod in track["modules"]:
            for lesson in mod["lessons"]:
                res = await academy_service.complete_lesson(db, ent, lesson["lesson_id"])
                assert res["completed"] is True
            good_answers = {q["question_id"]: q["correct_index"] for q in mod["quiz"]}
            pass_res = await academy_service.submit_module_quiz(db, ent, mod["module_id"], good_answers)
            assert pass_res["passed"] is True

        ent_dash = await academy_service.get_user_dashboard(db, ent, track_id="expansion_enterprise")
        assert ent_dash["track_locked"] is False
        assert ent_dash["progress"]["missions_completed"] == 6
        assert ent_dash["progress"]["exam_eligible"] is True

        # Examen Niveau 3 : 30 questions (5 par module) en 35 minutes
        session = await academy_service.start_exam(db, ent, track_id="expansion_enterprise")
        assert len(session["questions"]) == 30
        assert session["duration_minutes"] == 35

        bank_map = {q["question_id"]: q for q in track["exam_bank"]}
        answers = {q["question_id"]: bank_map[q["question_id"]]["correct_index"] for q in session["questions"]}
        result = await academy_service.submit_exam(
            db,
            ent,
            attempt_id=session["attempt_id"],
            answers=answers,
            recipient_name="Mariama Diallo",
            store_name="Boutique Dakar",
        )
        assert result["passed"] is True
        assert result["score_percent"] == 100.0
        assert result["certificate"]["level"] == 3
        assert result["certificate"]["track_id"] == "expansion_enterprise"

        built = await academy_service.build_certificate_pdf(db, result["certificate"]["certificate_code"])
        assert built is not None and built[0].startswith(b"%PDF-")

        summary_n3 = await academy_service.get_admin_summary(db, track_id="expansion_enterprise")
        assert len(summary_n3["module_funnel"]) == 6
        assert summary_n3["learners"][0]["track_code"] == "N3"
        assert summary_n3["learners"][0]["certified"] is True

    asyncio.run(_run())


def test_admin_curriculum_editor_save_and_reset():
    async def _run():
        import copy

        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")
        learner = _make_user(user_id="u_learner", plan="starter", name="Oumar Ba")

        await academy_service.update_academy_settings(
            db,
            {"enabled": True, "enabled_plans": ["starter", "pro", "enterprise"]},
            admin_user=admin,
        )

        cms = await academy_service.get_admin_curriculum(db)
        assert len(cms["tracks"]) == 3
        assert len(cms["calculators"]) == 16
        assert len(cms["missions"]) == 18
        assert cms["tracks"][0]["customized"] is False

        edited = copy.deepcopy(cms["tracks"][0])
        # Modifier le titre du premier module, masquer le dernier module, et ajouter un module custom
        edited["modules"][0]["title"] = "Module 1 personnalisé sur mesure"
        edited["modules"][4]["hidden"] = True
        edited["modules"].append(
            {
                "module_id": "m_custom_bonus",
                "title": "Module Bonus Terrain",
                "short_title": "Bonus terrain",
                "summary": "Module ajouté en direct depuis Admin > Academy.",
                "estimated_minutes": 20,
                "hidden": False,
                "mission": {
                    "mission_id": "none",
                    "title": "Aucune mission requise",
                    "description": "Validation automatique.",
                    "target": 1,
                    "unit_label": "étape",
                    "app_hint": "",
                },
                "lessons": [
                    {
                        "lesson_id": "l_custom_1",
                        "title": "Ma leçon personnalisée",
                        "duration_minutes": 5,
                        "summary": "Résumé personnalisé.",
                        "objectives": ["Appliquer la méthode"],
                        "steps": [
                            {
                                "step_id": "l_custom_1_s1",
                                "kind": "calculator",
                                "badge": "Simulateur",
                                "title": "Calculer sa marge",
                                "calculator_type": "margin_discount",
                                "intro": "Test rapide",
                            },
                            {
                                "step_id": "l_custom_1_s2",
                                "kind": "check",
                                "badge": "Test",
                                "title": "Vérification",
                                "prompt": "Une remise diminue-t-elle votre marge ?",
                                "options": ["Oui", "Non"],
                                "correct_index": 0,
                                "feedback_correct": "Exact.",
                                "feedback_wrong": "Si, elle réduit votre marge.",
                            },
                        ],
                    }
                ],
                "quiz": [
                    {
                        "question_id": "qz_custom_1",
                        "module_id": "m_custom_bonus",
                        "prompt": "Question quiz personnalisée ?",
                        "options": ["Vrai", "Faux"],
                        "correct_index": 0,
                        "explanation": "C'est exact.",
                    }
                ],
            }
        )
        edited["exam_bank"].append(
            {
                "question_id": "ex_custom_1",
                "module_id": "m_custom_bonus",
                "prompt": "Question examen custom ?",
                "options": ["Choix 1", "Choix 2"],
                "correct_index": 1,
                "explanation": "Choix 2 justifié.",
            }
        )

        # Validation d'erreurs sur payload invalide
        bad_empty = copy.deepcopy(edited)
        bad_empty["modules"] = []
        with pytest.raises(ValueError):
            await academy_service.save_track_curriculum(db, "fondamentaux_commerce", bad_empty, admin_user=admin)

        bad_calc = copy.deepcopy(edited)
        bad_calc["modules"][-1]["lessons"][0]["steps"][0]["calculator_type"] = "inconnu"
        with pytest.raises(ValueError):
            await academy_service.save_track_curriculum(db, "fondamentaux_commerce", bad_calc, admin_user=admin)

        bad_all_hidden = copy.deepcopy(edited)
        for m in bad_all_hidden["modules"]:
            m["hidden"] = True
        with pytest.raises(ValueError):
            await academy_service.save_track_curriculum(db, "fondamentaux_commerce", bad_all_hidden, admin_user=admin)

        # Sauvegarde valide
        saved = await academy_service.save_track_curriculum(db, "fondamentaux_commerce", edited, admin_user=admin)
        assert saved["customized"] is True
        assert saved["updated_by"] == admin.email
        assert len(saved["modules"]) == 6

        # Visibilité immédiate côté public overview & apprenant (module masqué exclu)
        overview = await academy_service.get_public_overview(db)
        n1_overview = overview["tracks"][0]
        assert n1_overview["total_modules"] == 5  # 4 visibles + 1 nouveau visible (1 masqué)
        assert n1_overview["modules"][0]["title"] == "Module 1 personnalisé sur mesure"
        assert any(m["module_id"] == "m_custom_bonus" for m in n1_overview["modules"])

        dash_before = await academy_service.get_user_dashboard(db, learner, track_id="fondamentaux_commerce")
        custom_mod_view = next(m for m in dash_before["modules"] if m["module_id"] == "m_custom_bonus")
        assert custom_mod_view["mission"]["completed"] is True  # mission "none" auto-validée

        # Complétion de la leçon ajoutée et du quiz ajouté
        done_lesson = await academy_service.complete_lesson(db, learner, "l_custom_1")
        assert done_lesson["completed"] is True
        quiz_res = await academy_service.submit_module_quiz(db, learner, "m_custom_bonus", {"qz_custom_1": 0})
        assert quiz_res["passed"] is True

        # Réinitialisation vers le programme d'origine
        restored = await academy_service.reset_track_curriculum(db, "fondamentaux_commerce")
        assert restored["customized"] is False
        assert len(restored["modules"]) == 5
        assert restored["modules"][0]["title"] == "Bien préparer ses produits et fixer ses prix"

        overview_after = await academy_service.get_public_overview(db)
        assert overview_after["tracks"][0]["total_lessons"] == 15

    asyncio.run(_run())


def test_per_level_admin_settings_and_code_scope():
    async def _run():
        db = FakeDatabase()
        await academy_service.ensure_academy_indexes(db)
        admin = _make_user(user_id="u_admin", plan="enterprise", role="superadmin")
        pro_user = _make_user(user_id="u_pro", plan="pro", name="Ibrahima Fall")
        starter_user = _make_user(user_id="u_starter", plan="starter", name="Fatou Diop")

        # Configuration différenciée :
        # - N1 : Starter/Pro/Enterprise, examen ouvert, seuil 75 %, 25 min
        # - N2 : Ouvert aussi à Pro, examen en pause, seuil 85 %, 40 min
        # - N3 : Désactivé temporairement
        updated = await academy_service.update_academy_settings(
            db,
            {
                "enabled": True,
                "track_settings": {
                    "fondamentaux_commerce": {
                        "enabled": True,
                        "enabled_plans": ["starter", "pro", "enterprise"],
                        "exam_enabled": True,
                        "exam_access_mode": "free",
                        "passing_score_percent": 75,
                        "exam_duration_minutes": 25,
                    },
                    "pilotage_enterprise": {
                        "enabled": True,
                        "enabled_plans": ["pro", "enterprise"],
                        "exam_enabled": False,
                        "exam_access_mode": "free",
                        "passing_score_percent": 85,
                        "exam_duration_minutes": 40,
                    },
                    "expansion_enterprise": {
                        "enabled": False,
                        "enabled_plans": ["enterprise"],
                        "exam_enabled": True,
                        "exam_access_mode": "free",
                        "passing_score_percent": 90,
                        "exam_duration_minutes": 45,
                    },
                },
            },
            admin_user=admin,
        )
        assert updated["track_settings"]["pilotage_enterprise"]["passing_score_percent"] == 85
        assert updated["track_settings"]["expansion_enterprise"]["enabled"] is False

        # Utilisateur Pro : N1 débloqué (examen ouvert), N2 débloqué (examen en pause), N3 désactivé
        n1_pro = await academy_service.get_user_dashboard(db, pro_user, track_id="fondamentaux_commerce")
        assert n1_pro["track_locked"] is False
        assert n1_pro["track"]["passing_score_percent"] == 75
        assert n1_pro["track"]["exam_duration_minutes"] == 25
        assert n1_pro["track"]["exam_enabled"] is True

        n2_pro = await academy_service.get_user_dashboard(db, pro_user, track_id="pilotage_enterprise")
        assert n2_pro["track_locked"] is False
        assert n2_pro["track"]["passing_score_percent"] == 85
        assert n2_pro["track"]["exam_duration_minutes"] == 40
        assert n2_pro["track"]["exam_enabled"] is False
        assert "pause" in (n2_pro["progress"]["exam_policy_reason"] or "")

        n3_pro = await academy_service.get_user_dashboard(db, pro_user, track_id="expansion_enterprise")
        assert n3_pro["track_locked"] is True
        assert "désactivé" in (n3_pro["track_lock_reason"] or "")

        # Code cohorte ciblé uniquement sur N2
        code = await academy_service.create_access_code(
            db,
            code="COHORTEN2",
            label="Cohorte Pilotage N2",
            max_uses=10,
            partner_name="CCI Dakar",
            partner_signatory="Directeur Formation",
            allowed_tracks=["pilotage_enterprise"],
            admin_user=admin,
        )
        assert code["allowed_tracks"] == ["pilotage_enterprise"]
        assert code["partner_signatory"] == "Directeur Formation"

        # Rejeté sur N3, accepté sur N2
        with pytest.raises(ValueError):
            await academy_service.redeem_access_code(db, starter_user, "COHORTEN2", track_id="expansion_enterprise")

        redeemed = await academy_service.redeem_access_code(db, starter_user, "COHORTEN2", track_id="pilotage_enterprise")
        assert redeemed["redeemed"] is True

        n2_starter = await academy_service.get_user_dashboard(db, starter_user, track_id="pilotage_enterprise")
        assert n2_starter["track_locked"] is False

    asyncio.run(_run())
