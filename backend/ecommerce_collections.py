"""Collections réelles et pages politiques de la boutique en ligne.

Une collection regroupe des produits choisis un par un (ordre manuel du
commerçant) et/ou toutes les catégories choisies. Elle a sa propre adresse
(« /collections/<slug> »), son image et ses textes de référencement.

Les pages politiques (conditions, confidentialité, retours, livraison,
mentions légales) ne contiennent que le texte saisi par le commerçant :
aucun modèle de texte n'est pré-rempli. Une page activée sans texte est
refusée, pour ne jamais publier une page vide.

Stockage sur le compte commercial :
- ``ecommerce_collections`` : liste de collections normalisées ;
- ``ecommerce_policies`` : dictionnaire des six pages politiques.

Chaque collection et chaque page porte ``updated_at``, posé par le serveur
quand le contenu change (jamais repris tel quel de la saisie), pour le plan
du site.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence

MAX_COLLECTIONS = 100
MAX_PRODUCT_IDS = 500
MAX_CATEGORY_IDS = 100
TITLE_MAX = 120
DESCRIPTION_MAX = 5000
SEO_TITLE_MAX = 160
SEO_DESCRIPTION_MAX = 320
SLUG_MAX = 80
IMAGE_URL_MAX = 2048
POLICY_TITLE_MAX = 160
POLICY_BODY_MAX = 50000

# Adresses que la vitrine utilise déjà : une collection ne peut pas les prendre.
RESERVED_COLLECTION_SLUGS = frozenset({
    "account", "admin", "api", "cart", "checkout", "collection", "collections",
    "compte", "contact", "feed", "legal", "panier", "policies", "policy",
    "privacy", "product", "products", "produit", "produits", "retours",
    "returns", "robots", "search", "shipping", "shop", "sitemap", "terms",
})

POLICY_KEYS = ("terms", "privacy", "returns", "shipping", "legal", "contact")
# Libellés par défaut des pages : ce sont des titres, jamais un texte de politique.
POLICY_DEFAULT_TITLES = {
    "terms": "Conditions générales de vente",
    "privacy": "Politique de confidentialité",
    "returns": "Retours et remboursements",
    "shipping": "Livraison",
    "legal": "Mentions légales",
    "contact": "Nous contacter",
}

_TEMPLATE_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,59}$")
# Texte encore à écrire par le commerçant : jamais publiable, même activé.
# « [À compléter] », « à compléter », « TODO », « XXX », « lorem ipsum »…
_PLACEHOLDER_RE = re.compile(
    r"(\[\s*à\s+compléter\s*\]|\bà\s+compléter\b|\[\s*a\s+completer\s*\]"
    r"|\btodo\b|\bxxx+\b|lorem\s+ipsum|\[\s*\.\.\.\s*\])",
    re.IGNORECASE,
)


def policy_placeholder(body: Any) -> bool:
    """Vrai si le texte contient encore un passage à compléter."""
    return bool(_PLACEHOLDER_RE.search(str(body or "")))
_LIGATURES = {"œ": "oe", "æ": "ae", "ß": "ss"}


class CollectionError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _text(value: Any, limit: int) -> str:
    return str(value or "").strip()[:limit]


def slugify(value: Any) -> str:
    """« Épicerie fine & Cie » devient « epicerie-fine-cie » (accents retirés)."""
    text = "".join(_LIGATURES.get(char, char) for char in str(value or "").strip().lower())
    text = "".join(
        char for char in unicodedata.normalize("NFKD", text)
        if not unicodedata.combining(char)
    )
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:SLUG_MAX].strip("-")


def _ids(value: Any, limit: int, label: str) -> List[str]:
    if isinstance(value, str):
        parts: List[Any] = re.split(r"[,;\n]", value)
    elif isinstance(value, Sequence):
        parts = list(value)
    else:
        parts = []
    out: List[str] = []
    for part in parts:
        item = _text(part, 80)
        if item and item not in out:
            out.append(item)
    if len(out) > limit:
        raise CollectionError(422, f"{label} : {limit} au maximum par collection.")
    return out


def _image_url(value: Any, title: str) -> Optional[str]:
    url = _text(value, IMAGE_URL_MAX + 1)
    if not url:
        return None
    if len(url) > IMAGE_URL_MAX:
        raise CollectionError(422, f"L'adresse de l'image de « {title} » est trop longue.")
    # Image hébergée (bibliothèque de médias Stockman ou adresse web du
    # commerçant) ; jamais une image intégrée en texte ni un schéma actif.
    if url.startswith("/") and not url.startswith("//"):
        return url
    if re.match(r"^https?://[^\s]+$", url):
        return url
    raise CollectionError(
        422, f"L'image de « {title} » doit être une adresse web (https://…) ou une image de la bibliothèque Stockman.")


def _sort_order(value: Any, title: str) -> int:
    if value is None or value == "":
        return 0
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        raise CollectionError(422, f"L'ordre d'affichage de « {title} » doit être un nombre entier.")
    return max(-10000, min(10000, number))


def _iso(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return moment.isoformat()
    text = str(value or "").strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.isoformat()


def _now_iso(now: Optional[datetime]) -> str:
    moment = now or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.isoformat()


def normalize_collections(
    raw: Any,
    *,
    previous: Optional[Sequence[Mapping[str, Any]]] = None,
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Collections saisies par le commerçant, validées et triées pour l'affichage.

    ``previous`` (collections déjà enregistrées) sert à garder ``updated_at``
    inchangé quand le contenu d'une collection n'a pas bougé ; sinon le
    serveur pose la date du jour. Sans ``previous`` (relecture d'un compte),
    la date enregistrée est conservée telle quelle.
    """
    entries = raw if isinstance(raw, list) else []
    if len(entries) > MAX_COLLECTIONS:
        raise CollectionError(422, f"{MAX_COLLECTIONS} collections au maximum.")
    previous_by_id = {
        str(item.get("id")): item for item in (previous or []) if isinstance(item, Mapping) and item.get("id")
    }
    collections: List[Dict[str, Any]] = []
    seen_slugs: Dict[str, str] = {}
    seen_ids = set()
    for entry in entries:
        if not isinstance(entry, Mapping):
            continue
        title = _text(entry.get("title"), TITLE_MAX)
        if not title:
            raise CollectionError(422, "Chaque collection doit avoir un titre affiché au client.")
        slug = slugify(entry.get("slug")) or slugify(title)
        if not slug:
            raise CollectionError(
                422, f"La collection « {title} » doit avoir une adresse (lettres et chiffres).")
        if slug in RESERVED_COLLECTION_SLUGS:
            raise CollectionError(
                422, f"L'adresse « {slug} » est réservée par la boutique : choisissez-en une autre pour « {title} ».")
        if slug in seen_slugs:
            raise CollectionError(
                422, f"L'adresse « {slug} » est déjà utilisée par la collection « {seen_slugs[slug]} ».")
        seen_slugs[slug] = title
        template = _text(entry.get("template"), 60).lower() or "default"
        if not _TEMPLATE_RE.match(template):
            raise CollectionError(422, f"Le modèle d'affichage de « {title} » est invalide.")
        collection_id = _text(entry.get("id"), 80) or f"col_{uuid.uuid4().hex[:10]}"
        if collection_id in seen_ids:
            collection_id = f"col_{uuid.uuid4().hex[:10]}"
        seen_ids.add(collection_id)
        collection: Dict[str, Any] = {
            "id": collection_id,
            "title": title,
            "slug": slug,
            "description": _text(entry.get("description"), DESCRIPTION_MAX) or None,
            "image_url": _image_url(entry.get("image_url"), title),
            "seo_title": _text(entry.get("seo_title"), SEO_TITLE_MAX) or None,
            "seo_description": _text(entry.get("seo_description"), SEO_DESCRIPTION_MAX) or None,
            "product_ids": _ids(entry.get("product_ids"), MAX_PRODUCT_IDS, "Produits choisis"),
            "category_ids": _ids(entry.get("category_ids"), MAX_CATEGORY_IDS, "Catégories choisies"),
            "sort_order": _sort_order(entry.get("sort_order"), title),
            "enabled": entry.get("enabled") is not False,
            "template": template,
        }
        before = previous_by_id.get(collection_id)
        if before is not None and all(before.get(key) == value for key, value in collection.items()):
            collection["updated_at"] = _iso(before.get("updated_at"))
        elif previous is None:
            collection["updated_at"] = _iso(entry.get("updated_at"))
        else:
            collection["updated_at"] = _now_iso(now)
        collections.append(collection)
    # Ordre d'affichage du commerçant, puis titre pour départager.
    collections.sort(key=lambda item: (item["sort_order"], item["title"].lower()))
    return collections


