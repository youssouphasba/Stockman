"""Catalogue public des boutiques en ligne.

Les photos des produits sont enregistrées dans la fiche produit, sous forme de texte (data URI).
Les recopier dans le catalogue public l'alourdissait de dizaines de kilo-octets par produit :
le catalogue donne désormais l'adresse de chaque photo, servie à part et mise en cache.

Le même module fournit la fiche d'un produit seul (page produit partageable) et la liste des
produits pour le plan du site.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import io
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Mapping, Optional, Tuple

import product_variants

# Au-delà, le catalogue public est tronqué et le signale (« catalog.truncated »).
PUBLIC_CATALOG_LIMIT = 5000
# Page de catalogue public : la vitrine ne télécharge plus tout le catalogue pour
# chercher ou paginer. 60 produits au maximum par réponse (48 affichés par page).
PUBLIC_PAGE_LIMIT = 60
PUBLIC_PAGE_DEFAULT = 48
# Largeurs servies pour les photos produits intégrées : cartes (320/640) et fiche (960).
# La photo d'origine reste servie sans paramètre « w » (aperçus de partage, flux).
PRODUCT_IMAGE_WIDTHS = (320, 640, 960)
# Quand le commerçant masque le nombre de pièces en stock, la quantité publique devient ce plafond
# d'achat constant : le panier reste borné sans révéler le stock réel, petit ou grand. Le serveur
# refuse toujours une commande au-delà du stock réel, sans en donner le nombre.
PUBLIC_PURCHASE_CAP = 20
PRODUCT_ID_PATTERN = "^[A-Za-z0-9_-]{3,80}$"
_PRODUCT_ID_RE = re.compile(PRODUCT_ID_PATTERN)
_DATA_IMAGE_RE = re.compile(r"^data:(image/(?:jpeg|jpg|png|webp|gif));base64,", re.IGNORECASE)
_EXTERNAL_IMAGE_RE = re.compile(r"^https?://", re.IGNORECASE)
# Une photo de produit compressée par Stockman pèse moins de 200 Ko ; au-delà, elle n'est pas servie.
MAX_IMAGE_BYTES = 5 * 1024 * 1024

_LIST_FIELDS = {
    "_id": 0,
    "product_id": 1,
    "name": 1,
    "description": 1,
    "selling_price": 1,
    "compare_at_price": 1,
    "template": 1,
    "weight_kg": 1,
    "online_status": 1,
    "quantity": 1,
    "unit": 1,
    "category_id": 1,
    "options": 1,
    "variants": 1,
    "has_variants": 1,
    "created_at": 1,
    "updated_at": 1,
}


def is_valid_product_id(value: Any) -> bool:
    return isinstance(value, str) and bool(_PRODUCT_ID_RE.match(value))


# Statut du produit sur la boutique en ligne, distinct de la caisse (is_active) :
# « online » visible et commandable, « draft » brouillon invisible des clients
# mais toujours vendable en caisse. Absent (anciennes fiches) = en ligne,
# pour ne pas faire disparaître les boutiques déjà ouvertes.
ONLINE_STATUSES = ("online", "draft")


def online_status_of(product: Mapping[str, Any]) -> str:
    return "draft" if str(product.get("online_status") or "").lower() == "draft" else "online"


def public_products_query(owner_id: str, store_id: Optional[str], show_out_of_stock: bool) -> Dict[str, Any]:
    """Produits visibles sur le site public : actifs en caisse, en ligne sur la
    boutique (pas brouillon), avec un prix, et en stock sauf réglage contraire."""
    # Un produit à variantes est publiable dès qu'une variante a un prix,
    # même si le prix du produit parent n'a pas été saisi (anciennes fiches).
    conditions: List[Dict[str, Any]] = [
        {"$or": [{"selling_price": {"$gt": 0}}, {"variants.selling_price": {"$gt": 0}}]},
    ]
    if not show_out_of_stock:
        conditions.append({"$or": [{"quantity": {"$gt": 0}}, {"variants.quantity": {"$gt": 0}}]})
    return {
        "user_id": owner_id,
        "store_id": store_id,
        "is_active": {"$ne": False},
        "online_status": {"$ne": "draft"},
        "$and": conditions,
    }


def _version(updated_at: Any) -> str:
    # Change à chaque modification de la fiche : une nouvelle photo a une nouvelle adresse.
    if isinstance(updated_at, datetime):
        return str(int(updated_at.timestamp()))
    if isinstance(updated_at, str) and updated_at:
        return hashlib.sha1(updated_at.encode("utf-8")).hexdigest()[:10]
    return "0"


def product_image_path(slug: str, product_id: str, updated_at: Any, index: int = 0) -> str:
    suffix = f"&i={index}" if index else ""
    return f"/api/public/ecommerce/{slug}/products/{product_id}/image?v={_version(updated_at)}{suffix}"


def product_image_srcset(slug: str, product_id: str, updated_at: Any, index: int = 0) -> str:
    """Variantes WebP redimensionnées d'une photo intégrée, pour « srcset »."""
    base = product_image_path(slug, product_id, updated_at, index)
    separator = "&" if "?" in base else "?"
    return ", ".join(f"{base}{separator}w={width} {width}w" for width in PRODUCT_IMAGE_WIDTHS)


