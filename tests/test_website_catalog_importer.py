"""Tests unitaires et d'intégration pour l'import de catalogue depuis un site web externe."""

from __future__ import annotations

import io
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

import httpx
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import data_migration as mig  # noqa: E402
import ecommerce_media  # noqa: E402
import website_catalog_importer as wci  # noqa: E402
from fake_mongo import FakeCollection, FakeDatabase, _MISSING, _get, matches  # noqa: E402
from services.import_service import ImportService  # noqa: E402


class _DistinctFakeCollection(FakeCollection):
    async def find_one(self, query, projection=None, sort=None):
        if not sort:
            return await super().find_one(query, projection)
        cursor = self.find(query, projection)
        for field, direction in sort:
            cursor = cursor.sort(field, direction)
        rows = await cursor.to_list(1)
        return rows[0] if rows else None

    async def distinct(self, field, query=None):
        seen = []
        for doc in self.docs:
            if query and not matches(doc, query):
                continue
            val = _get(doc, field)
            if val is _MISSING:
                continue
            items = val if isinstance(val, list) else [val]
            for item in items:
                if item not in seen:
                    seen.append(item)
        return seen


class _DistinctFakeDatabase(FakeDatabase):
    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return self._collections.setdefault(name, _DistinctFakeCollection())


def make_png(color=(30, 120, 200), size=(640, 480)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class SsrfProtectionTests(unittest.TestCase):
    def test_rejects_local_private_and_unsafe_urls(self):
        bad_urls = [
            "",
            "file:///etc/passwd",
            "ftp://example.com/products",
            "http://localhost/products.json",
            "http://127.0.0.1/products.json",
            "http://169.254.169.254/latest/meta-data",
            "http://10.0.0.1/admin",
            "http://192.168.1.10/api",
            "https://user:pass@example.com/shop",
            "https://example.com:8080/shop",
        ]
        for url in bad_urls:
            with self.subTest(url=url):
                with self.assertRaises(wci.WebsiteImportError):
                    wci.validate_public_url(url, resolve_dns=False)

    def test_dns_check_rejects_private_resolved_ip(self):
        fake_addrinfo = [(2, 1, 6, "", ("127.0.0.1", 0))]
        with mock.patch("website_catalog_importer.socket.getaddrinfo", return_value=fake_addrinfo):
            with self.assertRaises(wci.WebsiteImportError):
                wci.validate_public_url("https://evil.example.com", resolve_dns=True)

    def test_normalizes_valid_domain_url(self):
        self.assertEqual(
            wci.validate_public_url("maboutique.example", resolve_dns=False),
            "https://maboutique.example",
        )


class WebsiteExtractorTests(unittest.IsolatedAsyncioTestCase):
    async def test_redirect_to_private_ip_is_blocked(self):
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(302, headers={"Location": "http://127.0.0.1/secret"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with self.assertRaises(wci.WebsiteImportError):
                await wci._safe_fetch(client, "https://public.example/start", resolve_dns=False)

    async def test_shopify_extracts_3_options_variants_gallery_and_collections(self):
        shopify_products = {
            "products": [
                {
                    "title": "Robe Wax Premium",
                    "handle": "robe-wax-premium",
                    "product_type": "Vêtements",
                    "body_html": "<p>Robe en <strong>coton</strong> wax.</p>",
                    "options": [
                        {"name": "Taille"},
                        {"name": "Couleur"},
                        {"name": "Coupe"},
                    ],
                    "images": [
                        {"id": 101, "src": "https://cdn.shop.example/robe-1.png"},
                        {"id": 102, "src": "https://cdn.shop.example/robe-2.png"},
                    ],
                    "variants": [
                        {
                            "title": "M / Bleu / Droite",
                            "option1": "M",
                            "option2": "Bleu",
                            "option3": "Droite",
                            "price": "25000",
                            "compare_at_price": "30000",
                            "grams": 450,
                            "sku": "RW-M-B",
                            "barcode": "3700000000011",
                            "available": True,
                            "image_id": 101,
                        },
                        {
                            "title": "L / Rouge / Cintrée",
                            "option1": "L",
                            "option2": "Rouge",
                            "option3": "Cintrée",
                            "price": "26000",
                            "compare_at_price": "26000",
                            "grams": 500,
                            "sku": "RW-L-R",
                            "barcode": "3700000000028",
                            "available": False,
                            "image_id": 102,
                        },
                    ],
                }
            ]
        }
        shopify_collections = {
            "collections": [
                {
                    "title": "Nouvelle collection",
                    "handle": "nouvelle-collection",
                    "description": "<p>Sélection de saison</p>",
                    "image": {"src": "https://cdn.shop.example/col-1.png"},
                }
            ]
        }

        def handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if path == "/products.json":
                return httpx.Response(200, json=shopify_products)
            if path == "/collections.json":
                return httpx.Response(200, json=shopify_collections)
            if path == "/collections/nouvelle-collection/products.json":
                return httpx.Response(200, json={"products": [{"handle": "robe-wax-premium"}]})
            return httpx.Response(404)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await wci.extract_website_catalog(
                "https://shop.example",
                default_in_stock_qty=5,
                default_out_of_stock_qty=0,
                client=client,
                resolve_dns=False,
            )

        self.assertEqual(res["platform"], "shopify")
        self.assertEqual(len(res["products_rows"]), 2)
        first, second = res["products_rows"]
        self.assertEqual(first["category_name"], "Vêtements")
        self.assertEqual(first["compare_at_price"], 30000.0)
        self.assertEqual(first["weight_kg"], 0.45)
        self.assertEqual(first["quantity"], 5)
        self.assertEqual(first["option3_name"], "Coupe")
        self.assertEqual(first["option3_value"], "Droite")
        self.assertEqual(first["variant_image_url"], "https://cdn.shop.example/robe-1.png")
        self.assertEqual(second["compare_at_price"], "")
        self.assertEqual(second["quantity"], 0)
        self.assertEqual(second["variant_image_url"], "https://cdn.shop.example/robe-2.png")
        self.assertEqual(len(res["collections"]), 1)
        self.assertEqual(res["collections"][0]["product_handles"], ["robe-wax-premium"])

    async def test_woocommerce_scales_minor_units_and_collects_extra_categories(self):
        woo_products = [
            {
                "id": 7,
                "name": "Café Touba &amp; Épices",
                "slug": "cafe-touba",
                "description": "<p>Torréfié localement.</p>",
                "sku": "CT-250",
                "is_in_stock": True,
                "prices": {
                    "price": "350000",
                    "regular_price": "420000",
                    "sale_price": "350000",
                    "currency_minor_unit": 2,
                },
                "categories": [
                    {"name": "Boissons", "slug": "boissons"},
                    {"name": "Meilleures ventes", "slug": "meilleures-ventes"},
                ],
                "images": [
                    {"src": "https://woo.example/cafe-1.png"},
                    {"src": "https://woo.example/cafe-2.png"},
                ],
                "attributes": [{"name": "Format", "has_variations": True}],
                "variations": [
                    {"id": 71, "attributes": [{"name": "Format", "value": "250g"}]},
                    {"id": 72, "attributes": [{"name": "Format", "value": "500g"}]},
                ],
            }
        ]

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/wp-json/wc/store/v1/products":
                return httpx.Response(200, json=woo_products)
            return httpx.Response(404)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await wci.extract_website_catalog(
                "https://woo.example",
                default_in_stock_qty=3,
                client=client,
                resolve_dns=False,
            )

        self.assertEqual(res["platform"], "woocommerce")
        self.assertEqual(len(res["products_rows"]), 2)
        row = res["products_rows"][0]
        self.assertEqual(row["name"], "Café Touba & Épices")
        self.assertEqual(row["selling_price"], 3500.0)
        self.assertEqual(row["compare_at_price"], 4200.0)
        self.assertEqual(row["category_name"], "Boissons")
        self.assertEqual(row["collections"], "Meilleures ventes")
        self.assertEqual(row["sku"], "CT-250-71")
        self.assertEqual(len(res["collections"]), 1)
        self.assertEqual(res["collections"][0]["slug"], "meilleures-ventes")

    async def test_sitemap_jsonld_product_group_and_opengraph_fallback(self):
        sitemap_index = b"""<?xml version="1.0" encoding="UTF-8"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://custom.example/products-sitemap.xml</loc></sitemap>
        </sitemapindex>"""
        child_sitemap = b"""<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://custom.example/products/tshirt</loc></url>
          <url><loc>https://custom.example/products/sac</loc></url>
          <url><loc>https://custom.example/products/bougie</loc></url>
        </urlset>"""
        tshirt_html = json.dumps({
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"name": "Accueil"},
                        {"name": "Mode"},
                        {"name": "T-shirts"},
                        {"name": "T-shirt coton"},
                    ],
                },
                {
                    "@type": "ProductGroup",
                    "name": "T-shirt coton",
                    "description": "Coton bio",
                    "image": ["https://custom.example/t-base.png"],
                    "variesBy": ["https://schema.org/color", "https://schema.org/size"],
                    "hasVariant": [
                        {
                            "@type": "Product",
                            "color": "Noir",
                            "size": "M",
                            "sku": "TS-N-M",
                            "image": "https://custom.example/t-noir.png",
                            "offers": {"price": "12000", "availability": "https://schema.org/InStock"},
                        },
                        {
                            "@type": "Product",
                            "color": "Blanc",
                            "size": "L",
                            "sku": "TS-B-L",
                            "offers": {"price": "12000", "availability": "https://schema.org/OutOfStock"},
                        },
                    ],
                },
            ],
        })
        sac_html = json.dumps({
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Sac cuir",
            "sku": "SAC-1",
            "image": ["https://custom.example/sac.png"],
            "offers": {"price": "45000", "availability": "https://schema.org/InStock"},
        })
        pages = {
            "/products/tshirt": f'<html><head><script type="application/ld+json">{tshirt_html}</script></head></html>'.encode(),
            "/products/sac": f'<html><head><script type="application/ld+json">{sac_html}</script></head></html>'.encode(),
            "/products/bougie": (
                b'<html><head>'
                b'<meta property="og:title" content="Bougie vanille" />'
                b'<meta property="product:price:amount" content="8500" />'
                b'<meta property="og:image" content="https://custom.example/bougie.png" />'
                b'</head></html>'
            ),
            "/": b"<html><body>Bienvenue</body></html>",
        }

        def handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if path == "/robots.txt":
                return httpx.Response(200, text="Sitemap: https://custom.example/sitemap_index.xml\n")
            if path == "/sitemap_index.xml":
                return httpx.Response(200, content=sitemap_index, headers={"content-type": "application/xml"})
            if path == "/products-sitemap.xml":
                return httpx.Response(200, content=child_sitemap, headers={"content-type": "application/xml"})
            if path in pages:
                return httpx.Response(200, content=pages[path], headers={"content-type": "text/html"})
            return httpx.Response(404)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await wci.extract_website_catalog(
                "https://custom.example",
                default_in_stock_qty=2,
                default_out_of_stock_qty=0,
                client=client,
                resolve_dns=False,
            )

        self.assertEqual(res["platform"], "structured_html")
        names = {r["name"] for r in res["products_rows"]}
        self.assertEqual(names, {"T-shirt coton", "Sac cuir", "Bougie vanille"})
        ts_rows = [r for r in res["products_rows"] if r["name"] == "T-shirt coton"]
        self.assertEqual(len(ts_rows), 2)
        self.assertEqual(ts_rows[0]["category_name"], "Mode")
        self.assertEqual(ts_rows[0]["subcategory"], "T-shirts")
        self.assertEqual(ts_rows[0]["quantity"], 2)
        self.assertEqual(ts_rows[1]["quantity"], 0)

    async def test_antibot_403_raises_blocked_error(self):
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path in ("/products.json", "/wp-json/wc/store/v1/products"):
                return httpx.Response(404)
            return httpx.Response(403, content=b"<html>Verify you are human cf-browser-verification</html>")

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with self.assertRaises(wci.WebsiteImportBlockedError) as ctx:
                await wci.extract_website_catalog("https://protected.example", client=client, resolve_dns=False)
        self.assertIn("CSV ou Excel", str(ctx.exception))


