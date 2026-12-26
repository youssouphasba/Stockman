import ast
import importlib.util
import os
import unittest
from unittest import mock
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("activation_emails", ROOT / "backend" / "activation_emails.py")
activation_emails = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(activation_emails)
SOURCE = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
TREE = ast.parse(SOURCE)


def load(names, namespace):
    # server.py ne peut pas être importé ici (FastAPI absent) : on exécute seulement les fonctions testées.
    nodes = [node for node in TREE.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names]
    assert {node.name for node in nodes} == set(names), names
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), namespace)
    return namespace


class FakeJwt:
    @staticmethod
    def encode(payload, key, algorithm):
        return "token-" + payload["email"]


NOW = datetime(2026, 11, 16, 12, tzinfo=timezone.utc)


def activation_target(days_since_creation: int, business_type="epicerie", product_count=0, sale_count=0):
    namespace = load(["choose_system_activation_target"], {
        "Any": Any, "Dict": Dict, "Optional": Optional, "datetime": datetime,
        "is_billable_owner_doc": lambda user: True,
        "normalize_plan": lambda plan: plan,
        "parse_datetime_value": lambda value: value,
        "permission_allows_write": lambda permissions, module: True,
        "build_app_deeplink": lambda screen, params: f"stockman://{screen}?{params}",
        "activation_emails": activation_emails,
    })
    user = {
        "user_id": "u", "email": "owner@example.com", "business_type": business_type,
        "created_at": NOW - timedelta(days=days_since_creation),
    }
    access = {"can_write_data": True, "effective_permissions": {}}
    first_product_at = NOW - timedelta(days=days_since_creation) if product_count else None
    return namespace["choose_system_activation_target"](
        user, {"plan": "starter", "business_type": business_type}, access,
        product_count, sale_count, first_product_at, None, NOW,
    )


def verification_target(business_type="epicerie", **age):
    namespace = load(["choose_verification_reminder_target"], {
        "Any": Any, "Dict": Dict, "Optional": Optional, "datetime": datetime,
        "timedelta": timedelta,
        "is_billable_owner_doc": lambda user: True,
        "is_required_verification_complete": lambda user: False,
        "normalize_plan": lambda plan: plan,
        "parse_datetime_value": lambda value: value,
        "build_app_deeplink": lambda screen, params: f"stockman://{screen}",
        "activation_emails": activation_emails,
    })
    base = {"user_id": "u", "email": "o@example.com", "required_verification": "email",
            "business_type": business_type, "created_at": NOW - timedelta(**age)}
    return namespace["choose_verification_reminder_target"](base, NOW)