def resize_product_image(data: bytes, width: int) -> Optional[Tuple[bytes, str]]:
    """Photo produit redimensionnée en WebP, jamais agrandie.

    Renvoie None si l'image est illisible ou déjà plus petite que la largeur
    demandée : l'appelant sert alors l'original. Les métadonnées disparaissent
    au réencodage, comme pour la bibliothèque de médias.
    """
    if width not in PRODUCT_IMAGE_WIDTHS:
        return None
    try:
        from PIL import Image, ImageOps

        with Image.open(io.BytesIO(data)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP", "GIF"}:
                return None
            image = ImageOps.exif_transpose(source)
            if image.width <= width:
                return None
            has_alpha = image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info)
            image = image.convert("RGBA" if has_alpha else "RGB")
            height = max(1, round(image.height * width / image.width))
            resized = image.resize((width, height), Image.Resampling.LANCZOS)
            buffer = io.BytesIO()
            resized.save(buffer, format="WEBP", quality=82, method=4)
            return buffer.getvalue(), "image/webp"
    except Exception:
        return None


_ACCENT_CLASSES = {
    "a": "[aàáâäãå]", "c": "[cç]", "e": "[eèéêë]", "i": "[iìíîï]",
    "n": "[nñ]", "o": "[oòóôöõ]", "u": "[uùúûü]", "y": "[yýÿ]",
    "oe": "(?:oe|œ)", "ae": "(?:ae|æ)",
}


def search_pattern(token: str) -> str:
    """Motif Mongo insensible aux accents et à la casse, pour un mot de recherche."""
    folded = "".join(
        char for char in unicodedata.normalize("NFD", str(token or "").lower())
        if not unicodedata.combining(char)
    ).replace("œ", "oe").replace("æ", "ae")
    parts: List[str] = []
    index = 0
    while index < len(folded):
        pair = folded[index:index + 2]
        if pair in ("oe", "ae"):
            parts.append(_ACCENT_CLASSES[pair])
            index += 2
            continue
        char = folded[index]
        parts.append(_ACCENT_CLASSES.get(char, re.escape(char)))
        index += 1
    return "".join(parts)


def image_kind(value: Any) -> Optional[str]:
    """« embedded » pour une photo enregistrée dans la fiche, « external » pour une adresse web."""
    if not isinstance(value, str) or not value:
        return None
    if _DATA_IMAGE_RE.match(value):
        return "embedded"
    if _EXTERNAL_IMAGE_RE.match(value):
        return "external"
    return None


def decode_embedded_image(value: Any) -> Optional[Tuple[bytes, str]]:
    """Octets et type d'une photo enregistrée dans la fiche ; None si elle est illisible."""
    if not isinstance(value, str):
        return None
    match = _DATA_IMAGE_RE.match(value)
    if not match:
        return None
    media_type = match.group(1).lower().replace("image/jpg", "image/jpeg")
    encoded = value[match.end():]
    if len(encoded) > MAX_IMAGE_BYTES * 4 // 3 + 4:
        return None
    try:
        data = base64.b64decode(encoded, validate=False)
    except (binascii.Error, ValueError):
        return None
    if not data:
        return None
    return data, media_type


