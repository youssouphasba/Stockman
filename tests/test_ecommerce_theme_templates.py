"""Gabarits nommés produit et collection (default / alternate).

Chaque gabarit est une page du document de thème (kind + template) composée des
sections existantes. Les documents publiés avant les gabarits, sans ces pages,
restent valides : migration douce, ajout à la demande depuis l'éditeur.
"""

import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from ecommerce_themes import (  # noqa: E402
    CONTRACT,
    ThemeValidationError,
    assert_guided_changes_only,
    authorize_theme_change,
    carry_custom_pages,
    instantiate_model,
    validate_theme_document,
)

STRUCTURE_CAPS = {
    "view": True, "guided_edit": True, "change_model": True, "publish": True,
    "structure_edit": True, "custom_pages": True, "manage_history": True,
}
GUIDED_CAPS = {**STRUCTURE_CAPS, "structure_edit": False, "custom_pages": False}


def template_pages(document):
    return {
        (page["kind"], page.get("template"))
        for page in document["pages"]
        if page["kind"] in ("product", "collection")
    }


class ThemeTemplateTests(unittest.TestCase):
    def test_contract_declares_product_and_collection_templates(self):
        self.assertIn("product", CONTRACT["page_kinds"])
        self.assertIn("collection", CONTRACT["page_kinds"])
        self.assertEqual(CONTRACT["page_templates"], ["default", "alternate"])
        web_copy = (ROOT / "web-app/src/lib/ecommerceThemeContract.json").read_bytes()
        backend_copy = (ROOT / "backend/ecommerce_theme_contract.json").read_bytes()
        self.assertEqual(web_copy, backend_copy)

    def test_every_section_model_has_default_template_pages(self):
        for model_id, model in CONTRACT["models"].items():
            if model_id == "legacy-v1":
                continue
            document = instantiate_model(model_id, {})
            self.assertEqual(
                template_pages(document),
                {("product", "default"), ("product", "alternate"),
                 ("collection", "default"), ("collection", "alternate")},
                model_id,
            )
            validate_theme_document(document)

    def test_old_document_without_template_pages_stays_valid(self):
        document = instantiate_model("marche", {})
        old = copy.deepcopy(document)
        old["pages"] = [page for page in old["pages"] if page["kind"] not in ("product", "collection")]
        validate_theme_document(old)
        # Une seule page gabarit présente : l'autre reste facultative.
        partial = copy.deepcopy(old)
        partial["pages"].append(next(
            page for page in document["pages"]
            if page["kind"] == "product" and page.get("template") == "alternate"
        ))
        validate_theme_document(partial)

    def test_template_without_name_means_default_and_duplicates_are_refused(self):
        document = instantiate_model("marche", {})
        unnamed = copy.deepcopy(document)
        page = next(item for item in unnamed["pages"] if item["kind"] == "product" and item.get("template") == "default")
        del page["template"]
        validate_theme_document(unnamed)
        duplicate = copy.deepcopy(unnamed)
        extra = copy.deepcopy(page)
        extra["id"] = "product-default-copy"
        for section in extra["sections"]:
            section["id"] = section["id"] + "-copy"
        duplicate["pages"].append(extra)
        with self.assertRaises(ThemeValidationError) as caught:
            validate_theme_document(duplicate)
        self.assertEqual(caught.exception.code, "duplicate_page_kind")

    def test_unknown_template_and_template_on_other_pages_are_refused(self):
        document = instantiate_model("marche", {})
        bad = copy.deepcopy(document)
        next(item for item in bad["pages"] if item["kind"] == "collection")["template"] = "fancy"
        with self.assertRaises(ThemeValidationError) as caught:
            validate_theme_document(bad)
        self.assertEqual(caught.exception.code, "page_template_not_allowed")

        bad = copy.deepcopy(document)
        next(item for item in bad["pages"] if item["kind"] == "home")["template"] = "default"
        with self.assertRaises(ThemeValidationError) as caught:
            validate_theme_document(bad)
        self.assertEqual(caught.exception.code, "unexpected_template")

    def test_legacy_basic_rejects_template_pages(self):
        document = instantiate_model("legacy-v1", {})
        document["pages"].append({
            "id": "product-default", "kind": "product", "template": "default", "sections": [],
        })
        with self.assertRaises(ThemeValidationError) as caught:
            validate_theme_document(document)
        self.assertEqual(caught.exception.code, "page_kind_not_allowed")

    def test_required_collection_section_stays_protected_when_present(self):
        document = instantiate_model("marche", {})
        page = next(
            item for item in document["pages"]
            if item["kind"] == "collection" and item.get("template") == "default"
        )
        page["sections"] = [section for section in page["sections"] if section["type"] != "catalog"]
        with self.assertRaises(ThemeValidationError) as caught:
            validate_theme_document(document)
        self.assertEqual(caught.exception.code, "missing_section")

    def test_adding_a_template_page_requires_structure_edit(self):
        old = instantiate_model("marche", {})
        old["pages"] = [page for page in old["pages"] if page["kind"] not in ("product", "collection")]
        new = instantiate_model("marche", {})
        authorize_theme_change(STRUCTURE_CAPS, old, new)
        with self.assertRaises(ThemeValidationError) as caught:
            authorize_theme_change(GUIDED_CAPS, old, new)
        self.assertEqual(caught.exception.code, "guided_change_forbidden")
        with self.assertRaises(ThemeValidationError):
            assert_guided_changes_only(old, new)

    def test_template_pages_follow_a_model_change(self):
        source = instantiate_model("marche", {})
        page = next(
            item for item in source["pages"]
            if item["kind"] == "product" and item.get("template") == "alternate"
        )
        story = next(section for section in page["sections"] if section["type"] == "rich-text")
        story["settings"]["heading"] = "Notre histoire"
        target = instantiate_model("atelier", {})
        carried = carry_custom_pages(target, source)
        carried_page = next(
            item for item in carried["pages"]
            if item["kind"] == "product" and item.get("template") == "alternate"
        )
        carried_story = next(section for section in carried_page["sections"] if section["type"] == "rich-text")
        self.assertEqual(carried_story["settings"]["heading"], "Notre histoire")
        self.assertEqual(len(template_pages(carried)), 4)
        validate_theme_document(carried)


if __name__ == "__main__":
    unittest.main()