class ActivationEmailTests(unittest.TestCase):
    def test_product_reminder_is_sent_three_times_at_most(self):
        milestones = {day: (activation_target(day) or {}).get("milestone") for day in range(0, 120)}
        self.assertIsNone(milestones[0])
        self.assertEqual(milestones[1], "j1")
        self.assertEqual(milestones[3], "j3")
        self.assertEqual(milestones[7], "j7")
        self.assertEqual({value for value in milestones.values() if value}, {"j1", "j3", "j7"})
        self.assertTrue(all(milestones[day] is None for day in range(14, 120)))

    def test_product_reminders_are_distinct_and_open_add_menu_with_three_import_ways(self):
        targets = [activation_target(day) for day in (1, 3, 7)]
        self.assertEqual(len({t["email_subject"] for t in targets}), 3)
        self.assertEqual(len({t["email_body"] for t in targets}), 3)
        for target in targets:
            self.assertIn("products", target["deeplink"])
            self.assertIn("'action': 'create'", target["deeplink"])
            for phrase in ("collez une liste en texte", "fichier CSV ou Excel", "ancien logiciel"):
                self.assertIn(phrase.lower(), target["email_body"].lower())
            self.assertNotIn("support", target["deeplink"])
            self.assertEqual(target["web_tab"], "inventory")
            self.assertEqual(target["web_action"], "create")
            self.assertEqual((target["push_due_at"] - target["email_due_at"]).total_seconds(), 24 * 3600)

    def test_verification_reminders_h1_and_j1(self):
        namespace = load(["choose_verification_reminder_target"], {
            "Any": Any, "Dict": Dict, "Optional": Optional, "datetime": datetime,
            "timedelta": timedelta,
            "is_billable_owner_doc": lambda user: True,
            "is_required_verification_complete": lambda user: False,
            "normalize_plan": lambda plan: plan,
            "parse_datetime_value": lambda value: value,
            "build_app_deeplink": lambda screen, params: f"stockman://{screen}",
            "activation_emails": activation_emails,
        })
        choose = namespace["choose_verification_reminder_target"]
        base = {"user_id": "u", "email": "o@example.com", "required_verification": "email"}
        self.assertIsNone(choose({**base, "created_at": NOW - timedelta(minutes=30)}, NOW))
        self.assertEqual(choose({**base, "created_at": NOW - timedelta(hours=2)}, NOW)["milestone"], "h1")
        self.assertEqual(choose({**base, "created_at": NOW - timedelta(days=2)}, NOW)["milestone"], "j1")
        self.assertIsNone(choose({**base, "created_at": NOW - timedelta(days=8)}, NOW))

    def test_email_builders_include_web_link_and_reply_invitation(self):
        html_body = activation_emails.build_activation_email_html(
            "Awa", "Corps", "https://app.example/open", "https://app.example/unsub", "Raison.",
            action_label="Importer mes produits", web_url="https://app.stockman.pro/?action=import_text#inventory",
        )
        text_body = activation_emails.build_activation_email_text(
            "Corps", "https://app.example/open", "https://app.example/unsub", "Raison.", name="Awa",
            action_label="Importer mes produits", web_url="https://app.stockman.pro/?action=import_text#inventory",
        )
        for body in (html_body, text_body):
            self.assertIn("Importer mes produits", body)
            self.assertIn("action=import_text#inventory", body)
            self.assertIn("Répondez à cet e-mail avec le mot AIDE", body)
            self.assertIn("accompagnement", body)

    def test_otp_and_billing_emails_have_accents_text_price_and_date(self):
        self.assertIn("Votre code de vérification Stockman", SOURCE)
        self.assertNotIn("code de verification", SOURCE)
        self.assertIn('"text": text_body', SOURCE)
        self.assertIn("activation_emails.billing_from_email()", SOURCE)
        self.assertIn("reply_to=activation_emails.BILLING_EMAIL", SOURCE)
        self.assertIn("reply_to=activation_emails.CONTACT_EMAIL", SOURCE)
        self.assertIn("if await send_trial_reminder_email(u, days_left):", SOURCE)
        self.assertIn("schedule_welcome_email(updated_user)", SOURCE)

    def test_welcome_and_reminders_have_no_price_and_offer_accompaniment(self):
        # Bienvenue : ni prix ni date de fin d'essai, accompagnement présent.
        welcome = ast.get_source_segment(
            SOURCE, next(node for node in TREE.body if getattr(node, "name", None) == "send_welcome_email_once"))
        self.assertIn("activation_emails.welcome_content(profile)", welcome)
        shop_welcome = activation_emails.welcome_content("shop")
        self.assertIn("Nous vous accompagnons pour créer vos produits et faire votre première vente", shop_welcome["email_body"])
        self.assertIn("répondez simplement à cet e-mail avec le mot AIDE", shop_welcome["email_body"])
        for forbidden in ("display_price", "trial_line", "par mois", "jusqu'au"):
            self.assertNotIn(forbidden, welcome)
        # Relances produits J1/J3/J7 et vérification H+1/J1 : aucun prix
        # d'abonnement, accompagnement dans l'e-mail et le push.
        targets = [activation_target(day) for day in (1, 3, 7)]
        targets += [verification_target(hours=2), verification_target(days=2)]
        for target in targets:
            for field in ("email_subject", "email_body", "push_title", "push_body"):
                for forbidden in ("€", "FCFA", "par mois", "essai gratuit", "fin de l'essai"):
                    self.assertNotIn(forbidden, target[field], (field, target[field]))
            self.assertIn("accompagn", target["email_body"])
            self.assertIn("AIDE", target["email_body"])
            self.assertIn("accompagn", target["push_body"])
        # Le prix et la date restent dans l'e-mail de fin d'essai / facturation.
        self.assertIn("Date de fin de l'essai", SOURCE)
        self.assertIn("par mois après l'essai", SOURCE)


    def test_restaurant_gets_menu_and_first_order_wording_everywhere(self):
        targets = [activation_target(day, business_type="restaurant") for day in (1, 3, 7)]
        for target in targets:
            self.assertEqual(target["business_profile"], "restaurant")
            self.assertIn("'action': 'create'", target["deeplink"])
            self.assertNotIn("import_text", target["deeplink"])
            self.assertIsNone(target["web_action"])
            for field in ("email_subject", "email_body", "push_title", "push_body", "action_label"):
                self.assertNotIn("produit", target[field].lower(), (field, target[field]))
                self.assertNotIn("boutique", target[field].lower(), (field, target[field]))
            self.assertIn("carte", (target["email_subject"] + target["email_body"]).lower())
        first_order = activation_target(2, business_type="fast_food", product_count=4, sale_count=0)
        self.assertIn("première commande", first_order["email_subject"])
        self.assertIn("4 plat(s) et boisson(s)", first_order["email_body"])
        self.assertNotIn("produit", first_order["email_body"].lower())
        verification = verification_target(business_type="traiteur", hours=2)
        self.assertIn("restaurant", verification["email_body"])
        self.assertIn("carte", verification["email_body"])
        self.assertNotIn("produit", verification["email_body"].lower())
        welcome = activation_emails.welcome_content("restaurant")
        self.assertIn("créez votre carte", welcome["email_subject"])
        self.assertNotIn("produit", welcome["email_body"].lower())
        # Le comptage réel ne retient que les plats de la carte et exclut les
        # commandes annulées ou de démonstration.
        self.assertIn('catalog_query["is_menu_item"] = True', SOURCE)
        self.assertIn('"status": {"$nin": ["cancelled", "rejected"]}', SOURCE)
        self.assertIn('"onboarding_demo": {"$ne": True}', SOURCE)

    def test_bakery_and_supplier_profiles(self):
        bakery = activation_target(1, business_type="boulangerie")
        self.assertEqual(bakery["business_profile"], "bakery")
        self.assertIn("vitrine", bakery["email_subject"])
        self.assertIn("pains", bakery["email_body"])
        self.assertEqual(
            activation_emails.business_profile({"role": "supplier", "business_type": "restaurant"}),
            "supplier",
        )
        self.assertIn('catalog_query["product_type"] = {"$ne": "raw_material"}', SOURCE)

    def test_links_and_unsubscribe_use_the_stockman_domain(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self._check_links()

    def _check_links(self):
        namespace = load(
            ["get_web_app_base_url", "get_email_link_base_url", "build_marketing_unsubscribe_link", "build_marketing_email_headers"],
            {"os": os, "Dict": Dict, "jwt": FakeJwt, "SECRET_KEY": "k", "ALGORITHM": "HS256",
             "MARKETING_EMAIL_SCOPE": "marketing", "quote": quote},
        )
        url = namespace["build_marketing_unsubscribe_link"](" Owner@Example.com ")
        self.assertEqual(url, "https://app.stockman.pro/api/email/unsubscribe?t=token-owner%40example.com")
        self.assertEqual(namespace["build_marketing_email_headers"](url), {
            "List-Unsubscribe": f"<{url}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        })
        for builder in ("build_signed_billing_payment_link", "build_signed_app_open_link"):
            body = ast.get_source_segment(SOURCE, next(node for node in TREE.body if getattr(node, "name", None) == builder))
            self.assertIn("get_email_link_base_url()", body)
            self.assertNotIn("get_api_public_base_url()", body)

    def test_activation_and_demo_emails_respect_unsubscribes(self):
        for name in ("send_system_activation_email", "send_demo_conversion_email"):
            body = ast.get_source_segment(SOURCE, next(node for node in TREE.body if getattr(node, "name", None) == name))
            self.assertIn("is_marketing_email_unsubscribed(email)", body)
            self.assertIn("headers=build_marketing_email_headers(unsubscribe_url)", body)


if __name__ == "__main__":
    unittest.main()
