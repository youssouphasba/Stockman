"""Import automatique d'un catalogue produits depuis un site web externe.

Cascade d'extraction :
1. Shopify (`/products.json` + `/collections.json` + produits par collection) ;
2. WooCommerce Store API (`/wp-json/wc/store/v1/products`) ;
3. Sitemap (`robots.txt` / `sitemap.xml` / `sitemap_index.xml`) + page soumise,
   analyse Schema.org JSON-LD (`Product`, `ProductGroup`, `BreadcrumbList`)
   et repli OpenGraph.

Protections strictes :
- validation anti-SSRF sur l'URL initiale ET sur chaque redirection manuelle ;
- aucun contournement anti-robot ni CAPTCHA : si le site bloque l'accès
  (403/429/page de vérification), une erreur claire propose l'import CSV/Excel ;
- rapatriement optionnel des photos vers la bibliothèque WebP permanente Stockman
  pour éviter tout lien cassé après un transfert de domaine.
"""

from __future__ import annotations

import asyncio
import html
import ipaddress
import json
import logging
import re
import socket
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from typing import Any, Awaitable, Callable, Dict, List, Mapping, Optional, Sequence, Set, Tuple
from urllib.parse import urljoin, urlparse, urlunparse

import httpx
from lxml import html as lxml_html

logger = logging.getLogger(__name__)

USER_AGENT = "StockmanCatalogImporter/1.0 (+https://stockman.pro)"
MAX_REDIRECTS = 5
MAX_FETCH_BYTES = 10 * 1024 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGES_PER_PRODUCT = 10
MAX_OPTIONS_PER_PRODUCT = 3
MAX_VARIANTS_PER_PRODUCT = 100
MAX_SHOPIFY_COLLECTIONS = 30
MAX_CHILD_SITEMAPS = 10
MAX_HTML_PAGES = 800
HTML_CONCURRENCY = 6
IMAGE_CONCURRENCY = 6
REQUEST_TIMEOUT = 15.0

BLOCK_MARKERS = (
    "cf-browser-verification",
    "__cf_chl_opt",
    "challenge-platform",
    "g-recaptcha",
    "hcaptcha.com",
    "challenges.cloudflare.com/turnstile",
    "verify you are human",
    "access denied",
)

NON_PRODUCT_PATH_RE = re.compile(
    r"/(?:cart|panier|checkout|commande|account|compte|login|connexion|signin|register|inscription|"
    r"logout|privacy|confidentialite|legal|mentions|cgv|cgu|terms|conditions|returns|retours|"
    r"shipping|livraison|contact|about|a-propos|faq|blog|news|actualites|search|recherche|"
    r"wp-admin|wp-login|wp-json|feed|wishlist|favoris|password)(?:/|$|\?)",
    re.IGNORECASE,
)
STATIC_ASSET_RE = re.compile(
    r"\.(?:jpg|jpeg|png|webp|gif|svg|ico|pdf|zip|css|js|json|xml|woff2?|ttf|mp4|mp3|avi|mov)$",
    re.IGNORECASE,
)
PRODUCT_HINT_RE = re.compile(
    r"(?:/products?/|/produits?/|/shop/|/boutique/|/item/|/article/|/p/|/pd/|-\d+\.html?$)",
    re.IGNORECASE,
)
SITEMAP_PRIORITY_RE = re.compile(r"(?:product|produit|shop|boutique|item|catalogue|catalog)", re.IGNORECASE)

ProgressCallback = Callable[[Dict[str, Any]], Awaitable[None]]


class WebsiteImportError(ValueError):
    """Erreur métier lisible par le commerçant."""


class WebsiteImportBlockedError(WebsiteImportError):
    """Site protégé par un pare-feu anti-robot ou CAPTCHA (aucun contournement)."""


BLOCKED_MESSAGE = (
    "Ce site bloque l'analyse automatique (protection anti-robot). "
    "Exportez votre catalogue en CSV ou Excel depuis votre ancien outil puis importez le fichier ici."
)


