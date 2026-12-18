"""Variantes produit (taille, couleur…) et galerie de photos.

Modèle retenu après comparaison des documentations officielles Shopify,
WooCommerce et Wix (voir docs/VARIANTES_ET_GALERIE.md) :

- jusqu'à 3 options par produit (comme Shopify), chacune avec ses valeurs ;
- une variante est une combinaison de valeurs, avec son prix, son stock,
  son SKU, son code-barres et une photo choisie dans la galerie du produit ;
- la galerie compte jusqu'à 10 photos, enregistrées dans la fiche produit
  (la première reste recopiée dans « image » pour les anciens clients).

Compatibilité ascendante stricte : un produit sans options ni galerie garde
exactement son comportement actuel, et les anciennes variantes « plates »
(un simple nom, sans valeurs d'options) restent valables telles quelles.
Le stock du produit est toujours la somme des stocks de ses variantes.

Ce module ne fait que normaliser et valider ; il ne touche pas la base.
Toute erreur lève VariantError avec un message affichable au commerçant.
"""

from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Mapping, Optional, Sequence

MAX_OPTIONS = 3
MAX_OPTION_VALUES = 50
MAX_VARIANTS = 100
MAX_IMAGES = 10
MAX_OPTION_NAME = 50
MAX_OPTION_VALUE = 80
MAX_VARIANT_NAME = 160
MAX_SKU = 80
# Une photo compressée par Stockman (800 px) pèse quelques dizaines de Ko ;
# au-delà de cette taille de texte, la photo n'est pas acceptée dans la galerie.
MAX_IMAGE_CHARS = 2_500_000

_IMAGE_RE = re.compile(r"^(data:image/(?:jpeg|jpg|png|webp|gif);base64,|https?://)", re.IGNORECASE)


class VariantError(ValueError):
    """Données de variantes ou de galerie refusées, message pour le commerçant."""


def _clean_text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit].strip()


def _number(value: Any, field: str) -> float:
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        raise VariantError(f"Valeur numérique invalide pour {field}.")
    if not math.isfinite(number):
        raise VariantError(f"Valeur numérique invalide pour {field}.")
    return number


def normalize_options(raw: Any) -> List[Dict[str, Any]]:
    """Options du produit : [{name, values}] nettoyées, doublons retirés.

    Une option sans valeur est retirée ; plus de 3 options est refusé.
    """
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise VariantError("Les options du produit sont illisibles.")
    options: List[Dict[str, Any]] = []
    seen_names = set()
    for entry in raw:
        if not isinstance(entry, Mapping):
            raise VariantError("Une option du produit est illisible.")
        name = _clean_text(entry.get("name"), MAX_OPTION_NAME)
        if not name:
            continue
        key = name.casefold()
        if key in seen_names:
            raise VariantError(f"L'option « {name} » est en double.")
        seen_names.add(key)
        raw_values = entry.get("values") or []
        if not isinstance(raw_values, list):
            raise VariantError(f"Les valeurs de l'option « {name} » sont illisibles.")
        values: List[str] = []
        seen_values = set()
        for raw_value in raw_values:
            value = _clean_text(raw_value, MAX_OPTION_VALUE)
            if not value or value.casefold() in seen_values:
                continue
            seen_values.add(value.casefold())
            values.append(value)
        if not values:
            continue
        if len(values) > MAX_OPTION_VALUES:
            raise VariantError(f"L'option « {name} » dépasse {MAX_OPTION_VALUES} valeurs.")
        options.append({"name": name, "values": values})
    if len(options) > MAX_OPTIONS:
        raise VariantError(f"Un produit peut avoir au maximum {MAX_OPTIONS} options (par exemple Taille et Couleur).")
    return options


def normalize_images(raw: Any, legacy_image: Any = None) -> List[str]:
    """Galerie du produit : adresses web ou photos enregistrées, sans doublon.

    Sans galerie fournie, l'ancienne photo unique devient la galerie.
    """
    values: List[Any] = []
    if isinstance(raw, list):
        values = list(raw)
    elif raw:
        raise VariantError("La galerie de photos est illisible.")
    if not values and legacy_image:
        values = [legacy_image]
    images: List[str] = []
    for value in values:
        image = str(value or "").strip()
        if not image or image in images:
            continue
        if len(image) > MAX_IMAGE_CHARS or not _IMAGE_RE.match(image):
            raise VariantError("Une photo du produit est illisible ou trop lourde. Choisissez une autre photo.")
        images.append(image)
    if len(images) > MAX_IMAGES:
        raise VariantError(f"Un produit peut avoir au maximum {MAX_IMAGES} photos.")
    return images


