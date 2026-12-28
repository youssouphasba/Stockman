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
    DEMO_IMAGES,
    DEMO_PRODUCT_IMAGES,
    DEMO_SETS,
    STUDIO_PREVIEW_MIN_REAL_PRODUCTS,
    enrich_preview_payload,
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
        # Aucun état interne côté commerçant : ni prix, ni vente, ni prochaine étape.
        for internal in ("price_status", "price", "commercial_model", "next_step", "premium_sales_open"):
            self.assertNotIn(internal, models["atelier"])
        for model_id in ("restaurant-braise", "restaurant-table", "restaurant-comptoir"):
            model = models[model_id]
            self.assertEqual(model["tier"], "premium")
            self.assertEqual(model["category"], "restaurant")
            for internal in ("price_status", "price", "commercial_model", "next_step", "premium_sales_open"):
                self.assertNotIn(internal, model)
            # Starter : aperçu oui, badge Enterprise, pas d'état interne.
            self.assertTrue(model["enterprise_only"])
            self.assertFalse(model["coming_soon"])
            self.assertTrue(model["visual"]["brand_color"])
            self.assertIn("hero", model["visual"]["sections"])
            self.assertTrue(model["locked"])
            self.assertTrue(model["can_preview"])
            self.assertFalse(model["can_choose"])

    def test_thumbnail_is_a_real_page_preview_and_styles_differ(self):
        # Miniature Studio : vrai aperçu du haut de la page (photo hero,
        # rayons, produits démo du métier) rendu depuis les réglages réels
        # du modèle, pas des blocs de couleurs.
        models = self.view()["models"]
        self.assertEqual(len(models), 77)
        for model in models:
            visual = model["visual"]
            demo = visual["demo"]
            self.assertTrue(demo["hero_image"].startswith("https://images.unsplash.com/"), model["id"])
            self.assertTrue(demo["heading"], model["id"])
            self.assertGreaterEqual(len(demo["categories"]), 3, model["id"])
            self.assertEqual(len(demo["products"]), 4, model["id"])
            for product in demo["products"]:
                self.assertTrue(product["image"].startswith("https://images.unsplash.com/"), model["id"])
            self.assertTrue(visual["top_sections"], model["id"])
        # Les 5 styles d'un même métier ne montrent pas 5 cartes identiques :
        # mise en page hero, rayons, densité ou photos tournent.
        for category in ("pharmacie", "restaurant", "electronique"):
            styles = [model for model in models if model["category"] == category]
            self.assertEqual(len(styles), 5, category)
            signatures = {
                (
                    model["visual"]["hero_layout"],
                    model["visual"]["header_layout"],
                    model["visual"]["section_spacing"],
                    tuple(section["type"] for section in model["visual"]["top_sections"][:3]),
                    model["visual"]["demo"]["hero_image"],
                )
                for model in styles
            }
            self.assertEqual(len(signatures), 5, category)
        # Cas de la capture : Para Essentielle, hero texte, rayons en chips.
        para = next(model for model in models if model["id"] == "pharmacie-para")
        self.assertEqual(para["visual"]["hero_layout"], "text")
        self.assertEqual(para["visual"]["demo"]["sector"], "pharmacie")
        # Modèles inclus : démonstration du métier du commerçant (restaurant).
        atelier = next(model for model in models if model["id"] == "atelier")
        self.assertEqual(atelier["visual"]["demo"]["sector"], "restaurant")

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
        self.assertEqual(ctx.exception.code, "model_unavailable")
        self.assertIn("Enterprise", ctx.exception.message)
        with self.assertRaises(ThemeServiceError) as ctx2:
            run(self.service.change_model(
                ACCOUNT, SLUG, model_id="restaurant-braise",
                expected_lock_version=state["lock_version"], capabilities=caps(),
                plan="enterprise", author_id="owner_a",
            ))
        self.assertEqual(ctx2.exception.code, "studio_premium_locked")
        self.assertIn("bientôt disponible", ctx2.exception.message)
        self.assertNotIn("prix", ctx2.exception.message.lower())

    def test_purchase_then_subscription_and_admin_grant_unlock(self):
        locked = model_access("restaurant-braise", "enterprise", {}, {
            "purchase_status": "completed", "subscription_status": "inactive",
        })
        self.assertTrue(locked["locked"])
        self.assertEqual(locked["next_step"], "activate_subscription")
        unlocked = model_access("restaurant-braise", "enterprise", {}, {
            "purchase_status": "completed", "subscription_status": "active",
        })
        self.assertTrue(unlocked["unlocked"])
        admin = model_access("restaurant-braise", "enterprise", {}, {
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
        # Affichage conservé après downgrade, édition premium bloquée.
        self.assertTrue(access["enabled"])
        self.assertFalse(access["unlocked"])
        self.assertFalse(access["can_choose"])
        self.assertTrue(access["can_preview"])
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
        self.assertEqual(result["demo_products"]["demo_count"], 9)  # aperçu plein : 12 au total
        self.assertEqual(result["demo_products"]["sector"], "electronique")
        self.assertEqual([p["product_id"] for p in result["products"][:3]],
                         ["real-0", "real-1", "real-2"])
        demo = result["products"][3:]
        self.assertTrue(all(p["is_demo"] and p["demo_price"] and p["demo_stock"] for p in demo))
        self.assertTrue(all(p["available"] is False and p["orderable"] is False for p in demo))
        self.assertTrue(all(p["quantity"] == 0 for p in demo))
        self.assertTrue(all(not p["name"].startswith("Démo ·") for p in demo))
        self.assertIn("Smartphone", demo[0]["name"])

    def test_restaurant_model_uses_restaurant_demo_set(self):
        result = supplement_preview_products(
            [], business_type="electronique", model_category="restaurant", currency="XOF",
        )
        self.assertEqual(result["demo_products"]["sector"], "restaurant")
        self.assertEqual(result["demo_products"]["demo_count"], 12)
        self.assertIn("Burger signature", result["products"][0]["name"])
        self.assertGreater(result["products"][0]["selling_price"], 1000)

    def test_model_category_demo_sets_for_new_types(self):
        cases = {
            "bambinerie": ("bambinerie", "Combinaison bébé"),
            "vetements": ("vetements", "Robe longue"),
            "epicerie": ("epicerie", "Panier de légumes"),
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
            self.assertGreaterEqual(len(items), 8, sector)


class StudioPreviewEnrichTests(unittest.TestCase):
    def payload(self, products):
        return {
            "site": {"name": None}, "products": products,
            "theme": {"media": {}, "document": {"pages": [{"kind": "home", "sections": [
                {"type": "hero", "settings": {}, "blocks": []},
                {"type": "marquee", "settings": {}, "blocks": [{"id": "m1", "type": "marquee-item", "settings": {}}]},
                {"type": "features", "settings": {}, "blocks": []},
                {"type": "image-with-text", "settings": {}, "blocks": []},
                {"type": "testimonials", "settings": {}, "blocks": [{"id": "t1", "type": "testimonial", "settings": {}}]},
            ]}]}},
        }

    def test_empty_account_preview_is_full_and_marked_demo(self):
        supplemented = supplement_preview_products([], model_category="restaurant", currency="EUR")
        payload = self.payload(supplemented["products"])
        result = enrich_preview_payload(payload, model_category="restaurant")
        self.assertTrue(result["demo_content"])
        self.assertEqual(len(payload["products"]), 12)
        self.assertTrue(all(product["image"] for product in payload["products"]))
        sections = {s["type"]: s for s in payload["theme"]["document"]["pages"][0]["sections"]}
        self.assertTrue(sections["hero"]["settings"]["heading"])
        self.assertEqual(sections["hero"]["settings"]["layout"], "overlay")
        self.assertIn("demo-hero", payload["theme"]["media"])
        self.assertEqual(len(sections["features"]["blocks"]), 3)
        self.assertIn("démonstration", sections["testimonials"]["blocks"][0]["settings"]["quote"].lower())

    def test_real_products_without_photos_get_preview_images_only(self):
        real = [{"product_id": f"r{i}", "name": f"Plat {i}", "image": None, "available": True} for i in range(3)]
        supplemented = supplement_preview_products(real, model_category="restaurant", currency="EUR")
        payload = self.payload(supplemented["products"])
        enrich_preview_payload(payload, model_category="restaurant")
        self.assertTrue(all(product["image"] for product in payload["products"]))
        self.assertTrue(payload["products"][0]["image_demo"])
        self.assertNotIn("is_demo", payload["products"][0])

    def test_eight_real_products_with_photos_stay_real_only(self):
        real = [{"product_id": f"r{i}", "name": f"Plat {i}", "image": "https://example.test/p.jpg", "available": True} for i in range(8)]
        supplemented = supplement_preview_products(real, model_category="restaurant", currency="EUR")
        self.assertEqual(supplemented["demo_products"]["demo_count"], 0)
        payload = self.payload(supplemented["products"])
        enrich_preview_payload(payload, model_category="restaurant")
        self.assertTrue(all(product["image"] == "https://example.test/p.jpg" for product in payload["products"]))

    def test_eight_real_out_of_stock_products_prevent_demo_fallback(self):
        real = [
            {"product_id": f"oos-{i}", "name": f"Article {i}", "image": "https://example.test/p.jpg", "quantity": 0, "available": False}
            for i in range(STUDIO_PREVIEW_MIN_REAL_PRODUCTS)
        ]
        supplemented = supplement_preview_products(real, model_category="bambinerie", currency="XOF")
        self.assertEqual(supplemented["demo_products"]["source"], "real_only")
        self.assertEqual(supplemented["demo_products"]["demo_count"], 0)
        self.assertEqual(supplemented["demo_products"]["real_count"], STUDIO_PREVIEW_MIN_REAL_PRODUCTS)
        self.assertTrue(all(not p.get("is_demo") for p in supplemented["products"]))


class StudioFourTypesReworkTests(unittest.TestCase):
    """Refonte électronique, épicerie, mode, bambinerie au niveau prototype."""

    CATEGORIES = ("electronique", "epicerie", "vetements", "bambinerie")

    def test_demo_sets_have_twelve_products_with_coherent_photos(self):
        for sector in self.CATEGORIES:
            self.assertEqual(len(DEMO_SETS[sector]), 12, sector)
            self.assertGreaterEqual(len(DEMO_IMAGES[sector]), 8, sector)
            for name, _category, _price in DEMO_SETS[sector]:
                self.assertIn(name, DEMO_PRODUCT_IMAGES[sector], f"{sector}: {name}")

    def test_five_distinct_home_compositions_per_type(self):
        for category in self.CATEGORIES:
            models = [m for m in CONTRACT["models"].values()
                      if m.get("studio", {}).get("category") == category]
            self.assertEqual(len(models), 5, category)
            signatures = {m["studio"]["style_signature"] for m in models}
            self.assertEqual(len(signatures), 5, category)
            homes = {tuple(s["type"] for s in next(p for p in m["pages"] if p["kind"] == "home")["sections"])
                     for m in models}
            self.assertEqual(len(homes), 5, category)
            for model in models:
                self.assertNotIn("brand_color", model.get("presets", [{}])[0].get("settings", {}))

    def test_mode_rue_has_interactive_clothing_rack(self):
        document = instantiate_model("mode-rue", {"site_name": "Boutique test"})
        home = next(p for p in document["pages"] if p["kind"] == "home")
        self.assertIn("clothing-rack", [s["type"] for s in home["sections"]])
        self.assertIn("clothing-rack", CONTRACT["sections"])


if __name__ == "__main__":
    unittest.main()
