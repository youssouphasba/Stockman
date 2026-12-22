import asyncio
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from ecommerce_theme_service import EcommerceThemeService, ThemeServiceError  # noqa: E402
from ecommerce_themes import CONTRACT, compute_theme_capabilities, instantiate_model, model_access, studio_catalog_state, theme_identity  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from studio_preview_products import (  # noqa: E402
    DEMO_SETS,
    STUDIO_PREVIEW_MIN_REAL_PRODUCTS,
    supplement_preview_products,
)

ACCOUNT = {"account_id": "acc_a"}
SLUG = "boutique-a"


def run(coro):
    return asyncio.run(coro)


def caps():
    result = compute_theme_capabilities(
        plan="starter", is_org_admin=True, is_demo=False,
        can_write_data=True, surface="mobile",
    )
    result["preview"] = True
    return result


class StudioAccessTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.service = EcommerceThemeService(self.db)
        run(self.db.business_accounts.insert_one({
            "account_id": "acc_a", "ecommerce_slug": SLUG, "ecommerce_enabled": True,
            "ecommerce_site_name": "Maison Awa", "business_type": "restaurant",
        }))

    def view(self):
        return run(self.service.view(ACCOUNT, SLUG, caps(), plan="starter"))

    def test_catalog_separates_basic_included_and_premium_locked_without_price(self):
        models = {model["id"]: model for model in self.view()["models"]}
        self.assertEqual(models["atelier"]["tier"], "basic")
        self.assertTrue(models["atelier"]["unlocked"])
        self.assertEqual(models["atelier"]["price_status"], "included")
        for model_id in ("restaurant-braise", "restaurant-table", "restaurant-comptoir"):
            model = models[model_id]
            self.assertEqual(model["tier"], "premium")
            self.assertEqual(model["category"], "restaurant")
            self.assertEqual(model["commercial_model"], "purchase_then_subscription")
            self.assertEqual(model["price_status"], "to_be_defined")
            self.assertIsNone(model["price"])
            self.assertTrue(model["locked"])
            self.assertTrue(model["can_preview"])
            self.assertFalse(model["can_choose"])
            self.assertEqual(model["next_step"], "price_to_be_defined")

    def test_premium_preview_is_allowed_but_choose_is_refused(self):
        state = self.view()
        token, _ = run(self.service.create_preview(
            ACCOUNT, SLUG, source="model", model_id="restaurant-braise",
            plan="starter", capabilities=caps(), author_id="owner_a",
        ))
        _effective, info, theme = run(self.service.resolve_preview(token))
        self.assertEqual(info["source"], "model")
        self.assertEqual(theme["model_id"], "restaurant-braise")
        with self.assertRaises(ThemeServiceError) as ctx:
            run(self.service.change_model(
                ACCOUNT, SLUG, model_id="restaurant-braise",
                expected_lock_version=state["lock_version"], capabilities=caps(),
                plan="starter", author_id="owner_a",
            ))
        self.assertEqual(ctx.exception.code, "studio_premium_locked")
        self.assertIn("prix à déterminer", ctx.exception.message)

    def test_purchase_then_subscription_and_admin_grant_unlock(self):
        locked = model_access("restaurant-braise", "starter", {}, {
            "purchase_status": "completed", "subscription_status": "inactive",
        })
        self.assertTrue(locked["locked"])
        self.assertEqual(locked["next_step"], "activate_subscription")
        unlocked = model_access("restaurant-braise", "starter", {}, {
            "purchase_status": "completed", "subscription_status": "active",
        })
        self.assertTrue(unlocked["unlocked"])
        admin = model_access("restaurant-braise", "starter", {}, {
            "source": "admin", "status": "active",
        })
        self.assertTrue(admin["unlocked"])

    def test_admin_can_hide_model_but_existing_published_site_is_grandfathered(self):
        run(self.db.ecommerce_theme_settings.insert_one({
            "_id": "catalog",
            "model_enabled": {"restaurant-braise": False},
            "premium_sales_open": False,
        }))
        self.assertNotIn("restaurant-braise", [m["id"] for m in self.view()["models"]])
        access = model_access(
            "restaurant-braise", "starter",
            {"model_enabled": {"restaurant-braise": False}},
            grandfathered=True,
        )
        self.assertTrue(access["enabled"])
        self.assertTrue(access["unlocked"])
        self.assertTrue(access["grandfathered"])

    def test_contract_has_no_invented_premium_price(self):
        for model in CONTRACT["models"].values():
            self.assertIsNone(model["studio"]["price"])

    def test_five_distinct_premium_styles_per_delivered_type(self):
        delivered = {"epicerie", "pharmacie", "vetements", "bambinerie", "cosmetiques", "electronique", "quincaillerie", "automobile", "papeterie", "artisanat", "restaurant", "fast_food", "boulangerie", "traiteur"}
        by_category = {}
        for model_id, model in CONTRACT["models"].items():
            studio = model.get("studio") or {}
            if studio.get("tier") == "premium":
                by_category.setdefault(studio["category"], []).append((model_id, model))
        self.assertEqual(set(by_category), delivered)
        signatures = set()
        for category, models in by_category.items():
            self.assertEqual(len(models), 5, category)
            home_sequences = set()
            for model_id, model in models:
                studio = model["studio"]
                self.assertNotIn(studio["style_signature"], signatures)
                signatures.add(studio["style_signature"])
                home = next(page for page in model["pages"] if page["kind"] == "home")
                sequence = tuple(section["type"] for section in home["sections"])
                self.assertNotIn(sequence, home_sequences, model_id)
                home_sequences.add(sequence)
                for preset in model["presets"]:
                    self.assertNotIn("brand_color", preset["settings"])
                    self.assertNotIn("secondary_color", preset["settings"])

    def test_catalog_state_reports_exact_remaining_types(self):
        state = {item["id"]: item for item in studio_catalog_state(CONTRACT)}
        self.assertEqual(len(state), 14)
        for category, item in state.items():
            self.assertEqual(item["delivered_styles"], 5, category)
            self.assertTrue(item["complete"], category)
        self.assertEqual(sum(item["delivered_styles"] for item in state.values()), 70)
        self.assertEqual(sum(item["remaining_styles"] for item in state.values()), 0)
        for duplicate in ("mode", "supermarche", "couture", "savonnerie", "imprimerie",
                          "menuiserie", "forge", "boissons", "enfants_jouets", "cafe",
                          "boucherie_poissonnerie", "librairie", "fleuriste", "animalerie",
                          "bijouterie", "sport", "fournisseur_grossiste"):
            self.assertNotIn(duplicate, state)

    def test_free_colours_survive_model_change(self):
        identity = {
            "site_name": "Maison Awa", "brand_color": "#123456",
            "secondary_color": "#ABCDEF",
        }
        premium_ids = [mid for mid, m in CONTRACT["models"].items()
                       if (m.get("studio") or {}).get("tier") == "premium"]
        self.assertEqual(len(premium_ids), 70)
        for model_id in premium_ids:
            document = instantiate_model(model_id, identity)
            self.assertEqual(document["global_settings"]["brand_color"], "#123456", model_id)
            self.assertEqual(document["global_settings"]["secondary_color"], "#ABCDEF", model_id)
            carried = theme_identity(document, {})
            self.assertEqual(carried["brand_color"], "#123456", model_id)
            self.assertEqual(carried["secondary_color"], "#ABCDEF", model_id)
            kinds = [(page["kind"], page.get("template")) for page in document["pages"]]
            self.assertEqual(kinds, [("home", None), ("catalog", None), ("contact", None),
                                     ("product", "default"), ("product", "alternate"),
                                     ("collection", "default"), ("collection", "alternate")], model_id)