def collections_of(account: Mapping[str, Any]) -> List[Dict[str, Any]]:
    try:
        return normalize_collections(account.get("ecommerce_collections") or [])
    except CollectionError:
        return []


def normalize_policies(
    raw: Any,
    *,
    previous: Optional[Mapping[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Dict[str, Any]]:
    """Les six pages politiques, toujours toutes présentes dans la réponse.

    Une page activée doit avoir un texte : la vitrine ne publie jamais une
    page politique vide. ``updated_at`` suit la même règle que les
    collections (posé par le serveur quand le contenu change).
    """
    entries = raw if isinstance(raw, Mapping) else {}
    unknown = [key for key in entries if key not in POLICY_KEYS]
    if unknown:
        raise CollectionError(
            422, f"Page politique inconnue : « {unknown[0]} ». Pages possibles : {', '.join(POLICY_KEYS)}.")
    policies: Dict[str, Dict[str, Any]] = {}
    for key in POLICY_KEYS:
        entry = entries.get(key) if isinstance(entries.get(key), Mapping) else {}
        title = _text(entry.get("title"), POLICY_TITLE_MAX) or POLICY_DEFAULT_TITLES[key]
        body = str(entry.get("body") or "").strip()
        if len(body) > POLICY_BODY_MAX:
            raise CollectionError(
                422, f"Le texte de « {title} » est trop long ({POLICY_BODY_MAX} caractères au maximum).")
        enabled = entry.get("enabled") is True
        if enabled and not body:
            raise CollectionError(
                422, f"Saisissez le texte de « {title} » avant de l'afficher sur la boutique.")
        if enabled and policy_placeholder(body):
            raise CollectionError(
                422, f"« {title} » contient encore un passage « à compléter » : "
                     "remplacez-le par vos vraies conditions avant de l'afficher sur la boutique.")
        policy: Dict[str, Any] = {"title": title, "body": body, "enabled": enabled}
        before = (previous or {}).get(key) if isinstance((previous or {}).get(key), Mapping) else None
        if before is not None and all(before.get(field) == value for field, value in policy.items()):
            policy["updated_at"] = _iso(before.get("updated_at"))
        elif previous is None:
            policy["updated_at"] = _iso(entry.get("updated_at"))
        else:
            # Page jamais touchée (vide et masquée) : pas de date inventée.
            policy["updated_at"] = _now_iso(now) if (body or enabled or before is not None) else None
        policies[key] = policy
    return policies


def policies_of(account: Mapping[str, Any]) -> Dict[str, Dict[str, Any]]:
    raw = account.get("ecommerce_policies") or {}
    try:
        return normalize_policies(raw)
    except CollectionError:
        # Ancienne page activée avec un « à compléter » (ou texte vide) : elle
        # repasse masquée, le texte reste visible du commerçant pour le finir.
        if isinstance(raw, Mapping):
            cleaned = {
                key: ({**entry, "enabled": False}
                      if isinstance(entry, Mapping) and entry.get("enabled") is True
                      and (not str(entry.get("body") or "").strip() or policy_placeholder(entry.get("body")))
                      else entry)
                for key, entry in raw.items()
            }
            try:
                return normalize_policies(cleaned)
            except CollectionError:
                pass
        return normalize_policies({})


def select_products(
    collection: Mapping[str, Any],
    products: Sequence[Mapping[str, Any]],
) -> List[Mapping[str, Any]]:
    """Produits d'une collection, dans l'ordre manuel du commerçant.

    D'abord les produits choisis un par un, dans l'ordre saisi, puis les
    produits des catégories choisies (ordre de la liste reçue, triée par nom
    par l'appelant), sans doublon. Sans produit ni catégorie choisis, la
    collection est vide : elle ne devient jamais « tout le catalogue ».
    """
    by_id = {str(product.get("product_id")): product for product in products if product.get("product_id")}
    category_ids = {str(item) for item in (collection.get("category_ids") or [])}
    selected: List[Mapping[str, Any]] = []
    seen = set()
    for product_id in collection.get("product_ids") or []:
        product = by_id.get(str(product_id))
        if product is not None and str(product_id) not in seen:
            seen.add(str(product_id))
            selected.append(product)
    for product in products:
        product_id = str(product.get("product_id") or "")
        if product_id and product_id not in seen and str(product.get("category_id") or "") in category_ids:
            seen.add(product_id)
            selected.append(product)
    return selected


def find_public_collection(
    collections: Sequence[Mapping[str, Any]],
    slug: Any,
) -> Optional[Dict[str, Any]]:
    """Collection activée à cette adresse, sinon None (désactivée = introuvable)."""
    wanted = slugify(slug)
    if not wanted:
        return None
    for collection in collections:
        if collection.get("enabled") is not False and collection.get("slug") == wanted:
            return dict(collection)
    return None


def public_collection_view(
    collection: Mapping[str, Any],
    product_count: Optional[int] = None,
) -> Dict[str, Any]:
    """Ce que la vitrine reçoit : ni la liste brute des produits, ni les catégories internes."""
    return {
        "id": collection.get("id"),
        "title": collection.get("title"),
        "slug": collection.get("slug"),
        "description": collection.get("description"),
        "image_url": collection.get("image_url"),
        "seo_title": collection.get("seo_title"),
        "seo_description": collection.get("seo_description"),
        "template": collection.get("template") or "default",
        "sort_order": collection.get("sort_order") or 0,
        "product_count": product_count,
        "updated_at": collection.get("updated_at"),
    }


def public_collections_view(
    collections: Sequence[Mapping[str, Any]],
    product_counts: Optional[Mapping[str, int]] = None,
) -> List[Dict[str, Any]]:
    counts = product_counts or {}
    return [
        public_collection_view(collection, counts.get(str(collection.get("id"))))
        for collection in collections
        if collection.get("enabled") is not False
    ]


def public_policies_view(policies: Mapping[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Pages activées avec leur texte, dans l'ordre fixe des cinq pages."""
    view: Dict[str, Dict[str, Any]] = {}
    for key in POLICY_KEYS:
        policy = policies.get(key) if isinstance(policies.get(key), Mapping) else {}
        body = str(policy.get("body") or "").strip()
        if policy.get("enabled") is True and body and not policy_placeholder(body):
            view[key] = {
                "key": key,
                "title": policy.get("title") or POLICY_DEFAULT_TITLES[key],
                "body": body,
                "updated_at": policy.get("updated_at"),
            }
    return view


def sitemap_entries(account: Mapping[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    """Collections et pages activées pour le plan du site, avec leurs dates."""
    return {
        "collections": [
            {"slug": collection.get("slug"), "updated_at": collection.get("updated_at")}
            for collection in collections_of(account)
            if collection.get("enabled") is not False
        ],
        "policies": [
            {"key": key, "slug": key, "updated_at": policy.get("updated_at")}
            for key, policy in public_policies_view(policies_of(account)).items()
        ],
    }