class _PlainTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: List[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        if t in ("script", "style", "noscript"):
            self._skip_depth += 1
        elif t in ("br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4"):
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("script", "style", "noscript") and self._skip_depth > 0:
            self._skip_depth -= 1
        elif t in ("p", "div", "li", "tr"):
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self.parts.append(data)

    def text(self) -> str:
        raw = html.unescape("".join(self.parts))
        lines = [" ".join(line.split()) for line in raw.splitlines()]
        cleaned = "\n".join(line for line in lines if line)
        return cleaned[:4000].strip()


def html_to_text(raw_html: Any) -> str:
    if not raw_html:
        return ""
    text = str(raw_html)
    if "<" not in text and ">" not in text:
        return " ".join(html.unescape(text).split())[:4000].strip()
    parser = _PlainTextExtractor()
    try:
        parser.feed(text)
        parser.close()
        return parser.text()
    except Exception:
        stripped = re.sub(r"<[^>]+>", " ", text)
        return " ".join(html.unescape(stripped).split())[:4000].strip()


def normalize_url(raw_url: str) -> str:
    value = str(raw_url or "").strip()
    if not value:
        raise WebsiteImportError("Saisissez l'adresse de votre site web (exemple : https://maboutique.com).")
    if re.match(r"^[a-zA-Z][a-zA-Z0-9+.\-]*://", value):
        if not re.match(r"^https?://", value, re.IGNORECASE):
            raise WebsiteImportError("Seules les adresses http:// et https:// sont acceptées.")
    else:
        value = f"https://{value}"
    parsed = urlparse(value)
    if parsed.scheme.lower() not in ("http", "https"):
        raise WebsiteImportError("Seules les adresses http:// et https:// sont acceptées.")
    if parsed.username or parsed.password:
        raise WebsiteImportError("Les adresses contenant un identifiant ou mot de passe ne sont pas autorisées.")
    if not parsed.hostname:
        raise WebsiteImportError("Adresse de site web invalide.")
    if parsed.port not in (None, 80, 443):
        raise WebsiteImportError("Seuls les ports web standards (80 et 443) sont autorisés.")
    host = parsed.hostname.lower().rstrip(".")
    if host == "localhost" or host.endswith(".localhost") or host.endswith(".local"):
        raise WebsiteImportError("Les adresses locales ou internes ne sont pas autorisées.")
    # Rejeter les IPs privées / locales littérales immédiatement
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        ip_obj = None
    if ip_obj is not None and not ip_obj.is_global:
        raise WebsiteImportError("Les adresses IP privées ou internes ne sont pas autorisées.")
    netloc = host if parsed.port is None or (parsed.scheme == "http" and parsed.port == 80) or (parsed.scheme == "https" and parsed.port == 443) else f"{host}:{parsed.port}"
    path = parsed.path or ""
    return urlunparse((parsed.scheme.lower(), netloc, path, "", parsed.query, ""))


def _resolve_and_check_host(hostname: str) -> None:
    try:
        ip_obj = ipaddress.ip_address(hostname)
    except ValueError:
        ip_obj = None
    if ip_obj is not None:
        if not ip_obj.is_global:
            raise WebsiteImportError("Cette adresse IP privée ou locale n'est pas autorisée.")
        return
    try:
        infos = socket.getaddrinfo(hostname, None, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise WebsiteImportError(f"Impossible de joindre le domaine « {hostname} ». Vérifiez l'adresse saisie.")
    if not infos:
        raise WebsiteImportError(f"Impossible de résoudre le domaine « {hostname} ».")
    for info in infos:
        addr = info[4][0]
        try:
            ip = ipaddress.ip_address(addr)
        except ValueError:
            continue
        if not ip.is_global:
            raise WebsiteImportError("Cette adresse pointe vers un réseau interne ou privé et n'est pas autorisée.")


def validate_public_url(raw_url: str, *, resolve_dns: bool = True) -> str:
    """Normalise et valide une URL publique (protection anti-SSRF stricte)."""
    normalized = normalize_url(raw_url)
    if resolve_dns:
        hostname = urlparse(normalized).hostname or ""
        _resolve_and_check_host(hostname)
    return normalized


def _origin_of(url: str) -> str:
    parsed = urlparse(url)
    return f"{parsed.scheme}://{parsed.netloc}"


def _clean_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if value >= 0 else None
    text = str(value).strip()
    if not text:
        return None
    text = re.sub(r"[^\d,.\-]", "", text)
    if not text:
        return None
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        parts = text.split(",")
        if len(parts) == 2 and len(parts[1]) in (1, 2):
            text = text.replace(",", ".")
        else:
            text = text.replace(",", "")
    try:
        num = float(text)
    except ValueError:
        return None
    return num if num >= 0 else None


def _abs_url(base_url: str, candidate: Any) -> Optional[str]:
    if not candidate:
        return None
    raw = str(candidate).strip()
    if not raw or raw.startswith("data:"):
        return None
    if raw.startswith("//"):
        scheme = urlparse(base_url).scheme or "https"
        raw = f"{scheme}:{raw}"
    joined = urljoin(base_url, raw)
    parsed = urlparse(joined)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        return None
    return joined


def _unique_urls(urls: Sequence[Optional[str]], limit: int = MAX_IMAGES_PER_PRODUCT) -> List[str]:
    out: List[str] = []
    seen: Set[str] = set()
    for url in urls:
        if not url or url in seen:
            continue
        seen.add(url)
        out.append(url)
        if len(out) >= limit:
            break
    return out


def _looks_blocked(status_code: int, body_bytes: bytes) -> bool:
    if status_code in (403, 429, 503):
        return True
    if not body_bytes:
        return False
    sample = body_bytes[:8192].decode("utf-8", errors="ignore").lower()
    return any(marker in sample for marker in BLOCK_MARKERS)


async def _safe_fetch(
    client: httpx.AsyncClient,
    url: str,
    *,
    max_bytes: int = MAX_FETCH_BYTES,
    accept: str = "*/*",
    resolve_dns: bool = True,
) -> Tuple[int, str, str, bytes]:
    """Télécharge une URL publique en vérifiant chaque redirection contre le SSRF."""
    current_url = validate_public_url(url, resolve_dns=resolve_dns)
    headers = {"User-Agent": USER_AGENT, "Accept": accept}
    for _ in range(MAX_REDIRECTS + 1):
        async with client.stream("GET", current_url, headers=headers, follow_redirects=False) as resp:
            if resp.status_code in (301, 302, 303, 307, 308):
                loc = resp.headers.get("location")
                if not loc:
                    return resp.status_code, current_url, resp.headers.get("content-type", ""), b""
                next_url = urljoin(current_url, loc)
                current_url = validate_public_url(next_url, resolve_dns=resolve_dns)
                continue
            chunks: List[bytes] = []
            total = 0
            async for chunk in resp.aiter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    raise WebsiteImportError("La réponse du site dépasse la taille maximale autorisée.")
                chunks.append(chunk)
            return resp.status_code, current_url, resp.headers.get("content-type", ""), b"".join(chunks)
    raise WebsiteImportError("Trop de redirections sur l'adresse du site.")


async def _emit_progress(
    progress_cb: Optional[ProgressCallback],
    *,
    stage: str,
    platform: Optional[str] = None,
    discovered: int = 0,
    extracted: int = 0,
) -> None:
    if not progress_cb:
        return
    try:
        await progress_cb({
            "stage": stage,
            "platform": platform,
            "discovered": int(discovered),
            "extracted": int(extracted),
        })
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Extracteur 1 : Shopify (`/products.json` + `/collections.json`)
# ---------------------------------------------------------------------------
def _parse_shopify_product(
    product: Mapping[str, Any],
    origin: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
    warnings: List[str],
) -> List[Dict[str, Any]]:
    title = " ".join(str(product.get("title") or "").split()).strip()
    if not title:
        return []
    handle = str(product.get("handle") or "").strip() or re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    category_name = " ".join(str(product.get("product_type") or "").split()).strip()
    description = html_to_text(product.get("body_html"))

    raw_images = product.get("images") or []
    image_by_id: Dict[str, str] = {}
    gallery_candidates: List[Optional[str]] = []
    for img in raw_images:
        if not isinstance(img, Mapping):
            continue
        src = _abs_url(origin, img.get("src"))
        if not src:
            continue
        gallery_candidates.append(src)
        if img.get("id") is not None:
            image_by_id[str(img["id"])] = src
    gallery = _unique_urls(gallery_candidates, MAX_IMAGES_PER_PRODUCT)
    if len(gallery_candidates) > MAX_IMAGES_PER_PRODUCT:
        warn = f"Certains produits dépassent {MAX_IMAGES_PER_PRODUCT} photos : seules les {MAX_IMAGES_PER_PRODUCT} premières sont reprises."
        if warn not in warnings:
            warnings.append(warn)
    main_image = gallery[0] if gallery else ""

    raw_options = [o for o in (product.get("options") or []) if isinstance(o, Mapping)]
    option_names = [str(o.get("name") or "").strip() for o in raw_options]
    if len(option_names) > MAX_OPTIONS_PER_PRODUCT:
        warn = f"Le produit « {title} » comporte plus de {MAX_OPTIONS_PER_PRODUCT} options : seules les {MAX_OPTIONS_PER_PRODUCT} premières sont reprises."
        if warn not in warnings:
            warnings.append(warn)
    option_names = option_names[:MAX_OPTIONS_PER_PRODUCT]
    is_single_default_option = len(option_names) == 1 and option_names[0].lower() in ("title", "default")

    raw_variants = [v for v in (product.get("variants") or []) if isinstance(v, Mapping)]
    if len(raw_variants) > MAX_VARIANTS_PER_PRODUCT:
        warn = f"Le produit « {title} » dépasse {MAX_VARIANTS_PER_PRODUCT} variantes : seules les {MAX_VARIANTS_PER_PRODUCT} premières sont reprises."
        if warn not in warnings:
            warnings.append(warn)
    raw_variants = raw_variants[:MAX_VARIANTS_PER_PRODUCT]
    if not raw_variants:
        return [{
            "handle": handle,
            "name": title,
            "category_name": category_name,
            "description": description,
            "selling_price": "",
            "compare_at_price": "",
            "quantity": default_in_stock_qty,
            "sku": "",
            "barcode": "",
            "weight_kg": "",
            "image_url": main_image,
            "gallery_urls": "|".join(gallery),
            "variant_image_url": "",
            "option1_name": "",
            "option1_value": "",
            "option2_name": "",
            "option2_value": "",
            "option3_name": "",
            "option3_value": "",
            "variant_name": "",
            "unit": "pièce",
            "online_status": "online",
        }]

    rows: List[Dict[str, Any]] = []
    has_real_variants = len(raw_variants) > 1 or (
        len(raw_variants) == 1
        and str(raw_variants[0].get("title") or "").strip().lower() not in ("", "default title", "default")
    )
    for var in raw_variants:
        price = _clean_float(var.get("price"))
        compare_at = _clean_float(var.get("compare_at_price"))
        if compare_at is not None and price is not None and compare_at <= price:
            compare_at = None
        grams = _clean_float(var.get("grams"))
        weight_kg = round(grams / 1000.0, 4) if grams and grams > 0 else None
        available = var.get("available")
        qty = default_out_of_stock_qty if available is False else default_in_stock_qty
        var_img = ""
        featured_img = var.get("featured_image")
        if isinstance(featured_img, Mapping) and featured_img.get("src"):
            var_img = _abs_url(origin, featured_img.get("src")) or ""
        elif var.get("image_id") is not None:
            var_img = image_by_id.get(str(var["image_id"]), "")

        o1 = "" if is_single_default_option else str(var.get("option1") or "").strip()
        o2 = str(var.get("option2") or "").strip()
        o3 = str(var.get("option3") or "").strip()
        if o1.lower() in ("default title", "default"):
            o1 = ""
        v_title = str(var.get("title") or "").strip()
        if v_title.lower() in ("default title", "default"):
            v_title = ""

        rows.append({
            "handle": handle,
            "name": title,
            "category_name": category_name,
            "subcategory": "",
            "collections": "",
            "description": description,
            "selling_price": price if price is not None else "",
            "compare_at_price": compare_at if compare_at is not None else "",
            "quantity": qty,
            "sku": str(var.get("sku") or "").strip(),
            "barcode": str(var.get("barcode") or "").strip(),
            "weight_kg": weight_kg if weight_kg is not None else "",
            "image_url": main_image,
            "gallery_urls": "|".join(gallery),
            "variant_image_url": var_img,
            "option1_name": option_names[0] if (has_real_variants and len(option_names) >= 1 and o1) else "",
            "option1_value": o1 if has_real_variants else "",
            "option2_name": option_names[1] if (has_real_variants and len(option_names) >= 2 and o2) else "",
            "option2_value": o2 if has_real_variants else "",
            "option3_name": option_names[2] if (has_real_variants and len(option_names) >= 3 and o3) else "",
            "option3_value": o3 if has_real_variants else "",
            "variant_name": v_title if has_real_variants else "",
            "unit": "pièce",
            "online_status": "online",
        })
    return rows


async def _try_extract_shopify(
    client: httpx.AsyncClient,
    origin: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
    max_products: int,
    progress_cb: Optional[ProgressCallback],
    resolve_dns: bool,
) -> Optional[Dict[str, Any]]:
    try:
        status, _, ctype, body = await _safe_fetch(
            client, f"{origin}/products.json?limit=250&page=1",
            accept="application/json", resolve_dns=resolve_dns,
        )
    except Exception:
        return None
    if status != 200 or "json" not in ctype.lower() and not body.lstrip().startswith(b"{"):
        return None
    try:
        data = json.loads(body.decode("utf-8", errors="ignore"))
    except ValueError:
        return None
    if not isinstance(data, dict) or not isinstance(data.get("products"), list):
        return None

    await _emit_progress(progress_cb, stage="Boutique Shopify détectée, récupération des produits…", platform="shopify")
    warnings: List[str] = []
    products: List[Dict[str, Any]] = [p for p in data["products"] if isinstance(p, dict)]
    page = 2
    while len(data["products"]) >= 250 and len(products) < max_products and page <= 20:
        try:
            st, _, _, next_body = await _safe_fetch(
                client, f"{origin}/products.json?limit=250&page={page}",
                accept="application/json", resolve_dns=resolve_dns,
            )
            if st != 200:
                break
            data = json.loads(next_body.decode("utf-8", errors="ignore"))
            batch = [p for p in (data.get("products") or []) if isinstance(p, dict)]
            if not batch:
                break
            products.extend(batch)
            await _emit_progress(
                progress_cb,
                stage=f"Produits Shopify lus ({len(products)})…",
                platform="shopify",
                discovered=len(products),
                extracted=len(products),
            )
            page += 1
        except Exception:
            break

    if len(products) > max_products:
        products = products[:max_products]
        warnings.append(f"Catalogue volumineux : les {max_products} premiers produits ont été préparés sur cette analyse.")

    rows: List[Dict[str, Any]] = []
    valid_handles: Set[str] = set()
    for p in products:
        p_rows = _parse_shopify_product(
            p, origin,
            default_in_stock_qty=default_in_stock_qty,
            default_out_of_stock_qty=default_out_of_stock_qty,
            warnings=warnings,
        )
        if p_rows:
            rows.extend(p_rows)
            valid_handles.add(p_rows[0]["handle"])

    collections: List[Dict[str, Any]] = []
    try:
        st, _, _, col_body = await _safe_fetch(
            client, f"{origin}/collections.json?limit=250&page=1",
            accept="application/json", resolve_dns=resolve_dns,
        )
        if st == 200:
            col_data = json.loads(col_body.decode("utf-8", errors="ignore"))
            raw_cols = [c for c in (col_data.get("collections") or []) if isinstance(c, dict)]
            for col in raw_cols[:MAX_SHOPIFY_COLLECTIONS]:
                c_handle = str(col.get("handle") or "").strip()
                c_title = str(col.get("title") or "").strip()
                if not c_handle or not c_title or c_handle.lower() in ("all", "frontpage"):
                    continue
                img_obj = col.get("image")
                c_img = _abs_url(origin, img_obj.get("src") if isinstance(img_obj, Mapping) else img_obj)
                handles: List[str] = []
                try:
                    cp_st, _, _, cp_body = await _safe_fetch(
                        client, f"{origin}/collections/{c_handle}/products.json?limit=250",
                        accept="application/json", resolve_dns=resolve_dns,
                    )
                    if cp_st == 200:
                        cp_data = json.loads(cp_body.decode("utf-8", errors="ignore"))
                        for cp in (cp_data.get("products") or []):
                            if isinstance(cp, Mapping):
                                h = str(cp.get("handle") or "").strip()
                                if h and h in valid_handles and h not in handles:
                                    handles.append(h)
                except Exception:
                    pass
                collections.append({
                    "title": c_title,
                    "slug": c_handle,
                    "description": html_to_text(col.get("description")),
                    "image_url": c_img or "",
                    "product_handles": handles,
                })
    except Exception:
        pass

    return {
        "platform": "shopify",
        "products_rows": rows,
        "collections": collections,
        "warnings": warnings,
        "stats": {"products_found": len(products), "rows_count": len(rows), "collections_found": len(collections)},
    }


# ---------------------------------------------------------------------------
# Extracteur 2 : WooCommerce Store API (`/wp-json/wc/store/v1/products`)
# ---------------------------------------------------------------------------
def _scale_woo_price(raw_val: Any, minor_unit: int) -> Optional[float]:
    if raw_val in (None, ""):
        return None
    try:
        num = float(str(raw_val).strip())
    except ValueError:
        return None
    if num < 0:
        return None
    return round(num / (10 ** max(0, minor_unit)), max(0, minor_unit))


def _parse_woo_product(
    product: Mapping[str, Any],
    origin: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
    collection_map: Dict[str, Dict[str, Any]],
) -> List[Dict[str, Any]]:
    name = html_to_text(product.get("name"))
    if not name:
        return []
    handle = str(product.get("slug") or product.get("id") or "").strip() or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    description = html_to_text(product.get("description") or product.get("short_description"))

    prices = product.get("prices") if isinstance(product.get("prices"), Mapping) else {}
    try:
        minor_unit = int(prices.get("currency_minor_unit", 2))
    except (TypeError, ValueError):
        minor_unit = 2
    selling_price = _scale_woo_price(prices.get("sale_price") or prices.get("price"), minor_unit)
    regular_price = _scale_woo_price(prices.get("regular_price"), minor_unit)
    compare_at = regular_price if (regular_price is not None and selling_price is not None and regular_price > selling_price) else None

    cats = [c for c in (product.get("categories") or []) if isinstance(c, Mapping) and c.get("name")]
    category_name = html_to_text(cats[0].get("name")) if cats else ""
    extra_collections: List[str] = []
    for cat in cats[1:]:
        ctitle = html_to_text(cat.get("name"))
        cslug = str(cat.get("slug") or "").strip() or re.sub(r"[^a-z0-9]+", "-", ctitle.lower()).strip("-")
        if not ctitle:
            continue
        extra_collections.append(ctitle)
        col_entry = collection_map.setdefault(cslug, {
            "title": ctitle, "slug": cslug, "description": "", "image_url": "", "product_handles": [],
        })
        if handle not in col_entry["product_handles"]:
            col_entry["product_handles"].append(handle)

    gallery = _unique_urls(
        [_abs_url(origin, img.get("src")) for img in (product.get("images") or []) if isinstance(img, Mapping)],
        MAX_IMAGES_PER_PRODUCT,
    )
    main_image = gallery[0] if gallery else ""
    in_stock = bool(product.get("is_in_stock", True))
    qty = default_in_stock_qty if in_stock else default_out_of_stock_qty
    sku = str(product.get("sku") or "").strip()

    attrs = [a for a in (product.get("attributes") or []) if isinstance(a, Mapping) and a.get("has_variations")]
    variations = [v for v in (product.get("variations") or []) if isinstance(v, Mapping)]
    if variations and attrs:
        rows: List[Dict[str, Any]] = []
        attr_names = [str(a.get("name") or "").strip() for a in attrs][:MAX_OPTIONS_PER_PRODUCT]
        for var in variations[:MAX_VARIANTS_PER_PRODUCT]:
            v_attrs = [va for va in (var.get("attributes") or []) if isinstance(va, Mapping)]
            o_vals: List[Tuple[str, str]] = []
            for idx, va in enumerate(v_attrs[:MAX_OPTIONS_PER_PRODUCT]):
                oname = str(va.get("name") or (attr_names[idx] if idx < len(attr_names) else f"Option {idx + 1}")).strip()
                oval = str(va.get("value") or "").strip()
                if oval:
                    o_vals.append((oname, oval))
            v_name = " / ".join(v for _, v in o_vals)
            row = {
                "handle": handle,
                "name": name,
                "category_name": category_name,
                "subcategory": "",
                "collections": "|".join(extra_collections),
                "description": description,
                "selling_price": selling_price if selling_price is not None else "",
                "compare_at_price": compare_at if compare_at is not None else "",
                "quantity": qty,
                "sku": f"{sku}-{var.get('id')}" if sku and var.get("id") else "",
                "barcode": "",
                "weight_kg": "",
                "image_url": main_image,
                "gallery_urls": "|".join(gallery),
                "variant_image_url": "",
                "option1_name": o_vals[0][0] if len(o_vals) >= 1 else "",
                "option1_value": o_vals[0][1] if len(o_vals) >= 1 else "",
                "option2_name": o_vals[1][0] if len(o_vals) >= 2 else "",
                "option2_value": o_vals[1][1] if len(o_vals) >= 2 else "",
                "option3_name": o_vals[2][0] if len(o_vals) >= 3 else "",
                "option3_value": o_vals[2][1] if len(o_vals) >= 3 else "",
                "variant_name": v_name,
                "unit": "pièce",
                "online_status": "online",
            }
            rows.append(row)
        if rows:
            return rows

    return [{
        "handle": handle,
        "name": name,
        "category_name": category_name,
        "subcategory": "",
        "collections": "|".join(extra_collections),
        "description": description,
        "selling_price": selling_price if selling_price is not None else "",
        "compare_at_price": compare_at if compare_at is not None else "",
        "quantity": qty,
        "sku": sku,
        "barcode": "",
        "weight_kg": "",
        "image_url": main_image,
        "gallery_urls": "|".join(gallery),
        "variant_image_url": "",
        "option1_name": "",
        "option1_value": "",
        "option2_name": "",
        "option2_value": "",
        "option3_name": "",
        "option3_value": "",
        "variant_name": "",
        "unit": "pièce",
        "online_status": "online",
    }]


async def _try_extract_woocommerce(
    client: httpx.AsyncClient,
    origin: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
    max_products: int,
    progress_cb: Optional[ProgressCallback],
    resolve_dns: bool,
) -> Optional[Dict[str, Any]]:
    try:
        status, _, ctype, body = await _safe_fetch(
            client, f"{origin}/wp-json/wc/store/v1/products?per_page=100&page=1",
            accept="application/json", resolve_dns=resolve_dns,
        )
    except Exception:
        return None
    if status != 200 or ("json" not in ctype.lower() and not body.lstrip().startswith(b"[")):
        return None
    try:
        data = json.loads(body.decode("utf-8", errors="ignore"))
    except ValueError:
        return None
    if not isinstance(data, list) or not (not data or (isinstance(data[0], dict) and ("prices" in data[0] or "name" in data[0]))):
        return None
    if not data:
        return None

    await _emit_progress(progress_cb, stage="Boutique WooCommerce détectée, récupération des produits…", platform="woocommerce")
    products: List[Dict[str, Any]] = [p for p in data if isinstance(p, dict)]
    warnings: List[str] = []
    page = 2
    while len(data) >= 100 and len(products) < max_products and page <= 25:
        try:
            st, _, _, next_body = await _safe_fetch(
                client, f"{origin}/wp-json/wc/store/v1/products?per_page=100&page={page}",
                accept="application/json", resolve_dns=resolve_dns,
            )
            if st != 200:
                break
            data = json.loads(next_body.decode("utf-8", errors="ignore"))
            if not isinstance(data, list) or not data:
                break
            products.extend(p for p in data if isinstance(p, dict))
            await _emit_progress(
                progress_cb,
                stage=f"Produits WooCommerce lus ({len(products)})…",
                platform="woocommerce",
                discovered=len(products),
                extracted=len(products),
            )
            page += 1
        except Exception:
            break

    if len(products) > max_products:
        products = products[:max_products]
        warnings.append(f"Catalogue volumineux : les {max_products} premiers produits ont été préparés sur cette analyse.")

    rows: List[Dict[str, Any]] = []
    collection_map: Dict[str, Dict[str, Any]] = {}
    for p in products:
        rows.extend(_parse_woo_product(
            p, origin,
            default_in_stock_qty=default_in_stock_qty,
            default_out_of_stock_qty=default_out_of_stock_qty,
            collection_map=collection_map,
        ))
    collections = list(collection_map.values())
    return {
        "platform": "woocommerce",
        "products_rows": rows,
        "collections": collections,
        "warnings": warnings,
        "stats": {"products_found": len(products), "rows_count": len(rows), "collections_found": len(collections)},
    }


# ---------------------------------------------------------------------------
# Extracteur 3 : Sitemap + JSON-LD (`Product` / `ProductGroup`) + OpenGraph
# ---------------------------------------------------------------------------
def _parse_sitemap_xml(content: bytes) -> Tuple[List[str], List[str]]:
    """Renvoie (urls_de_pages, urls_de_sous_sitemaps)."""
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        return [], []
    pages: List[str] = []
    child_sitemaps: List[str] = []
    for elem in root.iter():
        tag = elem.tag.split("}")[-1].lower()
        if tag == "sitemap":
            loc = next((c.text.strip() for c in elem if c.tag.split("}")[-1].lower() == "loc" and c.text), None)
            if loc:
                child_sitemaps.append(loc)
        elif tag == "url":
            loc = next((c.text.strip() for c in elem if c.tag.split("}")[-1].lower() == "loc" and c.text), None)
            if loc:
                pages.append(loc)
    return pages, child_sitemaps


def _host_key(hostname: Optional[str]) -> str:
    host = (hostname or "").lower().rstrip(".")
    return host[4:] if host.startswith("www.") else host


def _filter_candidate_urls(urls: Sequence[str], origin: str, limit: int) -> List[str]:
    base_host_key = _host_key(urlparse(origin).hostname)
    prioritized: List[str] = []
    fallback: List[str] = []
    seen: Set[str] = set()
    for raw in urls:
        abs_u = _abs_url(origin, raw)
        if not abs_u or abs_u in seen:
            continue
        parsed = urlparse(abs_u)
        if _host_key(parsed.hostname) != base_host_key:
            continue
        path = parsed.path or "/"
        if STATIC_ASSET_RE.search(path) or NON_PRODUCT_PATH_RE.search(path):
            continue
        if path in ("/", ""):
            continue
        seen.add(abs_u)
        if PRODUCT_HINT_RE.search(path):
            prioritized.append(abs_u)
        else:
            fallback.append(abs_u)
    return (prioritized + fallback)[:limit]


def _iter_jsonld_objects(node: Any) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    if isinstance(node, list):
        for item in node:
            found.extend(_iter_jsonld_objects(item))
    elif isinstance(node, dict):
        found.append(node)
        if isinstance(node.get("@graph"), list):
            found.extend(_iter_jsonld_objects(node["@graph"]))
    return found


def _jsonld_types(obj: Mapping[str, Any]) -> Set[str]:
    t = obj.get("@type")
    if isinstance(t, list):
        return {str(x).lower() for x in t}
    if isinstance(t, str):
        return {t.lower()}
    return set()


def _extract_images_from_jsonld(raw_img: Any, page_url: str) -> List[str]:
    out: List[Optional[str]] = []
    items = raw_img if isinstance(raw_img, list) else [raw_img]
    for item in items:
        if isinstance(item, str):
            out.append(_abs_url(page_url, item))
        elif isinstance(item, Mapping):
            out.append(_abs_url(page_url, item.get("url") or item.get("contentUrl")))
    return _unique_urls(out, MAX_IMAGES_PER_PRODUCT)


def _extract_offer_info(raw_offers: Any) -> Tuple[Optional[float], Optional[bool]]:
    offers = raw_offers if isinstance(raw_offers, list) else ([raw_offers] if isinstance(raw_offers, Mapping) else [])
    for offer in offers:
        if not isinstance(offer, Mapping):
            continue
        price = _clean_float(offer.get("price") or offer.get("lowPrice"))
        avail = str(offer.get("availability") or "").lower()
        in_stock: Optional[bool] = None
        if "outofstock" in avail or "soldout" in avail or "discontinued" in avail:
            in_stock = False
        elif "instock" in avail or "preorder" in avail or "limitedavailability" in avail:
            in_stock = True
        if price is not None or in_stock is not None:
            return price, in_stock
    return None, None


def _extract_breadcrumb_categories(objs: Sequence[Mapping[str, Any]]) -> Tuple[str, str]:
    for obj in objs:
        if "breadcrumblist" not in _jsonld_types(obj):
            continue
        items = [i for i in (obj.get("itemListElement") or []) if isinstance(i, Mapping)]
        names: List[str] = []
        for item in items:
            raw_name = item.get("name")
            if not raw_name and isinstance(item.get("item"), Mapping):
                raw_name = item["item"].get("name")
            cleaned = " ".join(str(raw_name or "").split()).strip()
            if cleaned and cleaned.lower() not in ("home", "accueil", "shop", "boutique"):
                names.append(cleaned)
        # Le dernier élément du fil d'Ariane est généralement le produit lui-même.
        if len(names) >= 2:
            names = names[:-1]
        if len(names) >= 2:
            return names[0], names[1]
        if len(names) == 1:
            return names[0], ""
    return "", ""


def parse_product_from_html(
    page_url: str,
    raw_html: bytes,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
) -> List[Dict[str, Any]]:
    """Extrait un ou plusieurs produits (ou variantes) d'une page HTML via JSON-LD puis OpenGraph."""
    try:
        if isinstance(raw_html, (bytes, bytearray)):
            try:
                html_text = bytes(raw_html).decode("utf-8")
            except UnicodeDecodeError:
                html_text = bytes(raw_html).decode("latin-1", errors="replace")
            doc = lxml_html.fromstring(html_text)
        else:
            doc = lxml_html.fromstring(raw_html)
    except Exception:
        return []

    objs: List[Dict[str, Any]] = []
    for script in doc.xpath('//script[@type="application/ld+json"]'):
        text = (script.text or "").strip()
        if not text:
            continue
        try:
            payload = json.loads(text)
            objs.extend(_iter_jsonld_objects(payload))
        except ValueError:
            continue

    cat_from_bc, subcat_from_bc = _extract_breadcrumb_categories(objs)
    handle = re.sub(r"[^a-z0-9]+", "-", urlparse(page_url).path.lower().strip("/")).strip("-") or "produit"
    rows: List[Dict[str, Any]] = []

    # 1. ProductGroup (variantes Schema.org)
    for obj in objs:
        types = _jsonld_types(obj)
        if "productgroup" in types:
            group_name = html_to_text(obj.get("name"))
            if not group_name:
                continue
            group_desc = html_to_text(obj.get("description"))
            group_imgs = _extract_images_from_jsonld(obj.get("image"), page_url)
            category_name = html_to_text(obj.get("category")) or cat_from_bc
            varies_by = obj.get("variesBy") or []
            if isinstance(varies_by, str):
                varies_by = [varies_by]
            opt_labels = [str(v).split("/")[-1].replace("schema:", "").strip().capitalize() for v in varies_by if v][:MAX_OPTIONS_PER_PRODUCT]
            variants = [v for v in (obj.get("hasVariant") or []) if isinstance(v, Mapping)]
            if variants:
                for var in variants[:MAX_VARIANTS_PER_PRODUCT]:
                    v_price, v_stock = _extract_offer_info(var.get("offers"))
                    v_imgs = _extract_images_from_jsonld(var.get("image"), page_url)
                    all_imgs = _unique_urls([*group_imgs, *v_imgs], MAX_IMAGES_PER_PRODUCT)
                    v_vals: List[Tuple[str, str]] = []
                    for key, label in (("color", "Couleur"), ("size", "Taille"), ("material", "Matière")):
                        raw_v = var.get(key)
                        if raw_v:
                            v_vals.append((label, str(raw_v).strip()))
                    v_title = " / ".join(v for _, v in v_vals) or html_to_text(var.get("name"))
                    if v_title == group_name:
                        v_title = ""
                    rows.append({
                        "handle": handle,
                        "name": group_name,
                        "category_name": category_name,
                        "subcategory": subcat_from_bc,
                        "collections": "",
                        "description": html_to_text(var.get("description")) or group_desc,
                        "selling_price": v_price if v_price is not None else "",
                        "compare_at_price": "",
                        "quantity": default_out_of_stock_qty if v_stock is False else default_in_stock_qty,
                        "sku": str(var.get("sku") or "").strip(),
                        "barcode": str(var.get("gtin13") or var.get("gtin") or "").strip(),
                        "weight_kg": "",
                        "image_url": all_imgs[0] if all_imgs else "",
                        "gallery_urls": "|".join(all_imgs),
                        "variant_image_url": v_imgs[0] if v_imgs else "",
                        "option1_name": v_vals[0][0] if len(v_vals) >= 1 else (opt_labels[0] if opt_labels else ""),
                        "option1_value": v_vals[0][1] if len(v_vals) >= 1 else "",
                        "option2_name": v_vals[1][0] if len(v_vals) >= 2 else "",
                        "option2_value": v_vals[1][1] if len(v_vals) >= 2 else "",
                        "option3_name": v_vals[2][0] if len(v_vals) >= 3 else "",
                        "option3_value": v_vals[2][1] if len(v_vals) >= 3 else "",
                        "variant_name": v_title,
                        "unit": "pièce",
                        "online_status": "online",
                    })
                return rows

    # 2. Product standard JSON-LD
    for obj in objs:
        if "product" not in _jsonld_types(obj):
            continue
        name = html_to_text(obj.get("name"))
        if not name:
            continue
        price, in_stock = _extract_offer_info(obj.get("offers"))
        if price is None and not obj.get("sku") and not obj.get("image"):
            continue
        gallery = _extract_images_from_jsonld(obj.get("image"), page_url)
        category_name = html_to_text(obj.get("category")) or cat_from_bc
        rows.append({
            "handle": handle,
            "name": name,
            "category_name": category_name,
            "subcategory": subcat_from_bc,
            "collections": "",
            "description": html_to_text(obj.get("description")),
            "selling_price": price if price is not None else "",
            "compare_at_price": "",
            "quantity": default_out_of_stock_qty if in_stock is False else default_in_stock_qty,
            "sku": str(obj.get("sku") or "").strip(),
            "barcode": str(obj.get("gtin13") or obj.get("gtin12") or obj.get("gtin") or "").strip(),
            "weight_kg": "",
            "image_url": gallery[0] if gallery else "",
            "gallery_urls": "|".join(gallery),
            "variant_image_url": "",
            "option1_name": "",
            "option1_value": "",
            "option2_name": "",
            "option2_value": "",
            "option3_name": "",
            "option3_value": "",
            "variant_name": "",
            "unit": "pièce",
            "online_status": "online",
        })
        return rows

    # 3. Repli OpenGraph (uniquement si un prix produit explicite est présent)
    meta: Dict[str, str] = {}
    for el in doc.xpath("//meta[@property or @name]"):
        key = (el.get("property") or el.get("name") or "").strip().lower()
        content = (el.get("content") or "").strip()
        if key and content and key not in meta:
            meta[key] = content
    og_price = _clean_float(meta.get("product:price:amount") or meta.get("og:price:amount"))
    og_title = html_to_text(meta.get("og:title"))
    if og_price is not None and og_title:
        avail = (meta.get("product:availability") or meta.get("og:availability") or "").lower()
        in_stock = False if ("out of stock" in avail or "outofstock" in avail or "sold out" in avail) else True
        og_img = _abs_url(page_url, meta.get("og:image"))
        return [{
            "handle": handle,
            "name": og_title,
            "category_name": cat_from_bc,
            "subcategory": subcat_from_bc,
            "collections": "",
            "description": html_to_text(meta.get("og:description") or meta.get("description")),
            "selling_price": og_price,
            "compare_at_price": "",
            "quantity": default_out_of_stock_qty if not in_stock else default_in_stock_qty,
            "sku": "",
            "barcode": "",
            "weight_kg": "",
            "image_url": og_img or "",
            "gallery_urls": og_img or "",
            "variant_image_url": "",
            "option1_name": "",
            "option1_value": "",
            "option2_name": "",
            "option2_value": "",
            "option3_name": "",
            "option3_value": "",
            "variant_name": "",
            "unit": "pièce",
            "online_status": "online",
        }]

    # 4. Repli HTML sémantique (sites sur mesure sans JSON-LD ni balises og:price)
    return _extract_semantic_html_product(
        doc, page_url, handle, meta, cat_from_bc, subcat_from_bc,
        default_in_stock_qty=default_in_stock_qty,
        default_out_of_stock_qty=default_out_of_stock_qty,
    )


CURRENCY_PRICE_RE = re.compile(
    r"(\d[\d\s\u00a0\u202f.,]{0,18})\s*(?:FCFA|F\s*CFA|XOF|XAF|EUR|€|USD|\$|GBP|£|MAD|DH|TND|CHF|CAD)"
    r"|(?:€|EUR|\$|USD|£|GBP)\s*(\d[\d\s\u00a0\u202f.,]{0,18})",
    re.IGNORECASE,
)
OLD_PRICE_CLASS_RE = re.compile(r"(?:old|compare|strike|was|crossed|before|original|promo-old|regular-price)", re.IGNORECASE)
PRICE_CLASS_RE = re.compile(r"(?:product[-_]?price|price[-_]?detail|\bprice\b|\bprix\b)", re.IGNORECASE)
OUT_OF_STOCK_RE = re.compile(r"(?:rupture|épuisé|epuise|out[\s_-]*of[\s_-]*stock|sold[\s_-]*out|indisponible|unavailable)", re.IGNORECASE)
EXPLICIT_IN_STOCK_QTY_RE = re.compile(r"en\s+stock\s*\(\s*(\d+)\s*(?:unit|pi[eè]ce|article|dispo|\))", re.IGNORECASE)


def _extract_semantic_html_product(
    doc: Any,
    page_url: str,
    handle: str,
    meta: Mapping[str, str],
    cat_from_bc: str,
    subcat_from_bc: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
) -> List[Dict[str, Any]]:
    """Repli HTML sémantique pour les fiches produits sans JSON-LD ni balises og:price."""
    path = urlparse(page_url).path or ""
    if not PRODUCT_HINT_RE.search(path):
        return []

    name = ""
    h1_nodes = doc.xpath("//h1")
    for h1 in h1_nodes:
        candidate = " ".join(html_to_text(h1.text_content()).split()).strip()
        if candidate and len(candidate) >= 2:
            name = candidate
            break
    if not name:
        og_title = html_to_text(meta.get("og:title"))
        name = re.split(r"\s+[-|–—]\s+", og_title)[0].strip() if og_title else ""
    if not name:
        return []

    selling_price: Optional[float] = None
    compare_at_price: Optional[float] = None
    price_nodes = doc.xpath(
        "//*[contains(translate(@class,'PRICEPRIX','priceprix'),'price') "
        "or contains(translate(@class,'PRICEPRIX','priceprix'),'prix')]"
    )
    for node in price_nodes:
        cls = str(node.get("class") or "")
        if not PRICE_CLASS_RE.search(cls):
            continue
        raw_text = " ".join(str(node.text_content() or "").split()).strip()
        if not raw_text or len(raw_text) > 64:
            continue
        match = CURRENCY_PRICE_RE.search(raw_text)
        if not match:
            continue
        num_str = (match.group(1) or match.group(2) or "").replace("\u00a0", "").replace("\u202f", "").replace(" ", "")
        parsed_price = _clean_float(num_str)
        if parsed_price is None or parsed_price <= 0:
            continue
        if OLD_PRICE_CLASS_RE.search(cls):
            if compare_at_price is None:
                compare_at_price = parsed_price
        elif selling_price is None:
            selling_price = parsed_price
            if compare_at_price is not None:
                break

    if selling_price is None:
        return []
    if compare_at_price is not None and compare_at_price <= selling_price:
        compare_at_price = None

    img_candidates: List[Optional[str]] = []
    product_imgs = doc.xpath(
        "//img["
        "contains(translate(@class,'THUMBNAILGALLERYPRODUCT','thumbnailgalleryproduct'),'thumbnail') "
        "or contains(translate(@class,'THUMBNAILGALLERYPRODUCT','thumbnailgalleryproduct'),'gallery') "
        "or contains(translate(@class,'THUMBNAILGALLERYPRODUCT','thumbnailgalleryproduct'),'product') "
        "or @data-image "
        "or ancestor::*[contains(translate(@class,'GALLERYTHUMBPRODUCTIMAGE','gallerythumbproductimage'),'gallery') "
        "or contains(translate(@class,'GALLERYTHUMBPRODUCTIMAGE','gallerythumbproductimage'),'thumbnail') "
        "or contains(translate(@class,'GALLERYTHUMBPRODUCTIMAGE','gallerythumbproductimage'),'product-image')]"
        "]"
    )
    for img in product_imgs:
        src = img.get("data-image") or img.get("data-src") or img.get("src")
        abs_src = _abs_url(page_url, src)
        if abs_src and not re.search(r"logo|icon|avatar|placeholder|sprite", abs_src, re.IGNORECASE):
            img_candidates.append(abs_src)
    og_img = _abs_url(page_url, meta.get("og:image"))
    if not img_candidates and og_img:
        img_candidates.append(og_img)
    gallery = _unique_urls(img_candidates, MAX_IMAGES_PER_PRODUCT)

    description = ""
    desc_nodes = doc.xpath(
        "//*[contains(translate(@class,'DESCRIPTION','description'),'product-description') "
        "or contains(translate(@class,'DESCRIPTION','description'),'description-detail')]"
    )
    for node in desc_nodes:
        txt = html_to_text(node.text_content())
        # Retirer un éventuel sous-titre générique « Description et Spécifications Techniques »
        txt = re.sub(r"^description(?:\s+et\s+sp[eé]cifications(?:\s+techniques)?)?\s*\n*", "", txt, flags=re.IGNORECASE).strip()
        if txt:
            description = txt
            break
    if not description:
        description = html_to_text(meta.get("og:description") or meta.get("description"))

    if not gallery and not description:
        return []

    qty: float = default_in_stock_qty
    stock_nodes = doc.xpath(
        "//*[contains(translate(@class,'STOCKAVAILABILITY','stockavailability'),'stock-status') "
        "or contains(translate(@class,'STOCKAVAILABILITY','stockavailability'),'availability') "
        "or contains(translate(@class,'STOCKAVAILABILITY','stockavailability'),'disponibilite')]"
    )
    for node in stock_nodes:
        cls = str(node.get("class") or "")
        st_text = " ".join(str(node.text_content() or "").split()).strip()
        if OUT_OF_STOCK_RE.search(cls) or OUT_OF_STOCK_RE.search(st_text):
            qty = default_out_of_stock_qty
            break
        m_qty = EXPLICIT_IN_STOCK_QTY_RE.search(st_text)
        if m_qty:
            parsed_qty = int(m_qty.group(1))
            if parsed_qty >= 0:
                qty = float(parsed_qty)
            break

    return [{
        "handle": handle,
        "name": name,
        "category_name": cat_from_bc,
        "subcategory": subcat_from_bc,
        "collections": "",
        "description": description,
        "selling_price": selling_price,
        "compare_at_price": compare_at_price if compare_at_price is not None else "",
        "quantity": qty,
        "sku": "",
        "barcode": "",
        "weight_kg": "",
        "image_url": gallery[0] if gallery else "",
        "gallery_urls": "|".join(gallery),
        "variant_image_url": "",
        "option1_name": "",
        "option1_value": "",
        "option2_name": "",
        "option2_value": "",
        "option3_name": "",
        "option3_value": "",
        "variant_name": "",
        "unit": "pièce",
        "online_status": "online",
    }]


async def _extract_via_sitemap_and_html(
    client: httpx.AsyncClient,
    submitted_url: str,
    origin: str,
    *,
    default_in_stock_qty: float,
    default_out_of_stock_qty: float,
    max_products: int,
    progress_cb: Optional[ProgressCallback],
    resolve_dns: bool,
) -> Dict[str, Any]:
    warnings: List[str] = []
    sitemap_urls: List[str] = []
    discovered_pages: List[str] = []
    blocked_hits = 0

    await _emit_progress(progress_cb, stage="Recherche du plan du site (sitemap)…", platform="structured_html")

    # 1. robots.txt pour trouver les sitemaps déclarés
    try:
        st, _, _, robots_body = await _safe_fetch(client, f"{origin}/robots.txt", max_bytes=512_000, resolve_dns=resolve_dns)
        if st == 200:
            for line in robots_body.decode("utf-8", errors="ignore").splitlines():
                if line.lower().startswith("sitemap:"):
                    sm = line.split(":", 1)[1].strip()
                    abs_sm = _abs_url(origin, sm)
                    if abs_sm and abs_sm not in sitemap_urls:
                        sitemap_urls.append(abs_sm)
    except Exception:
        pass
    for fallback_sm in (f"{origin}/sitemap_index.xml", f"{origin}/sitemap.xml"):
        if fallback_sm not in sitemap_urls:
            sitemap_urls.append(fallback_sm)

    # 2. Explorer les sitemaps (priorité aux sitemaps produits)
    seen_sitemaps: Set[str] = set()
    queue = list(sitemap_urls[:6])
    while queue and len(seen_sitemaps) < MAX_CHILD_SITEMAPS and len(discovered_pages) < max_products * 2:
        sm_url = queue.pop(0)
        if sm_url in seen_sitemaps:
            continue
        seen_sitemaps.add(sm_url)
        try:
            st, _, _, sm_body = await _safe_fetch(client, sm_url, max_bytes=MAX_FETCH_BYTES, accept="application/xml,text/xml,*/*", resolve_dns=resolve_dns)
            if _looks_blocked(st, sm_body):
                blocked_hits += 1
                continue
            if st != 200:
                continue
            pages, children = _parse_sitemap_xml(sm_body)
            discovered_pages.extend(pages)
            children_sorted = sorted(children, key=lambda u: 0 if SITEMAP_PRIORITY_RE.search(u) else 1)
            for child in children_sorted:
                if child not in seen_sitemaps and child not in queue:
                    queue.append(child)
        except Exception:
            continue

    html_limit = min(max_products, MAX_HTML_PAGES)
    candidates = _filter_candidate_urls([submitted_url, *discovered_pages], origin, html_limit)
    if submitted_url not in candidates:
        candidates.insert(0, submitted_url)
    if len(discovered_pages) > html_limit:
        warnings.append(
            f"Le site contient beaucoup de pages : analyse plafonnée à {html_limit} pages sur cette passe."
        )

    await _emit_progress(
        progress_cb,
        stage=f"Analyse des pages produits ({len(candidates)})…",
        platform="structured_html",
        discovered=len(candidates),
        extracted=0,
    )

    sem = asyncio.Semaphore(HTML_CONCURRENCY)
    rows: List[Dict[str, Any]] = []
    products_found = 0
    seen_handles: Set[str] = set()
    stop_due_to_blocks = False

    async def inspect_page(page_url: str) -> None:
        nonlocal products_found, blocked_hits, stop_due_to_blocks
        if stop_due_to_blocks:
            return
        async with sem:
            if stop_due_to_blocks:
                return
            try:
                st, final_url, ctype, body = await _safe_fetch(
                    client, page_url, max_bytes=3 * 1024 * 1024, accept="text/html,application/xhtml+xml", resolve_dns=resolve_dns,
                )
            except Exception:
                return
            if _looks_blocked(st, body):
                blocked_hits += 1
                if blocked_hits >= 5 and products_found == 0:
                    stop_due_to_blocks = True
                return
            if st != 200 or ("html" not in ctype.lower() and b"<html" not in body[:2048].lower()):
                return
            parsed = parse_product_from_html(
                final_url, body,
                default_in_stock_qty=default_in_stock_qty,
                default_out_of_stock_qty=default_out_of_stock_qty,
            )
            if not parsed:
                return
            handle = parsed[0]["handle"]
            if handle in seen_handles:
                return
            seen_handles.add(handle)
            rows.extend(parsed)
            products_found += 1

    # Traitement par vagues pour mettre à jour la progression proprement.
    wave_size = 24
    for start in range(0, len(candidates), wave_size):
        if stop_due_to_blocks or products_found >= max_products:
            break
        wave = candidates[start:start + wave_size]
        await asyncio.gather(*(inspect_page(u) for u in wave))
        await _emit_progress(
            progress_cb,
            stage=f"Extraction des fiches ({min(start + len(wave), len(candidates))}/{len(candidates)})…",
            platform="structured_html",
            discovered=len(candidates),
            extracted=products_found,
        )

    if products_found == 0 and blocked_hits > 0:
        raise WebsiteImportBlockedError(BLOCKED_MESSAGE)

    return {
        "platform": "structured_html",
        "products_rows": rows,
        "collections": [],
        "warnings": warnings,
        "stats": {"products_found": products_found, "rows_count": len(rows), "collections_found": 0, "pages_scanned": len(candidates)},
    }


async def extract_website_catalog(
    raw_url: str,
    *,
    default_in_stock_qty: float = 0.0,
    default_out_of_stock_qty: float = 0.0,
    max_products: int = 2000,
    progress_cb: Optional[ProgressCallback] = None,
    client: Optional[httpx.AsyncClient] = None,
    resolve_dns: bool = True,
) -> Dict[str, Any]:
    """Point d'entrée principal : tente Shopify, WooCommerce, puis Sitemap/JSON-LD/OpenGraph."""
    normalized_url = validate_public_url(raw_url, resolve_dns=resolve_dns)
    origin = _origin_of(normalized_url)
    domain = (urlparse(normalized_url).hostname or "").lower()

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT)
    assert client is not None
    try:
        for extractor in (_try_extract_shopify, _try_extract_woocommerce):
            result = await extractor(
                client, origin,
                default_in_stock_qty=default_in_stock_qty,
                default_out_of_stock_qty=default_out_of_stock_qty,
                max_products=max_products,
                progress_cb=progress_cb,
                resolve_dns=resolve_dns,
            )
            if result and result.get("products_rows"):
                return {"source_url": normalized_url, "domain": domain, **result}

        result = await _extract_via_sitemap_and_html(
            client, normalized_url, origin,
            default_in_stock_qty=default_in_stock_qty,
            default_out_of_stock_qty=default_out_of_stock_qty,
            max_products=max_products,
            progress_cb=progress_cb,
            resolve_dns=resolve_dns,
        )
        if not result.get("products_rows"):
            raise WebsiteImportError(
                "Aucun produit structuré n'a été détecté sur ce site. "
                "Vérifiez l'adresse (ou collez l'URL d'une fiche produit), ou importez un fichier CSV/Excel."
            )
        return {"source_url": normalized_url, "domain": domain, **result}
    finally:
        if owns_client:
            await client.aclose()


# ---------------------------------------------------------------------------
# Rapatriement des photos externes vers la bibliothèque WebP Stockman
# ---------------------------------------------------------------------------
async def repatriate_product_images(
    media_library: Any,
    account_id: str,
    site_slug: str,
    products: List[Dict[str, Any]],
    author_id: str,
    *,
    collections: Optional[List[Dict[str, Any]]] = None,
    client: Optional[httpx.AsyncClient] = None,
    resolve_dns: bool = True,
) -> int:
    """Télécharge et réencode en WebP permanent toutes les photos externes des produits/collections."""
    if not media_library or not account_id or not site_slug:
        return 0

    external_urls: Set[str] = set()
    for prod in products:
        for url in (prod.get("images") or []):
            if isinstance(url, str) and url.startswith(("http://", "https://")) and "/api/public/ecommerce/media/" not in url:
                external_urls.add(url)
        img = prod.get("image")
        if isinstance(img, str) and img.startswith(("http://", "https://")) and "/api/public/ecommerce/media/" not in img:
            external_urls.add(img)
    for col in (collections or []):
        c_img = col.get("image_url")
        if isinstance(c_img, str) and c_img.startswith(("http://", "https://")) and "/api/public/ecommerce/media/" not in c_img:
            external_urls.add(c_img)

    if not external_urls:
        return 0

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT)
    assert client is not None
    sem = asyncio.Semaphore(IMAGE_CONCURRENCY)
    url_map: Dict[str, str] = {}

    async def fetch_and_store(ext_url: str) -> None:
        async with sem:
            try:
                status, _, _, raw = await _safe_fetch(
                    client, ext_url, max_bytes=MAX_IMAGE_BYTES, accept="image/*", resolve_dns=resolve_dns,
                )
                if status != 200 or not raw:
                    return
                doc = await media_library.upload_bytes(
                    account_id, site_slug, raw=raw, kind="product", alt="", author_id=author_id,
                )
                permanent = media_library.display_url(doc, 960)
                if permanent:
                    url_map[ext_url] = permanent
            except Exception as exc:
                logger.warning("Impossible de rapatrier la photo %s : %s", ext_url, exc)

    try:
        await asyncio.gather(*(fetch_and_store(u) for u in external_urls))
    finally:
        if owns_client:
            await client.aclose()

    if not url_map:
        return 0

    for prod in products:
        old_images = list(prod.get("images") or ([] if not prod.get("image") else [prod["image"]]))
        new_images = [url_map.get(u, u) for u in old_images]
        if new_images:
            prod["images"] = new_images
            prod["image"] = new_images[0]
            prod["image_count"] = len(new_images)
        elif prod.get("image") in url_map:
            prod["image"] = url_map[prod["image"]]
            prod["images"] = [prod["image"]]
            prod["image_count"] = 1

    for col in (collections or []):
        c_img = col.get("image_url")
        if c_img in url_map:
            col["image_url"] = url_map[c_img]

    return len(url_map)