class StudioPreviewProductTests(unittest.TestCase):
    def real(self, count):
        return [{"product_id": f"real-{i}", "name": f"Vrai {i}"} for i in range(count)]

    def test_real_products_only_at_or_above_threshold(self):
        result = supplement_preview_products(
            self.real(STUDIO_PREVIEW_MIN_REAL_PRODUCTS),
            business_type="electronique", currency="EUR",
        )
        self.assertEqual(result["demo_products"]["demo_count"], 0)
        self.assertEqual(result["demo_products"]["source"], "real_only")
        self.assertEqual(len(result["products"]), STUDIO_PREVIEW_MIN_REAL_PRODUCTS)

    def test_demo_complements_only_missing_products_and_real_come_first(self):
        result = supplement_preview_products(
            self.real(3), business_type="electronique", currency="EUR",
        )
        self.assertEqual(result["demo_products"]["real_count"], 3)
        self.assertEqual(result["demo_products"]["demo_count"], 5)
        self.assertEqual(result["demo_products"]["sector"], "electronique")
        self.assertEqual([p["product_id"] for p in result["products"][:3]],
                         ["real-0", "real-1", "real-2"])
        demo = result["products"][3:]
        self.assertTrue(all(p["is_demo"] and p["demo_price"] and p["demo_stock"] for p in demo))
        self.assertTrue(all(p["available"] is False and p["orderable"] is False for p in demo))
        self.assertTrue(all(p["quantity"] == 0 for p in demo))
        self.assertTrue(all(p["name"].startswith("Démo · ") for p in demo))
        self.assertIn("Smartphone", demo[0]["name"])

    def test_restaurant_model_uses_restaurant_demo_set(self):
        result = supplement_preview_products(
            [], business_type="electronique", model_category="restaurant", currency="XOF",
        )
        self.assertEqual(result["demo_products"]["sector"], "restaurant")
        self.assertEqual(result["demo_products"]["demo_count"], 8)
        self.assertIn("Burger signature", result["products"][0]["name"])
        self.assertGreater(result["products"][0]["selling_price"], 1000)

    def test_model_category_demo_sets_for_new_types(self):
        cases = {
            "bambinerie": ("bambinerie", "Body naissance"),
            "vetements": ("vetements", "Chemise"),
            "epicerie": ("epicerie", "Riz"),
            "electronique": ("electronique", "Smartphone"),
        }
        for category, (sector, expected) in cases.items():
            result = supplement_preview_products(
                [], business_type="restaurant", model_category=category, currency="EUR",
            )
            self.assertEqual(result["demo_products"]["sector"], sector)
            self.assertIn(expected, result["products"][0]["name"])

    def test_legacy_sectors_fall_back_to_grouped_demo(self):
        cases = {
            "supermarche": "epicerie", "couture": "vetements",
            "savonnerie": "cosmetiques", "imprimerie": "papeterie",
            "menuiserie": "artisanat", "forge": "artisanat",
            "boissons": "artisanat", "enfants": "bambinerie",
        }
        for legacy, grouped in cases.items():
            result = supplement_preview_products([], business_type=legacy, currency="EUR")
            self.assertEqual(result["demo_products"]["sector"], grouped, legacy)

    def test_every_sector_has_a_demo_set(self):
        for sector, items in DEMO_SETS.items():
            self.assertEqual(len(items), 8, sector)


if __name__ == "__main__":
    unittest.main()
