import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import json  # noqa: E402

from voice_cart import (  # noqa: E402
    analyze_text, build_ai_prompt, collapse_repetitions, match_products_from_text, merge_analyses, parse_ai_response,
)


def product(name):
    return {"product_id": name, "name": name}


CATALOG = [
    product("Gaze pièce"),
    product("Eau pour préparation injectable - XXI- INSULINES ET AUTRES"),
    product("Oxybuprocaïne 40mg collyre - Cébésine"),
    product("Coca-Cola 33cl"),
    product("Savon de Marseille"),
    product("Savon liquide"),
]


def names(results):
    return [(item["product"]["name"], item["qty"]) for item in results]


class VoiceCartMatchingTest(unittest.TestCase):
    def test_spelling_close_to_the_product_name(self):
        self.assertEqual(names(match_products_from_text("gaz pièce", CATALOG)), [("Gaze pièce", 1)])
        self.assertEqual(names(match_products_from_text("Gazes pieces.", CATALOG)), [("Gaze pièce", 1)])

    def test_accents_and_case_are_ignored(self):
        self.assertEqual(names(match_products_from_text("GAZE PIECE", CATALOG)), [("Gaze pièce", 1)])

    def test_partial_name_when_only_one_product_matches(self):
        self.assertEqual(
            names(match_products_from_text("trois oxybuprocaine", CATALOG)),
            [("Oxybuprocaïne 40mg collyre - Cébésine", 3)],
        )

    def test_ambiguous_partial_name_is_not_added(self):
        self.assertEqual(match_products_from_text("savon", CATALOG), [])
        self.assertEqual(names(match_products_from_text("savon liquide", CATALOG)), [("Savon liquide", 1)])

    def test_ambiguous_name_is_offered_as_a_choice(self):
        result = analyze_text("deux savon et gaz pièce", CATALOG)
        self.assertEqual(names(result["matches"]), [("Gaze pièce", 1)])
        self.assertEqual(len(result["suggestions"]), 1)
        suggestion = result["suggestions"][0]
        self.assertEqual(suggestion["said"], "savon")
        self.assertEqual(suggestion["qty"], 2)
        self.assertEqual(
            sorted(item["name"] for item in suggestion["products"]),
            ["Savon de Marseille", "Savon liquide"],
        )

    def test_word_beginning_is_enough_when_the_end_is_garbled(self):
        self.assertEqual(
            names(match_products_from_text("oxybupreakain", CATALOG)),
            [("Oxybuprocaïne 40mg collyre - Cébésine", 1)],
        )
        # Même début pour deux produits : on propose, on ne choisit pas à la place du commerçant.
        result = analyze_text("savonxyz", CATALOG)
        self.assertEqual(result["matches"], [])
        self.assertEqual(len(result["suggestions"][0]["products"]), 2)

    def test_distant_spelling_is_offered_not_added(self):
        result = analyze_text("oxibuprokaine", CATALOG)
        self.assertEqual(result["matches"], [])
        self.assertEqual(
            [item["name"] for item in result["suggestions"][0]["products"]],
            ["Oxybuprocaïne 40mg collyre - Cébésine"],
        )

    def test_recognized_product_is_not_suggested_again(self):
        result = analyze_text("savon liquide", CATALOG)
        self.assertEqual(names(result["matches"]), [("Savon liquide", 1)])
        self.assertEqual(result["suggestions"], [])

    def test_quantities(self):
        self.assertEqual(
            names(match_products_from_text("2 gaze pièce et coca cola fois 4", CATALOG)),
            [("Gaze pièce", 2), ("Coca-Cola 33cl", 4)],
        )
        self.assertEqual(
            names(match_products_from_text("deux boîtes de gaz pièce", CATALOG)),
            [("Gaze pièce", 2)],
        )

    def test_unknown_words_match_nothing(self):
        self.assertEqual(match_products_from_text("bonjour comment ça va", CATALOG), [])
        self.assertEqual(match_products_from_text("", CATALOG), [])

    def test_short_first_word_matches_unique_long_product_name(self):
        self.assertEqual(
            names(match_products_from_text("eau", CATALOG)),
            [("Eau pour préparation injectable - XXI- INSULINES ET AUTRES", 1)],
        )

    def test_ambiguous_first_word_with_different_name_lengths_is_suggested_not_auto_added(self):
        extended = CATALOG + [product("Eau minérale")]
        result = analyze_text("eau", extended)
        self.assertEqual(result["matches"], [])
        self.assertEqual(len(result["suggestions"]), 1)
        self.assertEqual(
            sorted(item["name"] for item in result["suggestions"][0]["products"]),
            ["Eau minérale", "Eau pour préparation injectable - XXI- INSULINES ET AUTRES"],
        )

    def test_dosages_never_cross_match_and_disambiguate_variants(self):
        pharmacy = [
            product("Abacavir+Lamivudine 600mg/300mg comprimé"),
            product("Abacavir+Lamivudine 60mg/30mg comprimé"),
            product("Abacavir+Lamivudine 120mg/60mg comprimé sécable"),
        ]
        # Sans dosage précis, même si le nombre de mots diffère, les trois dosages sont proposés.
        ambiguous = analyze_text("abacavir", pharmacy)
        self.assertEqual(ambiguous["matches"], [])
        self.assertEqual(len(ambiguous["suggestions"][0]["products"]), 3)

        # Avec un dosage unique (avec ou sans « mg »), seul le bon dosage est retenu.
        self.assertEqual(
            names(match_products_from_text("abacavir 600mg", pharmacy)),
            [("Abacavir+Lamivudine 600mg/300mg comprimé", 1)],
        )
        self.assertEqual(
            names(match_products_from_text("2 abacavir 120", pharmacy)),
            [("Abacavir+Lamivudine 120mg/60mg comprimé sécable", 2)],
        )
        # « 60 » apparaît dans « 60mg/30mg » et « 120mg/60mg », mais jamais dans « 600mg/300mg ».
        sixty = analyze_text("2 abacavir 60", pharmacy)
        self.assertEqual(sixty["matches"], [])
        self.assertEqual(sixty["suggestions"][0]["qty"], 2)
        self.assertEqual(
            sorted(item["name"] for item in sixty["suggestions"][0]["products"]),
            [
                "Abacavir+Lamivudine 120mg/60mg comprimé sécable",
                "Abacavir+Lamivudine 60mg/30mg comprimé",
            ],
        )

    def test_french_tea_and_phonetic_homophones(self):
        shop = CATALOG + [product("Thé vert menthe"), product("Huile 5L"), product("Huile 1L")]
        self.assertEqual(names(match_products_from_text("thé", shop)), [("Thé vert menthe", 1)])
        self.assertEqual(names(match_products_from_text("huile 5", shop)), [("Huile 5L", 1)])
        # « gas » (transcription phonétique de « gaze ») est proposé au choix.
        gas_result = analyze_text("gas", CATALOG)
        self.assertEqual(
            [item["name"] for item in gas_result["suggestions"][0]["products"]],
            ["Gaze pièce"],
        )


