import asyncio
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_sale  # noqa: E402
import product_variants  # noqa: E402
from ecommerce_catalog import PublicCatalog  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402
from product_variants import VariantError  # noqa: E402


def run(coro):
    return asyncio.run(coro)


OPTIONS = [
    {"name": "Taille", "values": ["S", "M"]},
    {"name": "Couleur", "values": ["Rouge", "Bleu"]},
]


def variant(variant_id, values, quantity, price=None, sku=None, image_index=None):
    return {
        "variant_id": variant_id,
        "name": " / ".join(values),
        "option_values": values,
        "quantity": quantity,
        "selling_price": price,
        "sku": sku,
        "image_index": image_index,
        "is_active": True,
    }


class NormalizeTests(unittest.TestCase):
    def test_options_variants_gallery_and_derived_totals(self):
        payload = product_variants.normalize_product_commerce({
            "name": "T-shirt",
            "selling_price": 0,
            "quantity": 999,
            "image": "https://cdn.example.org/a.jpg",
            "images": ["https://cdn.example.org/a.jpg", "https://cdn.example.org/b.jpg"],
            "options": OPTIONS,
            "variants": [
                variant("var_1", ["M", "Rouge"], 3, 5000, "TS-M-R", 1),
                variant("var_2", ["S", "Bleu"], 2, 4500, "TS-S-B"),
            ],
        })
        self.assertTrue(payload["has_variants"])
        self.assertEqual(payload["quantity"], 5)
        # Prix d'appel : le plus petit prix de variante, aucun prix inventé.
        self.assertEqual(payload["selling_price"], 4500)
        self.assertEqual(payload["image"], "https://cdn.example.org/a.jpg")
        self.assertEqual(payload["image_count"], 2)
        self.assertEqual(payload["variants"][0]["name"], "M / Rouge")

    def test_legacy_flat_variant_and_single_image_stay_valid(self):
        payload = product_variants.normalize_product_commerce({
            "name": "Sac",
            "selling_price": 10000,
            "quantity": 7,
            "image": "https://cdn.example.org/sac.jpg",
            "variants": [{"variant_id": "var_old", "name": "Grand modèle", "quantity": 7, "is_active": True}],
        })
        self.assertEqual(payload["options"], [])
        self.assertEqual(payload["images"], ["https://cdn.example.org/sac.jpg"])
        self.assertEqual(payload["variants"][0]["name"], "Grand modèle")
        self.assertEqual(payload["selling_price"], 10000)

    def test_simple_product_is_unchanged(self):
        payload = product_variants.normalize_product_commerce({
            "name": "Riz", "selling_price": 18000, "quantity": 4, "image": None, "variants": [],
        })
        self.assertFalse(payload["has_variants"])
        self.assertEqual((payload["quantity"], payload["images"], payload["image"]), (4, [], None))

    def test_invalid_combinations_are_refused(self):
        cases = [
            # Valeur hors des options déclarées.
            {"options": OPTIONS, "variants": [variant("var_1", ["XL", "Rouge"], 1, 100)]},
            # Combinaison en double.
            {"options": OPTIONS, "variants": [variant("var_1", ["M", "Rouge"], 1, 100),
                                              variant("var_2", ["m", "rouge"], 1, 100)]},
            # SKU en double dans le produit.
            {"options": OPTIONS, "variants": [variant("var_1", ["M", "Rouge"], 1, 100, "X"),
                                              variant("var_2", ["S", "Bleu"], 1, 100, "x")]},
            # Stock négatif.
            {"options": OPTIONS, "variants": [variant("var_1", ["M", "Rouge"], -1, 100)]},
            # Plus de trois options.
            {"options": OPTIONS + [{"name": "Matière", "values": ["Coton"]},
                                   {"name": "Style", "values": ["Uni"]}],
             "variants": [variant("var_1", ["M", "Rouge", "Coton", "Uni"], 1, 100)]},
            # Galerie trop grande.
            {"images": [f"https://cdn.example.org/{index}.jpg" for index in range(11)], "variants": []},
            # Photo illisible.
            {"images": ["pas-une-photo"], "variants": []},
        ]
        for case in cases:
            with self.assertRaises(VariantError, msg=str(case)):
                product_variants.normalize_product_commerce({"name": "Produit", "selling_price": 100, **case})

    def test_variant_photo_removed_from_gallery_falls_back(self):
        payload = product_variants.normalize_product_commerce({
            "name": "T-shirt", "selling_price": 5000,
            "images": ["https://cdn.example.org/a.jpg"],
            "options": OPTIONS,
            "variants": [variant("var_1", ["M", "Rouge"], 1, 5000, image_index=4)],
        })
        self.assertIsNone(payload["variants"][0]["image_index"])

    def test_summary_and_platform_aggregates(self):
        products = [
            {"product_id": "p1", "name": "T-shirt", "min_stock": 2, "options": OPTIONS, "image_count": 3,
             "variants": [variant("var_1", ["M", "Rouge"], 0), variant("var_2", ["S", "Bleu"], 1)]},
            {"product_id": "p2", "name": "Riz", "variants": []},
        ]
        summary = product_variants.variant_summary(products)
        self.assertEqual((summary["products_with_variants"], summary["variants_total"],
                          summary["variants_out_of_stock"]), (1, 2, 1))
        self.assertEqual([row["variant_name"] for row in summary["low_stock_variants"]],
                         ["M / Rouge", "S / Bleu"])
        aggregates = product_variants.platform_aggregates(products)
        self.assertEqual(aggregates, {
            "products_with_variants": 1, "products_with_options": 1,
            "products_with_gallery": 1, "variants_total": 2,
        })


class PublicCatalogVariantTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.catalog = PublicCatalog(self.db)
        run(self.db.products.insert_one({
            "product_id": "prod_tee", "name": "T-shirt", "user_id": "owner", "store_id": "store",
            "selling_price": 0, "quantity": 5, "unit": "pièce", "is_active": True,
            "updated_at": datetime(2026, 12, 18, tzinfo=timezone.utc),
            "image": "https://cdn.example.org/a.jpg",
            "images": ["https://cdn.example.org/a.jpg", "https://cdn.example.org/b.jpg"],
            "options": OPTIONS,
            "variants": [
                {**variant("var_1", ["M", "Rouge"], 3, 5000, "TS-M-R", 1), "purchase_price": 2000},
                {**variant("var_2", ["S", "Bleu"], 2, 4500, "TS-S-B")},
                {**variant("var_3", ["S", "Rouge"], 0, 4500)},
            ],
        }))

    def test_catalog_publishes_options_variants_and_gallery_without_internal_fields(self):
        result = run(self.catalog.list_products("owner", "store", True, "ma-boutique"))
        self.assertEqual(len(result["products"]), 1)
        product = result["products"][0]
        self.assertEqual(product["selling_price"], 4500)
        self.assertEqual(product["images"],
                         ["https://cdn.example.org/a.jpg", "https://cdn.example.org/b.jpg"])
        self.assertEqual([option["name"] for option in product["options"]], ["Taille", "Couleur"])
        self.assertEqual(len(product["variants"]), 3)
        first = product["variants"][0]
        self.assertEqual((first["name"], first["selling_price"], first["quantity"], first["image"]),
                         ("M / Rouge", 5000, 3, "https://cdn.example.org/b.jpg"))
        # Ni coût d'achat, ni SKU interne dans le catalogue public.
        self.assertNotIn("purchase_price", first)
        self.assertNotIn("sku", first)
        self.assertFalse(product["variants"][2]["available"])

    def test_hidden_stock_uses_the_same_cap_per_variant(self):
        result = run(self.catalog.list_products(
            "owner", "store", True, "ma-boutique", show_stock_quantity=False))
        quantities = [item["quantity"] for item in result["products"][0]["variants"]]
        self.assertEqual(quantities, [20, 20, 0])


class EcommerceSaleVariantTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.now = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)
        self.movements = []
        self.sales = []
        run(self.db.products.insert_one({
            "product_id": "p1", "user_id": "u1", "store_id": "s1", "name": "T-shirt",
            "quantity": 5, "selling_price": 4500, "options": OPTIONS,
            "variants": [variant("var_1", ["M", "Rouge"], 3, 5000), variant("var_2", ["S", "Bleu"], 2, 4500)],
        }))
        run(self.db.ecommerce_orders.insert_one({
            "order_id": "eord_1", "user_id": "u1", "store_id": "s1", "status": "ready",
            "items": [
                {"product_id": "p1", "variant_id": "var_1", "quantity": 2, "unit_price": 5000},
                {"product_id": "p1", "variant_id": "var_2", "quantity": 1, "unit_price": 4500},
            ],
        }))

    def order(self):
        return dict(self.db.ecommerce_orders.docs[0])

    def stocks(self):
        product = self.db.products.docs[0]
        return product["quantity"], {item["variant_id"]: item["quantity"] for item in product["variants"]}

    async def record_movement(self, product, quantity, before, after):
        self.movements.append((product.get("variant_id"), quantity, before, after))
        await self.db.stock_movements.insert_one({
            "source_type": "ecommerce_order", "source_id": "eord_1",
            "product_id": product["product_id"], "variant_id": product.get("variant_id"),
            "variant_name": product.get("variant_name"), "quantity": quantity,
            "previous_quantity": before, "new_quantity": after, "released_at": None,
        })

    async def record_sale(self, sale_id, order, lines):
        self.sales.append([(line["item"].get("variant_id"), line["quantity"]) for line in lines])
        await self.db.sales.insert_one({"sale_id": sale_id})

    def convert(self):
        return run(ecommerce_sale.convert(
            self.db, self.order(), owner_id="u1", store_id="s1",
            record_sale=self.record_sale, record_movement=self.record_movement,
            clock=lambda: self.now,
        ))

    def test_delivery_decrements_each_variant_and_the_total_once(self):
        done = self.convert()
        self.assertEqual(done["status"], "delivered")
        self.assertEqual(self.stocks(), (2, {"var_1": 1, "var_2": 1}))
        self.assertEqual(self.movements, [("var_1", 2, 3, 1), ("var_2", 1, 2, 1)])
        self.assertEqual(self.sales, [[("var_1", 2), ("var_2", 1)]])
        # Rejouer ne déstocke pas une seconde fois.
        self.convert()
        self.assertEqual(self.stocks(), (2, {"var_1": 1, "var_2": 1}))

    def test_insufficient_variant_stock_rolls_back_the_other_variant(self):
        run(self.db.products.update_one(
            {"product_id": "p1"},
            {"$set": {"variants": [variant("var_1", ["M", "Rouge"], 3, 5000),
                                   variant("var_2", ["S", "Bleu"], 0, 4500)], "quantity": 3}},
        ))
        with self.assertRaises(ecommerce_sale.SaleError) as refused:
            self.convert()
        self.assertIn("S / Bleu", refused.exception.message)
        self.assertEqual(self.stocks(), (3, {"var_1": 3, "var_2": 0}))
        self.assertEqual(self.db.stock_movements.docs, [])

    def test_reserve_then_release_restores_each_variant(self):
        reserved = run(ecommerce_sale.reserve(
            self.db, self.order(), owner_id="u1", store_id="s1",
            record_movement=self.record_movement, clock=lambda: self.now,
        ))
        self.assertTrue(reserved)
        self.assertEqual(self.stocks(), (2, {"var_1": 1, "var_2": 1}))

        async def record_return(product, quantity, before, after):
            self.movements.append(("retour", product.get("variant_id"), quantity, before, after))

        returned = run(ecommerce_sale.release(
            self.db, self.order(), owner_id="u1", store_id="s1",
            record_return=record_return, clock=lambda: self.now,
        ))
        self.assertEqual(returned, 2)
        self.assertEqual(self.stocks(), (5, {"var_1": 3, "var_2": 2}))


if __name__ == "__main__":
    unittest.main()