class EndToEndWebsiteImportTests(unittest.IsolatedAsyncioTestCase):
    async def test_import_repatriates_webp_creates_categories_collections_preserves_stock_and_undoes(self):
        db = _DistinctFakeDatabase()
        import_service = ImportService(db)
        media_lib = ecommerce_media.EcommerceMediaLibrary(db, base_url=lambda: "https://app.stockman.pro")
        account_id = "acc_1"
        owner_id = "owner_1"
        store_id = "store_1"
        site_slug = "ma-boutique"

        existing_collections = [
            {
                "id": "col_existing",
                "title": "Sélection",
                "slug": "selection",
                "product_ids": ["existing_prod"],
                "category_ids": [],
                "sort_order": 0,
                "enabled": True,
                "template": "default",
            }
        ]
        await db.business_accounts.insert_one({
            "account_id": account_id,
            "owner_user_id": owner_id,
            "ecommerce_slug": site_slug,
            "ecommerce_collections": existing_collections,
        })

        png1 = make_png((200, 30, 30))
        png2 = make_png((30, 160, 80))
        png_col = make_png((240, 190, 20))

        def img_handler(request: httpx.Request) -> httpx.Response:
            data = {
                "/img1.png": png1,
                "/img2.png": png2,
                "/col.png": png_col,
            }.get(request.url.path)
            if data:
                return httpx.Response(200, content=data, headers={"content-type": "image/png"})
            return httpx.Response(404)

        mock_client = httpx.AsyncClient(transport=httpx.MockTransport(img_handler))
        columns = [
            "handle", "name", "category_name", "subcategory", "collections", "description",
            "selling_price", "compare_at_price", "quantity", "sku", "barcode", "weight_kg",
            "image_url", "gallery_urls", "variant_image_url",
            "option1_name", "option1_value", "option2_name", "option2_value", "option3_name", "option3_value",
            "variant_name", "unit", "online_status",
        ]
        rows = [
            {
                "handle": "veste-indigo",
                "name": "Veste Indigo",
                "category_name": "Prêt-à-porter",
                "subcategory": "Vestes",
                "collections": "",
                "description": "Veste artisanale",
                "selling_price": 35000,
                "compare_at_price": 42000,
                "quantity": 4,
                "sku": "VI-M-B-C",
                "barcode": "3700000010010",
                "weight_kg": 0.65,
                "image_url": "https://cdn.example/img1.png",
                "gallery_urls": "https://cdn.example/img1.png|https://cdn.example/img2.png",
                "variant_image_url": "https://cdn.example/img1.png",
                "option1_name": "Taille",
                "option1_value": "M",
                "option2_name": "Couleur",
                "option2_value": "Indigo",
                "option3_name": "Finition",
                "option3_value": "Classique",
                "variant_name": "M / Indigo / Classique",
                "unit": "pièce",
                "online_status": "online",
            },
            {
                "handle": "veste-indigo",
                "name": "Veste Indigo",
                "category_name": "Prêt-à-porter",
                "subcategory": "Vestes",
                "collections": "",
                "description": "Veste artisanale",
                "selling_price": 36000,
                "compare_at_price": 42000,
                "quantity": 2,
                "sku": "VI-L-V-D",
                "barcode": "3700000010027",
                "weight_kg": 0.7,
                "image_url": "https://cdn.example/img1.png",
                "gallery_urls": "https://cdn.example/img1.png|https://cdn.example/img2.png",
                "variant_image_url": "https://cdn.example/img2.png",
                "option1_name": "Taille",
                "option1_value": "L",
                "option2_name": "Couleur",
                "option2_value": "Vert",
                "option3_name": "Finition",
                "option3_value": "Doublée",
                "variant_name": "L / Vert / Doublée",
                "unit": "pièce",
                "online_status": "online",
            },
        ]
        table = {
            "name": "Catalogue test",
            "columns": columns,
            "rows": rows,
            "detected_source": "website_shopify",
            "duplicate_mode": "skip",
            "preserve_stock_on_update": True,
            "preset": {
                "kind": "products",
                "mapping": {c: c for c in columns},
                "confidence": 1.0,
                "method": "website",
            },
        }
        metadata = {
            "website_source_url": "https://shop.example",
            "website_platform": "shopify",
            "website_collections": [
                {
                    "title": "Hiver",
                    "slug": "hiver",
                    "description": "Pièces chaudes",
                    "image_url": "https://cdn.example/col.png",
                    "product_handles": ["veste-indigo"],
                }
            ],
            "repatriate_images": True,
            "create_collections": True,
        }

        summary = await mig.create_draft(db, owner_id, store_id, owner_id, "Shopify (shop.example)", [table], metadata=metadata)
        self.assertEqual(summary["website_platform"], "shopify")
        self.assertEqual(summary["website_collections_count"], 1)
        draft = await mig.get_draft(db, summary["draft_id"], owner_id)

        orig_repatriate = wci.repatriate_product_images

        async def patched_repatriate(*args, **kwargs):
            kwargs.setdefault("client", mock_client)
            kwargs.setdefault("resolve_dns", False)
            return await orig_repatriate(*args, **kwargs)

        try:
            with mock.patch("website_catalog_importer.repatriate_product_images", side_effect=patched_repatriate):
                report = await mig.run_import(
                    db, draft, owner_id, import_service,
                    media_library=media_lib, account_id=account_id, site_slug=site_slug,
                )
        finally:
            await mock_client.aclose()

        self.assertEqual(report["products_created"], 1)
        self.assertEqual(report["categories_created"], 1)
        self.assertEqual(report["collections_created"], 1)
        self.assertEqual(report["images_repatriated"], 3)

        # Les photos produits ne polluent pas la bibliothèque de bannières du site
        self.assertEqual(await media_lib.count(account_id, site_slug), 0)
        self.assertEqual(await media_lib.list(account_id, site_slug, in_use=set()), [])

        created = await db.products.find_one({"user_id": owner_id, "name": "Veste Indigo"}, {"_id": 0})
        self.assertIsNotNone(created)
        self.assertEqual(len(created["options"]), 3)
        self.assertEqual(len(created["variants"]), 2)
        self.assertEqual(created["variants"][0]["image_index"], 0)
        self.assertEqual(created["variants"][1]["image_index"], 1)
        self.assertEqual(len(created["images"]), 2)
        self.assertTrue(all("/api/public/ecommerce/media/med_" in u and u.endswith(".webp") for u in created["images"]))
        self.assertEqual(created["compare_at_price"], 42000.0)
        self.assertEqual(created["weight_kg"], 0.65)
        self.assertEqual(created["subcategory"], "Vestes")
        self.assertEqual(created["online_status"], "online")

        # Deuxième import avec duplicate_mode=update + preserve_stock_on_update=True :
        # les prix changent mais les quantités produit et variantes restent intactes.
        await db.products.update_one(
            {"product_id": created["product_id"]},
            {"$set": {"quantity": 25.0, "variants.0.quantity": 15.0, "variants.1.quantity": 10.0}},
        )
        rows_v2 = [dict(r, selling_price=38000 if i == 0 else 39000, quantity=1) for i, r in enumerate(rows)]
        table_v2 = dict(table, rows=rows_v2, duplicate_mode="update", preserve_stock_on_update=True)
        meta_v2 = dict(metadata, website_collections=[], repatriate_images=False, create_collections=False)
        sum2 = await mig.create_draft(db, owner_id, store_id, owner_id, "Shopify v2", [table_v2], metadata=meta_v2)
        draft2 = await mig.get_draft(db, sum2["draft_id"], owner_id)
        report2 = await mig.run_import(db, draft2, owner_id, import_service)
        self.assertEqual(report2["products_updated"], 1)

        after_update = await db.products.find_one({"product_id": created["product_id"]}, {"_id": 0})
        self.assertEqual(after_update["selling_price"], 38000.0)
        self.assertEqual(after_update["quantity"], 25.0)
        self.assertEqual(after_update["variants"][0]["quantity"], 15.0)
        self.assertEqual(after_update["variants"][1]["quantity"], 10.0)

        # Annulation du premier lot : retire le produit créé et restaure ecommerce_collections
        acc_after = await db.business_accounts.find_one({"account_id": account_id}, {"_id": 0})
        self.assertEqual(len(acc_after["ecommerce_collections"]), 2)
        hiver_col = next(c for c in acc_after["ecommerce_collections"] if c["slug"] == "hiver")
        self.assertIn("/api/public/ecommerce/media/med_", hiver_col["image_url"])

        undo_res = await mig.undo_batch(db, report["batch_id"], owner_id)
        self.assertEqual(undo_res["products_removed"], 1)
        self.assertTrue(undo_res["collections_restored"])
        acc_restored = await db.business_accounts.find_one({"account_id": account_id}, {"_id": 0})
        self.assertEqual([c["slug"] for c in acc_restored["ecommerce_collections"]], ["selection"])