def variant_label(option_values: Sequence[str]) -> str:
    return " / ".join(option_values)


def normalize_variants(
    raw: Any,
    options: Sequence[Mapping[str, Any]],
    *,
    image_count: int = 0,
    parent_sku: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Variantes nettoyées et vérifiées contre les options et la galerie.

    - Avec des options, chaque variante porte une valeur par option, choisie
      parmi les valeurs déclarées ; son nom est la combinaison (« M / Rouge »).
    - Sans options, les anciennes variantes plates gardent leur nom libre.
    - SKU et code-barres, quand ils sont saisis, sont uniques dans le produit.
    """
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise VariantError("Les variantes du produit sont illisibles.")
    if len(raw) > MAX_VARIANTS:
        raise VariantError(f"Un produit peut avoir au maximum {MAX_VARIANTS} variantes.")

    option_values_allowed = [
        {str(value).casefold(): str(value) for value in option.get("values") or []}
        for option in options
    ]
    variants: List[Dict[str, Any]] = []
    seen_combinations = set()
    seen_codes: Dict[str, str] = {}
    if parent_sku:
        seen_codes[str(parent_sku).strip().casefold()] = "le SKU du produit"
    for entry in raw:
        if not isinstance(entry, Mapping):
            raise VariantError("Une variante du produit est illisible.")
        raw_values = entry.get("option_values") or []
        if not isinstance(raw_values, list):
            raise VariantError("Les valeurs d'une variante sont illisibles.")
        option_values = [_clean_text(value, MAX_OPTION_VALUE) for value in raw_values]
        option_values = [value for value in option_values if value]
        name = _clean_text(entry.get("name"), MAX_VARIANT_NAME)
        if options:
            if len(option_values) != len(options):
                raise VariantError(
                    "Chaque variante doit choisir une valeur pour chaque option "
                    f"({', '.join(str(option.get('name')) for option in options)})."
                )
            canonical_values = []
            for index, value in enumerate(option_values):
                canonical = option_values_allowed[index].get(value.casefold())
                if canonical is None:
                    raise VariantError(
                        f"« {value} » n'est pas une valeur de l'option « {options[index].get('name')} »."
                    )
                canonical_values.append(canonical)
            option_values = canonical_values
            name = variant_label(option_values)
        elif option_values:
            raise VariantError("Déclarez d'abord les options du produit avant les valeurs de variante.")
        if not name:
            raise VariantError("Chaque variante doit avoir un nom.")
        combination = tuple(value.casefold() for value in option_values) or (name.casefold(),)
        if combination in seen_combinations:
            raise VariantError(f"La variante « {name} » est en double.")
        seen_combinations.add(combination)

        quantity = _number(entry.get("quantity"), "le stock de la variante")
        if quantity < 0:
            raise VariantError(f"Le stock de la variante « {name} » ne peut pas être négatif.")
        selling_price = entry.get("selling_price")
        purchase_price = entry.get("purchase_price")
        compare_at_price = entry.get("compare_at_price")
        weight_kg = entry.get("weight_kg")
        selling_price = None if selling_price is None else _number(selling_price, "le prix de la variante")
        purchase_price = None if purchase_price is None else _number(purchase_price, "le coût de la variante")
        if selling_price is not None and selling_price < 0:
            raise VariantError(f"Le prix de la variante « {name} » ne peut pas être négatif.")
        if purchase_price is not None and purchase_price < 0:
            raise VariantError(f"Le coût de la variante « {name} » ne peut pas être négatif.")
        compare_at_price = None if compare_at_price is None else _number(compare_at_price, "le prix barré de la variante")
        if compare_at_price is not None and compare_at_price < 0:
            raise VariantError(f"Le prix barré de la variante « {name} » ne peut pas être négatif.")
        weight_kg = None if weight_kg is None else _number(weight_kg, "le poids de la variante")
        if weight_kg is not None and weight_kg < 0:
            raise VariantError(f"Le poids de la variante « {name} » ne peut pas être négatif.")

        sku = _clean_text(entry.get("sku"), MAX_SKU) or None
        barcode = _clean_text(entry.get("barcode"), MAX_SKU) or None
        for code in (sku, barcode):
            if not code:
                continue
            owner = seen_codes.get(code.casefold())
            if owner:
                raise VariantError(f"Le code « {code} » est déjà utilisé par {owner}.")
            seen_codes[code.casefold()] = f"la variante « {name} »"

        image_index = entry.get("image_index")
        if image_index is not None:
            try:
                image_index = int(image_index)
            except (TypeError, ValueError):
                raise VariantError(f"La photo de la variante « {name} » est illisible.")
            if image_index < 0 or image_index >= max(image_count, 0):
                # La photo choisie a été retirée de la galerie : la variante
                # retombe sur la photo principale plutôt que de bloquer.
                image_index = None

        variant_id = _clean_text(entry.get("variant_id"), 80)
        variants.append({
            "variant_id": variant_id,
            "name": name,
            "option_values": option_values,
            "sku": sku,
            "barcode": barcode,
            "quantity": quantity,
            "purchase_price": purchase_price,
            "selling_price": selling_price,
            "compare_at_price": compare_at_price,
            "weight_kg": weight_kg,
            "image_index": image_index,
            "is_active": entry.get("is_active") is not False,
        })
    return variants


def active_variants(product: Mapping[str, Any]) -> List[Dict[str, Any]]:
    return [
        dict(variant)
        for variant in (product.get("variants") or [])
        if isinstance(variant, Mapping) and variant.get("is_active") is not False
    ]


def find_variant(product: Mapping[str, Any], variant_id: Any) -> Optional[Dict[str, Any]]:
    wanted = str(variant_id or "").strip()
    if not wanted:
        return None
    for variant in active_variants(product):
        if str(variant.get("variant_id") or "") == wanted:
            return variant
    return None


def variant_selling_price(product: Mapping[str, Any], variant: Mapping[str, Any]) -> float:
    price = variant.get("selling_price")
    if price is None:
        price = product.get("selling_price")
    return _number(price, "le prix de la variante")


def variant_purchase_price(product: Mapping[str, Any], variant: Mapping[str, Any]) -> float:
    price = variant.get("purchase_price")
    if price is None:
        price = product.get("purchase_price")
    return _number(price, "le coût de la variante")


def variant_compare_at_price(product: Mapping[str, Any], variant: Mapping[str, Any]) -> Optional[float]:
    """Prix barré saisi, seulement s'il dépasse le prix de vente effectif."""
    raw = variant.get("compare_at_price")
    if raw is None:
        raw = product.get("compare_at_price")
    if raw is None:
        return None
    compare = _number(raw, "le prix barré")
    return compare if compare > variant_selling_price(product, variant) else None


def variant_weight_kg(product: Mapping[str, Any], variant: Mapping[str, Any]) -> Optional[float]:
    raw = variant.get("weight_kg")
    if raw is None:
        raw = product.get("weight_kg")
    if raw is None:
        return None
    weight = _number(raw, "le poids")
    return weight if weight > 0 else None


def product_weight_kg(product: Mapping[str, Any], variant: Optional[Mapping[str, Any]] = None) -> Optional[float]:
    if variant:
        return variant_weight_kg(product, variant)
    raw = product.get("weight_kg")
    if raw is None:
        return None
    weight = _number(raw, "le poids")
    return weight if weight > 0 else None


def product_compare_at_price(product: Mapping[str, Any]) -> Optional[float]:
    raw = product.get("compare_at_price")
    if raw is None:
        return None
    compare = _number(raw, "le prix barré")
    selling = _number(product.get("selling_price"), "le prix du produit")
    return compare if compare > selling > 0 else None


def public_variants(product: Mapping[str, Any], *, show_stock_quantity: bool = True, purchase_cap: float = 20) -> List[Dict[str, Any]]:
    """Variantes publiables : prix effectif et disponibilité, sans coût ni SKU interne.

    Stock masqué : même plafond d'achat constant que le produit, pour ne pas
    révéler le stock réel d'une variante.
    """
    result = []
    for variant in active_variants(product):
        price = variant_selling_price(product, variant)
        if price <= 0:
            continue
        quantity = _number(variant.get("quantity"), "le stock de la variante")
        available = quantity > 0
        public_quantity = quantity if show_stock_quantity else (float(purchase_cap) if available else 0.0)
        result.append({
            "variant_id": variant.get("variant_id"),
            "name": variant.get("name"),
            "option_values": list(variant.get("option_values") or []),
            "selling_price": price,
            "compare_at_price": variant_compare_at_price(product, variant),
            "weight_kg": variant_weight_kg(product, variant),
            "quantity": public_quantity,
            "available": available,
            "image_index": variant.get("image_index"),
        })
    return result


def normalize_product_commerce(payload: Dict[str, Any], *, current: Optional[Mapping[str, Any]] = None) -> Dict[str, Any]:
    """Applique options, variantes et galerie à une fiche produit en écriture.

    « payload » est la fiche complète à enregistrer (création ou résultat de
    la fusion avec la fiche actuelle). La fonction renvoie les champs à jour :
    options, variants, has_variants, images, image, quantity, selling_price.
    Les identifiants de variantes absents ou temporaires sont remplacés par
    l'appelant, qui connaît le format d'identifiant du produit.
    """
    current = current or {}
    options = normalize_options(payload.get("options", current.get("options")))
    images = normalize_images(payload.get("images"), payload.get("image"))
    variants = normalize_variants(
        payload.get("variants"),
        options,
        image_count=len(images),
        parent_sku=payload.get("sku"),
    )
    has_variants = bool(variants)
    result = dict(payload)
    result["options"] = options if has_variants else []
    result["variants"] = variants
    result["has_variants"] = has_variants
    result["images"] = images
    result["image"] = images[0] if images else None
    # Compteur léger pour les agrégats, sans charger les photos.
    result["image_count"] = len(images)
    if has_variants:
        # Le stock du produit est la somme des variantes, jamais un second compteur.
        result["quantity"] = sum(variant["quantity"] for variant in variants)
        # Prix d'appel du produit : le plus petit prix de variante, pour que la
        # fiche et la boutique affichent un prix réel même si le prix du produit
        # n'a pas été saisi. Un prix produit saisi par le commerçant est gardé.
        if _number(result.get("selling_price"), "le prix du produit") <= 0:
            prices = [
                variant_selling_price({**result, "selling_price": 0}, variant)
                for variant in variants
                if variant.get("is_active") is not False
            ]
            positive = [price for price in prices if price > 0]
            if positive:
                result["selling_price"] = min(positive)
    for field, label in (("compare_at_price", "le prix barré"), ("weight_kg", "le poids")):
        raw = result.get(field, current.get(field))
        if raw is None or raw == "":
            result[field] = None
        else:
            number = _number(raw, label)
            if number < 0:
                raise VariantError(f"{label.capitalize()} ne peut pas être négatif.")
            result[field] = number or None
    return result


def variant_summary(products: Sequence[Mapping[str, Any]]) -> Dict[str, Any]:
    """Suivi commerçant : variantes en rupture ou faibles, à partir des fiches."""
    with_variants = 0
    total = 0
    out_of_stock = 0
    low: List[Dict[str, Any]] = []
    for product in products:
        variants = active_variants(product)
        if not variants:
            continue
        with_variants += 1
        min_stock = _number(product.get("min_stock"), "le stock minimum")
        for variant in variants:
            total += 1
            quantity = _number(variant.get("quantity"), "le stock de la variante")
            if quantity <= 0:
                out_of_stock += 1
            if quantity <= 0 or (min_stock > 0 and quantity <= min_stock):
                low.append({
                    "product_id": product.get("product_id"),
                    "product_name": product.get("name"),
                    "variant_id": variant.get("variant_id"),
                    "variant_name": variant.get("name"),
                    "sku": variant.get("sku"),
                    "quantity": quantity,
                })
    low.sort(key=lambda row: (row["quantity"], str(row["product_name"] or ""), str(row["variant_name"] or "")))
    return {
        "products_with_variants": with_variants,
        "variants_total": total,
        "variants_out_of_stock": out_of_stock,
        "low_stock_variants": low[:5],
    }


def platform_aggregates(products: Sequence[Mapping[str, Any]]) -> Dict[str, Any]:
    """Agrégats plateforme seulement : aucun détail par commerçant ou produit."""
    with_variants = 0
    with_options = 0
    with_gallery = 0
    variants_total = 0
    for product in products:
        variants = active_variants(product)
        if variants:
            with_variants += 1
            variants_total += len(variants)
        if product.get("options"):
            with_options += 1
        images = product.get("images")
        count = product.get("image_count")
        if (isinstance(count, (int, float)) and count > 1) or (isinstance(images, list) and len(images) > 1):
            with_gallery += 1
    return {
        "products_with_variants": with_variants,
        "products_with_options": with_options,
        "products_with_gallery": with_gallery,
        "variants_total": variants_total,
    }