class CatalogGuidedRecognitionTest(unittest.TestCase):
    def test_prompt_lists_the_catalog(self):
        prompt = build_ai_prompt(CATALOG, "French")
        self.assertIn("- Gaze pièce", prompt)
        self.assertIn("French", prompt)

    def test_model_answer_is_mapped_to_catalog_products(self):
        raw = json.dumps({
            "transcription": "gaz, deux savons",
            "items": [{"name": "Gaze pièce", "quantity": 1}, {"name": "Produit inventé", "quantity": 4}],
            "unsure": [{"said": "savons", "quantity": 2, "candidates": ["Savon liquide", "Savon de Marseille", "Inconnu"]}],
        })
        result = parse_ai_response(raw, CATALOG)
        self.assertEqual(names(result["matches"]), [("Gaze pièce", 1)])
        self.assertEqual(len(result["suggestions"]), 1)
        self.assertEqual(result["suggestions"][0]["qty"], 2)
        self.assertEqual(
            sorted(item["name"] for item in result["suggestions"][0]["products"]),
            ["Savon de Marseille", "Savon liquide"],
        )

    def test_unreadable_answer_falls_back(self):
        self.assertIsNone(parse_ai_response("pas du json", CATALOG))
        self.assertIsNotNone(parse_ai_response("```json\n{\"items\": []}\n```", CATALOG))

    def test_repeated_transcription_is_collapsed(self):
        self.assertEqual(collapse_repetitions("Gas, gas. Gas, gas. Gas, gas."), "Gas, gas.")

    def test_merge_keeps_each_product_once(self):
        model = parse_ai_response(json.dumps({"items": [{"name": "Gaze pièce", "quantity": 2}]}), CATALOG)
        fuzzy = analyze_text("gaze pièce et savon", CATALOG)
        merged = merge_analyses(model, fuzzy)
        self.assertEqual(names(merged["matches"]), [("Gaze pièce", 2)])
        self.assertEqual(len(merged["suggestions"]), 1)

    def test_slightly_shortened_ai_product_name_still_resolves_when_unique(self):
        raw = json.dumps({
            "transcription": "eau",
            "items": [{"name": "Eau pour préparation injectable", "quantity": 1}],
            "unsure": [],
        })
        result = parse_ai_response(raw, CATALOG)
        self.assertEqual(
            names(result["matches"]),
            [("Eau pour préparation injectable - XXI- INSULINES ET AUTRES", 1)],
        )


if __name__ == "__main__":
    unittest.main()