def _number(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _iso_dt(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def sales_rank_scores(counts: Dict[str, int]) -> Dict[str, int]:
    """Rang de ventes public, à la place du nombre exact vendu.

    Les produits sont classés par ventes décroissantes ; le score ne garde que l'ordre
    (les ex æquo partagent le même score, 0 vente reste 0), jamais l'écart entre produits.
    Les tris « Meilleures ventes » et « Recommandés » gardent donc le même résultat.
    """
    distinct = sorted({count for count in counts.values() if count > 0}, reverse=True)
    score_by_count = {count: len(distinct) - index for index, count in enumerate(distinct)}
    return {product_id: score_by_count.get(count, 0) for product_id, count in counts.items()}


def shape_product(
    doc: Dict[str, Any],
    category_name: Optional[str],
    image: Optional[str],
    sales_count: int = 0,
    show_stock_quantity: bool = True,
    images: Optional[List[Optional[str]]] = None,
) -> Dict[str, Any]:
    raw_gallery = list(images) if images is not None else [image]
    gallery = [item for item in raw_gallery if item]
    variants = product_variants.public_variants(
        doc, show_stock_quantity=show_stock_quantity, purchase_cap=PUBLIC_PURCHASE_CAP,
    )
    for variant in variants:
        index = variant.pop("image_index", None)
        variant["image"] = raw_gallery[index] if isinstance(index, int) and 0 <= index < len(raw_gallery) and raw_gallery[index] else (gallery[0] if gallery else None)
    if variants:
        # Prix d'appel et disponibilité viennent des variantes réellement vendables.
        selling_price = min(variant["selling_price"] for variant in variants)
        available = any(variant["available"] for variant in variants)
        public_quantity = sum(variant["quantity"] for variant in variants)
        options = [
            {"name": option.get("name"), "values": list(option.get("values") or [])}
            for option in (doc.get("options") or [])
            if isinstance(option, dict) and option.get("name") and option.get("values")
        ]
    else:
        quantity = _number(doc.get("quantity"))
        available = quantity > 0
        # Stock masqué : plafond d'achat constant, identique quel que soit le stock réel.
        public_quantity = quantity if show_stock_quantity else (float(PUBLIC_PURCHASE_CAP) if available else 0.0)
        selling_price = _number(doc.get("selling_price"))
        options = []
    return {
        "product_id": doc.get("product_id"),
        "name": doc.get("name"),
        "description": doc.get("description"),
        "selling_price": selling_price,
        "compare_at_price": (
            min(variant["compare_at_price"] for variant in variants if variant.get("compare_at_price"))
            if variants and any(variant.get("compare_at_price") for variant in variants)
            else product_variants.product_compare_at_price(doc)
        ),
        # Gabarit de fiche choisi par le commerçant ; toute autre valeur retombe sur default.
        "template": doc.get("template") if doc.get("template") in ("default", "alternate") else "default",
        "weight_kg": product_variants.product_weight_kg(doc),
        "quantity": public_quantity,
        "unit": doc.get("unit") or "piece",
        "image": gallery[0] if gallery else image,
        "images": gallery,
        "options": options,
        "variants": variants,
        "has_variants": bool(variants),
        "category": category_name,
        "available": available,
        "created_at": _iso_dt(doc.get("created_at")),
        "updated_at": _iso_dt(doc.get("updated_at")),
        # Rang de ventes (voir sales_rank_scores), jamais le nombre exact vendu.
        "sales_count": max(0, int(round(float(sales_count or 0)))),
    }


class PublicCatalog:
    def __init__(self, db: Any):
        self.db = db

    async def _category_names(self, owner_id: str, docs: List[Dict[str, Any]]) -> Dict[str, str]:
        ids = sorted({doc.get("category_id") for doc in docs if doc.get("category_id")})
        if not ids:
            return {}
        rows = await self.db.categories.find(
            {"category_id": {"$in": ids}, "user_id": owner_id},
            {"_id": 0, "category_id": 1, "name": 1},
        ).to_list(len(ids))
        return {row.get("category_id"): row.get("name") for row in rows}

    async def _sales_counts(self, owner_id: str, store_id: Optional[str], product_ids: List[str]) -> Dict[str, int]:
        if not product_ids:
            return {}
        since = datetime.now(timezone.utc) - timedelta(days=90)
        match_query: Dict[str, Any] = {
            "user_id": owner_id,
            "status": {"$nin": ["cancelled", "open"]},
            "created_at": {"$gte": since},
        }
        if store_id:
            match_query["store_id"] = store_id

        counts: Dict[str, int] = {}
        try:
            if hasattr(self.db.sales, "aggregate"):
                pipeline = [
                    {"$match": match_query},
                    {"$unwind": "$items"},
                    {"$match": {"items.product_id": {"$in": product_ids}}},
                    {"$group": {"_id": "$items.product_id", "qty": {"$sum": "$items.quantity"}}},
                ]
                rows = await self.db.sales.aggregate(pipeline).to_list(len(product_ids) or 1)
                for row in rows:
                    pid = row.get("_id")
                    if pid:
                        counts[str(pid)] = max(0, int(round(float(row.get("qty") or 0))))
                return counts

            allowed = set(product_ids)
            sale_docs = await self.db.sales.find(match_query, {"_id": 0, "items": 1}).to_list(2000)
            for sale in sale_docs:
                for item in sale.get("items") or []:
                    pid = item.get("product_id")
                    if pid in allowed:
                        counts[str(pid)] = counts.get(str(pid), 0) + max(0, int(round(float(item.get("quantity") or 1))))
        except Exception:
            return {}
        return counts

    async def _gallery_markers(self, query: Dict[str, Any], ids: List[Any]) -> Dict[str, List[Optional[str]]]:
        """Pour chaque produit, la galerie réduite à « embedded » ou à l'adresse web.

        Les photos enregistrées dans la fiche ne sont jamais chargées dans le
        catalogue : Mongo ne renvoie que le type de chaque photo.
        """
        if not ids:
            return {}
        match = {**query, "product_id": {"$in": ids}}
        if hasattr(self.db.products, "aggregate"):
            pipeline = [
                {"$match": match},
                {"$project": {
                    "_id": 0,
                    "product_id": 1,
                    "gallery": {"$map": {
                        "input": {"$ifNull": ["$images", []]},
                        "as": "img",
                        "in": {"$cond": [
                            {"$regexMatch": {"input": "$$img", "regex": "^data:image/"}},
                            "embedded",
                            {"$cond": [
                                {"$regexMatch": {"input": "$$img", "regex": "^https?://"}},
                                "$$img",
                                None,
                            ]},
                        ]},
                    }},
                }},
            ]
            rows = await self.db.products.aggregate(pipeline).to_list(len(ids))
            return {row.get("product_id"): list(row.get("gallery") or []) for row in rows}
        rows = await self.db.products.find(match, {"_id": 0, "product_id": 1, "images": 1}).to_list(len(ids))
        return {
            row.get("product_id"): [
                "embedded" if image_kind(value) == "embedded" else value if image_kind(value) == "external" else None
                for value in (row.get("images") or [])
            ]
            for row in rows
        }

    async def _shape_docs(
        self,
        docs: List[Dict[str, Any]],
        query: Dict[str, Any],
        owner_id: str,
        store_id: Optional[str],
        slug: str,
        inline_images: bool = False,
        show_stock_quantity: bool = True,
    ) -> List[Dict[str, Any]]:
        """Forme publique d'une liste de fiches déjà lues (photos par adresse)."""
        images: Dict[str, Optional[str]] = {}
        galleries: Dict[str, List[Optional[str]]] = {}
        if inline_images:
            for doc in docs:
                gallery = [value if image_kind(value) else None for value in (doc.get("images") or [])]
                if not any(gallery) and image_kind(doc.get("image")):
                    gallery = [doc.get("image")]
                galleries[doc.get("product_id")] = gallery
                images[doc.get("product_id")] = next((value for value in gallery if value), None)
        else:
            # Deux lectures légères : les photos enregistrées ne sont jamais chargées ici.
            ids = [doc.get("product_id") for doc in docs]
            embedded = await self.db.products.find(
                {**query, "product_id": {"$in": ids}, "image": {"$regex": "^data:image/"}},
                {"_id": 0, "product_id": 1},
            ).to_list(len(ids) or 1)
            embedded_ids = {row.get("product_id") for row in embedded}
            external = await self.db.products.find(
                {**query, "product_id": {"$in": ids}, "image": {"$regex": "^https?://"}},
                {"_id": 0, "product_id": 1, "image": 1},
            ).to_list(len(ids) or 1)
            images = {row.get("product_id"): row.get("image") for row in external}
            for doc in docs:
                if doc.get("product_id") in embedded_ids:
                    images[doc.get("product_id")] = product_image_path(slug, doc.get("product_id"), doc.get("updated_at"))
            # Galerie : adresses par position, la photo principale reste la première.
            markers = await self._gallery_markers(query, ids)
            for doc in docs:
                gallery_markers = markers.get(doc.get("product_id")) or []
                if not any(gallery_markers):
                    continue
                gallery = [
                    product_image_path(slug, doc.get("product_id"), doc.get("updated_at"), index)
                    if marker == "embedded" else marker
                    for index, marker in enumerate(gallery_markers)
                ]
                galleries[doc.get("product_id")] = gallery
                images[doc.get("product_id")] = next((value for value in gallery if value), None)

        categories = await self._category_names(owner_id, docs)
        product_ids = [doc.get("product_id") for doc in docs if doc.get("product_id")]
        sales_counts = sales_rank_scores(await self._sales_counts(owner_id, store_id, product_ids))
        products = [
            shape_product(
                doc,
                categories.get(doc.get("category_id")),
                images.get(doc.get("product_id")),
                sales_count=sales_counts.get(str(doc.get("product_id") or ""), 0),
                show_stock_quantity=show_stock_quantity,
                images=galleries.get(doc.get("product_id")),
            )
            for doc in docs
        ]
        for product, doc in zip(products, docs):
            # Variantes WebP seulement pour les photos intégrées servies par Stockman :
            # une adresse externe garde son image telle quelle, sans srcset inventé.
            image = product.get("image") or ""
            if image.startswith("/api/public/ecommerce/") and "/image?" in image:
                product["image_srcset"] = product_image_srcset(
                    slug, doc.get("product_id"), doc.get("updated_at"))
            else:
                product["image_srcset"] = None
        return products

    async def list_products(
        self,
        owner_id: str,
        store_id: Optional[str],
        show_out_of_stock: bool,
        slug: str,
        inline_images: bool = False,
        show_stock_quantity: bool = True,
    ) -> Dict[str, Any]:
        """Catalogue public trié par nom. inline_images : photos recopiées telles quelles (aperçu privé,
        dont le site peut ne pas être en ligne et donc ne pas servir les photos par adresse)."""
        query = public_products_query(owner_id, store_id, show_out_of_stock)
        projection = dict(_LIST_FIELDS)
        if inline_images:
            projection["image"] = 1
            projection["images"] = 1
        docs = await self.db.products.find(query, projection).sort("name", 1).limit(PUBLIC_CATALOG_LIMIT).to_list(PUBLIC_CATALOG_LIMIT)
        total = len(docs)
        if total >= PUBLIC_CATALOG_LIMIT:
            total = await self.db.products.count_documents(query)
        products = await self._shape_docs(
            docs, query, owner_id, store_id, slug,
            inline_images=inline_images, show_stock_quantity=show_stock_quantity)
        return {"products": products, "total": total, "truncated": total > len(products)}

    async def _category_facets(self, owner_id: str, query: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Catégories du catalogue publié avec leur nombre de produits, pour les filtres."""
        counts: Dict[str, int] = {}
        if hasattr(self.db.products, "aggregate"):
            pipeline = [
                {"$match": query},
                {"$group": {"_id": "$category_id", "count": {"$sum": 1}}},
            ]
            rows = await self.db.products.aggregate(pipeline).to_list(500)
            counts = {str(row.get("_id")): int(row.get("count") or 0)
                      for row in rows if row.get("_id")}
        else:
            docs = await self.db.products.find(
                query, {"_id": 0, "category_id": 1}).to_list(PUBLIC_CATALOG_LIMIT)
            for doc in docs:
                if doc.get("category_id"):
                    key = str(doc["category_id"])
                    counts[key] = counts.get(key, 0) + 1
        if not counts:
            return []
        names = await self._category_names(
            owner_id, [{"category_id": key} for key in counts])
        facets = [{"name": names[key], "count": counts[key]}
                  for key in counts if names.get(key)]
        return sorted(facets, key=lambda item: item["name"].lower())

    async def list_page(
        self,
        owner_id: str,
        store_id: Optional[str],
        show_out_of_stock: bool,
        slug: str,
        *,
        query_text: str = "",
        category: Optional[str] = None,
        max_price: Optional[float] = None,
        in_stock_only: bool = False,
        sort: str = "name",
        offset: int = 0,
        limit: int = PUBLIC_PAGE_DEFAULT,
        show_stock_quantity: bool = True,
    ) -> Dict[str, Any]:
        """Une page du catalogue public, cherchée et filtrée côté serveur.

        La recherche ignore accents et casse, chaque mot doit se retrouver dans
        le nom, la description ou la catégorie. Réponse bornée à
        PUBLIC_PAGE_LIMIT produits, quel que soit le catalogue.
        """
        base_query = public_products_query(owner_id, store_id, show_out_of_stock)
        conditions: List[Dict[str, Any]] = list(base_query.get("$and") or [])
        if in_stock_only:
            conditions.append({"$or": [{"quantity": {"$gt": 0}},
                                       {"variants.quantity": {"$gt": 0}}]})
        if max_price is not None and max_price >= 0:
            conditions.append({"$or": [{"selling_price": {"$lte": max_price}},
                                       {"variants.selling_price": {"$lte": max_price}}]})
        if category:
            pattern = f"^{search_pattern(category.strip())}$"
            rows = await self.db.categories.find(
                {"user_id": owner_id, "name": {"$regex": pattern, "$options": "i"}},
                {"_id": 0, "category_id": 1}).to_list(50)
            ids = [row.get("category_id") for row in rows if row.get("category_id")]
            # Catégorie inconnue : page vide explicite, jamais tout le catalogue.
            conditions.append({"category_id": {"$in": ids}} if ids
                              else {"category_id": {"$in": ["__aucune__"]}})
        tokens = [token for token in re.split(r"\s+", str(query_text or "").strip()) if token][:6]
        for token in tokens:
            pattern = search_pattern(token[:60])
            if not pattern:
                continue
            rows = await self.db.categories.find(
                {"user_id": owner_id, "name": {"$regex": pattern, "$options": "i"}},
                {"_id": 0, "category_id": 1}).to_list(50)
            category_ids = [row.get("category_id") for row in rows if row.get("category_id")]
            options: List[Dict[str, Any]] = [
                {"name": {"$regex": pattern, "$options": "i"}},
                {"description": {"$regex": pattern, "$options": "i"}},
            ]
            if category_ids:
                options.append({"category_id": {"$in": category_ids}})
            conditions.append({"$or": options})
        query = {**base_query, "$and": conditions}
        sort_field, direction = {
            "name": ("name", 1),
            "price_asc": ("selling_price", 1),
            "price_desc": ("selling_price", -1),
            "newest": ("created_at", -1),
        }.get(sort, ("name", 1))
        limit = max(1, min(int(limit or PUBLIC_PAGE_DEFAULT), PUBLIC_PAGE_LIMIT))
        offset = max(0, min(int(offset or 0), 100000))
        total = await self.db.products.count_documents(query)
        docs = await (self.db.products.find(query, dict(_LIST_FIELDS))
                      .sort(sort_field, direction).skip(offset).limit(limit)
                      .to_list(limit))
        products = await self._shape_docs(
            docs, query, owner_id, store_id, slug,
            show_stock_quantity=show_stock_quantity)
        return {
            "products": products,
            "total": total,
            "offset": offset,
            "limit": limit,
            "has_more": offset + len(products) < total,
            "categories": await self._category_facets(owner_id, base_query),
        }

    def _selection_query(
        self, owner_id: str, store_id: Optional[str], show_out_of_stock: bool,
        product_ids: List[str], category_ids: List[str],
    ) -> Optional[Dict[str, Any]]:
        """Produits publiés d'une collection : choisis un par un ou par catégorie.

        Sans produit ni catégorie choisis, la collection est vide (None) :
        elle ne devient jamais « tout le catalogue ».
        """
        choices: List[Dict[str, Any]] = []
        if product_ids:
            choices.append({"product_id": {"$in": product_ids}})
        if category_ids:
            choices.append({"category_id": {"$in": category_ids}})
        if not choices:
            return None
        query = public_products_query(owner_id, store_id, show_out_of_stock)
        return {**query, "$and": list(query.get("$and") or []) + [{"$or": choices}]}

    async def count_selection(
        self, owner_id: str, store_id: Optional[str], show_out_of_stock: bool,
        product_ids: List[str], category_ids: List[str],
    ) -> int:
        """Nombre de produits publiés d'une collection, pour la vitrine."""
        query = self._selection_query(owner_id, store_id, show_out_of_stock, product_ids, category_ids)
        if query is None:
            return 0
        return await self.db.products.count_documents(query)

    async def list_selection_page(
        self,
        owner_id: str,
        store_id: Optional[str],
        show_out_of_stock: bool,
        slug: str,
        *,
        product_ids: List[str],
        category_ids: List[str],
        sort: str = "manual",
        offset: int = 0,
        limit: int = PUBLIC_PAGE_DEFAULT,
        show_stock_quantity: bool = True,
    ) -> Dict[str, Any]:
        """Une page des produits publiés d'une collection.

        Tri « manual » (défaut) : les produits choisis un par un dans
        l'ordre du commerçant, puis ceux des catégories choisies par nom.
        Les autres tris reprennent ceux du catalogue public.
        """
        limit = max(1, min(int(limit or PUBLIC_PAGE_DEFAULT), PUBLIC_PAGE_LIMIT))
        offset = max(0, min(int(offset or 0), 100000))
        empty = {"products": [], "total": 0, "offset": offset, "limit": limit, "has_more": False}
        query = self._selection_query(owner_id, store_id, show_out_of_stock, product_ids, category_ids)
        if query is None:
            return empty
        # Lecture légère des identifiants pour ordonner et paginer sans
        # charger les fiches ; bornée comme le catalogue public.
        rows = await self.db.products.find(
            query,
            {"_id": 0, "product_id": 1, "name": 1, "category_id": 1,
             "selling_price": 1, "created_at": 1},
        ).limit(PUBLIC_CATALOG_LIMIT).to_list(PUBLIC_CATALOG_LIMIT)
        if sort == "name":
            rows.sort(key=lambda row: str(row.get("name") or "").lower())
        elif sort == "price_asc":
            rows.sort(key=lambda row: (_number(row.get("selling_price")), str(row.get("name") or "").lower()))
        elif sort == "price_desc":
            rows.sort(key=lambda row: (-_number(row.get("selling_price")), str(row.get("name") or "").lower()))
        elif sort == "newest":
            rows.sort(key=lambda row: _iso_dt(row.get("created_at")) or "", reverse=True)
        else:
            manual_rank = {product_id: index for index, product_id in enumerate(product_ids)}
            rows.sort(key=lambda row: (
                0 if str(row.get("product_id")) in manual_rank else 1,
                manual_rank.get(str(row.get("product_id")), 0),
                str(row.get("name") or "").lower(),
            ))
        total = len(rows)
        page_ids = [row.get("product_id") for row in rows[offset:offset + limit]]
        if not page_ids:
            return {**empty, "total": total, "has_more": offset < total}
        docs = await self.db.products.find(
            {**query, "product_id": {"$in": page_ids}}, dict(_LIST_FIELDS),
        ).to_list(len(page_ids))
        by_id = {doc.get("product_id"): doc for doc in docs}
        ordered_docs = [by_id[product_id] for product_id in page_ids if product_id in by_id]
        products = await self._shape_docs(
            ordered_docs, query, owner_id, store_id, slug,
            show_stock_quantity=show_stock_quantity)
        return {
            "products": products,
            "total": total,
            "offset": offset,
            "limit": limit,
            "has_more": offset + len(products) < total,
        }

    async def get_product(
        self,
        owner_id: str,
        store_id: Optional[str],
        show_out_of_stock: bool,
        slug: str,
        product_id: str,
        show_stock_quantity: bool = True,
    ) -> Optional[Dict[str, Any]]:
        if not is_valid_product_id(product_id):
            return None
        query = {**public_products_query(owner_id, store_id, show_out_of_stock), "product_id": product_id}
        doc = await self.db.products.find_one(query, {**_LIST_FIELDS, "image": 1, "images": 1})
        if not doc:
            return None
        gallery: List[Optional[str]] = []
        for index, value in enumerate(doc.get("images") or []):
            kind = image_kind(value)
            gallery.append(
                product_image_path(slug, product_id, doc.get("updated_at"), index)
                if kind == "embedded" else value if kind == "external" else None
            )
        if not any(gallery):
            kind = image_kind(doc.get("image"))
            gallery = [
                product_image_path(slug, product_id, doc.get("updated_at"))
                if kind == "embedded" else doc.get("image") if kind == "external" else None
            ]
        image = next((value for value in gallery if value), None)
        categories = await self._category_names(owner_id, [doc])
        return shape_product(
            doc, categories.get(doc.get("category_id")), image,
            show_stock_quantity=show_stock_quantity, images=gallery,
        )

    async def read_image(
        self,
        owner_id: str,
        store_id: Optional[str],
        show_out_of_stock: bool,
        product_id: str,
        index: int = 0,
        width: Optional[int] = None,
    ) -> Optional[Dict[str, Any]]:
        """Photo d'un produit publié : {data, media_type, etag} ou {redirect} pour une adresse web.

        « index » choisit la photo dans la galerie ; 0 est la photo principale,
        y compris pour les anciennes fiches sans galerie.
        """
        if not is_valid_product_id(product_id) or index < 0:
            return None
        query = {**public_products_query(owner_id, store_id, show_out_of_stock), "product_id": product_id}
        doc = await self.db.products.find_one(query, {"_id": 0, "image": 1, "images": 1})
        gallery = (doc or {}).get("images") or []
        value = gallery[index] if index < len(gallery) else (doc or {}).get("image") if index == 0 else None
        kind = image_kind(value)
        if kind == "external":
            return {"redirect": value}
        if kind != "embedded":
            return None
        decoded = decode_embedded_image(value)
        if not decoded:
            return None
        data, media_type = decoded
        if width:
            resized = resize_product_image(data, int(width))
            if resized:
                data, media_type = resized
        return {"data": data, "media_type": media_type,
                "etag": hashlib.sha256(data).hexdigest()[:32]}

    async def sitemap_products(self, owner_id: str, store_id: Optional[str], show_out_of_stock: bool) -> List[Dict[str, Any]]:
        query = public_products_query(owner_id, store_id, show_out_of_stock)
        docs = await self.db.products.find(
            query,
            {"_id": 0, "product_id": 1, "name": 1, "updated_at": 1},
        ).sort("name", 1).limit(PUBLIC_CATALOG_LIMIT).to_list(PUBLIC_CATALOG_LIMIT)
        rows = []
        for doc in docs:
            updated_at = doc.get("updated_at")
            rows.append({
                "product_id": doc.get("product_id"),
                "updated_at": updated_at.isoformat() if isinstance(updated_at, datetime) else None,
            })
        return rows