class SignupWebsiteOnboardingTests(unittest.IsolatedAsyncioTestCase):
    def _import_server(self):
        import os

        os.environ.setdefault("USE_MOCK_DB", "true")
        os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
        import server

        return server

    async def test_models_keep_honeypot_website_distinct_from_existing_website(self):
        server = self._import_server()
        u = server.UserCreate(
            email="test@example.com",
            password="Password123!",
            name="Awa",
            website="",
            has_existing_website=True,
            existing_website_url="https://maboutique.example",
        )
        self.assertEqual(u.website, "")
        self.assertTrue(u.has_existing_website)
        self.assertEqual(u.existing_website_url, "https://maboutique.example")

        s = server.SocialProfileCompletionUpdate(
            country_code="SN",
            phone="+221770000000",
            business_type="vetements",
            has_existing_website=True,
            existing_website_url="https://maboutique.example",
        )
        self.assertTrue(s.has_existing_website)
        self.assertEqual(s.existing_website_url, "https://maboutique.example")

    async def test_signup_schedules_background_job_handles_bad_url_and_skips_non_commerce(self):
        server = self._import_server()
        fake_db = _DistinctFakeDatabase()
        await fake_db.business_accounts.insert_one({
            "account_id": "acct_u1",
            "owner_user_id": "u1",
            "ecommerce_slug": "boutique-u1",
        })

        async def noop_job(*_args, **_kwargs):
            return None

        with mock.patch.object(server, "db", fake_db), \
                mock.patch.object(server, "_run_website_import_job", side_effect=noop_job) as run_mock, \
                mock.patch.object(server.website_catalog_importer, "validate_public_url", return_value="https://shop.example"):
            # Fournisseur / restaurant -> ignorés
            self.assertIsNone(await server._maybe_schedule_signup_website_import(
                "u1", "st1", "u1", "https://shop.example", role="supplier", business_type="epicerie",
            ))
            self.assertIsNone(await server._maybe_schedule_signup_website_import(
                "u1", "st1", "u1", "https://shop.example", role="shopkeeper", business_type="restaurant",
            ))
            self.assertIsNone(await server._maybe_schedule_signup_website_import(
                "u1", "st1", "u1", "   ", role="shopkeeper", business_type="vetements",
            ))
            self.assertEqual(run_mock.call_count, 0)

            # Commerce valide -> crée le job running + mémorise last_imported_website_url
            job_id = await server._maybe_schedule_signup_website_import(
                "u1", "st1", "u1", "https://shop.example", role="shopkeeper", business_type="vetements",
            )
            self.assertTrue(job_id and job_id.startswith("wimp_"))
            await server.asyncio.sleep(0)
            self.assertEqual(run_mock.call_count, 1)
            job_doc = await fake_db.website_import_jobs.find_one({"job_id": job_id}, {"_id": 0})
            self.assertEqual(job_doc["status"], "running")
            self.assertEqual(job_doc["source"], "signup")
            self.assertFalse(job_doc["dismissed"])
            acc = await fake_db.business_accounts.find_one({"account_id": "acct_u1"}, {"_id": 0})
            self.assertEqual(acc["last_imported_website_url"], "https://shop.example")

        # URL privée / invalide -> ne lève jamais d'exception, crée un job failed
        with mock.patch.object(server, "db", fake_db):
            bad_job_id = await server._maybe_schedule_signup_website_import(
                "u1", "st1", "u1", "http://127.0.0.1/admin", role="shopkeeper", business_type="vetements",
            )
            self.assertTrue(bad_job_id)
            bad_doc = await fake_db.website_import_jobs.find_one({"job_id": bad_job_id}, {"_id": 0})
            self.assertEqual(bad_doc["status"], "failed")
            self.assertEqual(bad_doc["source"], "signup")
            self.assertFalse(bad_doc["dismissed"])

    async def test_latest_job_refreshes_draft_autodismisses_expired_and_dismisses(self):
        from datetime import datetime, timezone

        server = self._import_server()
        fake_db = _DistinctFakeDatabase()
        now = datetime.now(timezone.utc)
        user = server.User(
            user_id="u1",
            email="u1@example.com",
            name="Awa",
            role="shopkeeper",
            active_store_id="st1",
            store_ids=["st1"],
            created_at=now,
        )
        columns = ["name", "selling_price"]
        summary = await mig.create_draft(
            fake_db, "u1", "st1", "u1", "Shopify (shop.example)",
            [{
                "name": "Catalogue",
                "columns": columns,
                "rows": [{"name": "Robe", "selling_price": 15000}],
                "preset": {"kind": "products", "mapping": {"name": "name", "selling_price": "selling_price"}, "confidence": 1.0, "method": "website"},
            }],
            metadata={"website_source_url": "https://shop.example", "website_platform": "shopify"},
        )
        await fake_db.website_import_jobs.insert_one({
            "job_id": "wimp_ready",
            "owner_id": "u1",
            "store_id": "st1",
            "source": "signup",
            "dismissed": False,
            "status": "completed",
            "draft": summary,
            "created_at": now,
            "updated_at": now,
        })

        with mock.patch.object(server, "db", fake_db):
            res = await server.get_latest_website_import_job(user=user)
            self.assertIsNotNone(res["job"])
            self.assertEqual(res["job"]["job_id"], "wimp_ready")
            self.assertEqual(res["job"]["draft"]["draft_id"], summary["draft_id"])

            # Si le brouillon est supprimé (import confirmé), /latest masque automatiquement la bannière
            await fake_db.migration_drafts.delete_one({"draft_id": summary["draft_id"]})
            res_after = await server.get_latest_website_import_job(user=user)
            self.assertIsNone(res_after["job"])
            stored = await fake_db.website_import_jobs.find_one({"job_id": "wimp_ready"}, {"_id": 0})
            self.assertTrue(stored["dismissed"])

            # Dismiss explicite
            await fake_db.website_import_jobs.insert_one({
                "job_id": "wimp_run",
                "owner_id": "u1",
                "store_id": "st1",
                "source": "signup",
                "dismissed": False,
                "status": "running",
                "created_at": now,
                "updated_at": now,
            })
            await server.dismiss_website_import_job("wimp_run", user=user)
            self.assertIsNone((await server.get_latest_website_import_job(user=user))["job"])

    async def test_website_table_blocks_kind_switch_to_customers_and_protects_mapping(self):
        fake_db = _DistinctFakeDatabase()
        cols = ["handle", "name", "selling_price", "quantity", "image_url"]
        draft = {
            "draft_id": "mig_web_guard",
            "owner_id": "u1",
            "store_id": "st1",
            "website_source_url": "https://shop.example",
            "tables": [{
                "index": 0,
                "name": "Catalogue shop.example",
                "columns": cols,
                "rows": [{"handle": "p1", "name": "Body bébé", "selling_price": 10, "quantity": 1, "image_url": ""}],
                "kind": "products",
                "mapping": {c: c for c in cols},
                "method": "website",
                "detected_source": "website_woocommerce",
                "duplicate_mode": "skip",
                "preserve_stock_on_update": False,
                "import_negative_debt_as_credit": False,
            }],
        }
        await fake_db.migration_drafts.insert_one(draft)

        # Basculer vers clients ou dépenses doit être refusé
        for forbidden in ("customers", "expenses", "sales", "suppliers"):
            with self.assertRaises(ValueError):
                await mig.change_table_kind(fake_db, draft, 0, forbidden)

        # Modifier le mapping manuellement ne doit rien casser
        summary_after_map = await mig.change_table_mapping(fake_db, draft, 0, {"name": "quantity"})
        self.assertEqual(summary_after_map["mapping"], {c: c for c in cols})

        # Rétablir en produits (même après une ancienne bascule) restaure mapping 1:1 et method='website'
        draft["tables"][0]["kind"] = "customers"
        draft["tables"][0]["mapping"] = {"name": "name"}
        restored = await mig.change_table_kind(fake_db, draft, 0, "products")
        self.assertEqual(restored["kind"], "products")
        self.assertEqual(restored["method"], "website")
        self.assertEqual(restored["mapping"], {c: c for c in cols})

    def test_sitemap_accepts_www_variant_and_semantic_html_fallback(self):
        urls = [
            "https://www.boutique.example/product/101",
            "https://www.boutique.example/contact",
            "https://autre-site.example/product/999",
        ]
        candidates = wci._filter_candidate_urls(urls, "https://boutique.example", 20)
        self.assertEqual(candidates, ["https://www.boutique.example/product/101"])

        html_in_stock = b"""
        <html><head><meta property="og:title" content="Casque Studio - Ma Boutique"></head>
        <body>
          <div class="gallery">
            <img class="thumbnail-image" data-image="/uploads/casque-1.jpg" src="/uploads/casque-1.jpg">
            <img class="thumbnail-image" data-image="/uploads/casque-2.jpg" src="/uploads/casque-2.jpg">
          </div>
          <h1 class="product-title-detail">Casque Studio Pro</h1>
          <span class="old-price">55 000 FCFA</span>
          <p class="product-price-detail">45 000 FCFA</p>
          <div class="product-description-detail"><h3>Description</h3><p>Audio haute fid\xc3\xa9lit\xc3\xa9.</p></div>
          <span class="meta-value-detail stock-status in-stock">En Stock (3 unit\xc3\xa9s)</span>
        </body></html>
        """
        rows = wci.parse_product_from_html(
            "https://www.boutique.example/product/101",
            html_in_stock,
            default_in_stock_qty=1.0,
            default_out_of_stock_qty=0.0,
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["name"], "Casque Studio Pro")
        self.assertEqual(row["selling_price"], 45000.0)
        self.assertEqual(row["compare_at_price"], 55000.0)
        self.assertEqual(row["quantity"], 3.0)
        self.assertEqual(row["image_url"], "https://www.boutique.example/uploads/casque-1.jpg")
        self.assertEqual(len(row["gallery_urls"].split("|")), 2)
        self.assertIn("Audio haute fidélité.", row["description"])

        html_oos = html_in_stock.replace(
            b"stock-status in-stock\">En Stock (3 unit\xc3\xa9s)",
            b"stock-status out-of-stock\">Rupture de stock",
        )
        rows_oos = wci.parse_product_from_html(
            "https://www.boutique.example/product/102",
            html_oos,
            default_in_stock_qty=5.0,
            default_out_of_stock_qty=0.0,
        )
        self.assertEqual(len(rows_oos), 1)
        self.assertEqual(rows_oos[0]["quantity"], 0.0)


if __name__ == "__main__":
    unittest.main()
