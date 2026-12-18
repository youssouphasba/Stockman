// Sélection d'une variante sur la fiche produit : logique pure, partagée par
// la vitrine Basic et les modèles à sections, testée sans navigateur.
import type { StorefrontProduct, StorefrontVariant } from './types';

export function hasVariants(product: StorefrontProduct): boolean {
    return Boolean(product.variants && product.variants.length > 0);
}

// Clé de ligne de panier : un produit simple garde son identifiant (les
// paniers déjà gardés sur l'appareil restent valables), une variante ajoute
// le sien après « :: ».
export function cartKey(product: Pick<StorefrontProduct, 'product_id' | 'variant_id'>): string {
    return product.variant_id ? `${product.product_id}::${product.variant_id}` : product.product_id;
}

export function parseCartKey(key: string): { productId: string; variantId: string | null } {
    const separator = key.indexOf('::');
    if (separator < 0) return { productId: key, variantId: null };
    return { productId: key.slice(0, separator), variantId: key.slice(separator + 2) || null };
}

// Produit tel qu'il entre au panier quand une variante est choisie : prix,
// stock et photo de la variante, nom du produit inchangé.
export function withVariant(product: StorefrontProduct, variant: StorefrontVariant): StorefrontProduct {
    return {
        ...product,
        variant_id: variant.variant_id,
        variant_name: variant.name,
        selling_price: variant.selling_price,
        compare_at_price: variant.compare_at_price ?? null,
        weight_kg: variant.weight_kg ?? product.weight_kg ?? null,
        quantity: variant.quantity,
        available: variant.available,
        image: variant.image || product.image,
    };
}

export function defaultVariant(product: StorefrontProduct): StorefrontVariant | null {
    const variants = product.variants || [];
    return variants.find((variant) => variant.available) || variants[0] || null;
}

export function selectionFromVariant(
    product: StorefrontProduct,
    variant: StorefrontVariant | null,
): Record<string, string> {
    const selection: Record<string, string> = {};
    (product.options || []).forEach((option, index) => {
        const value = variant?.option_values?.[index];
        if (value) selection[option.name] = value;
    });
    return selection;
}

export function findVariant(
    product: StorefrontProduct,
    selection: Record<string, string>,
): StorefrontVariant | null {
    const options = product.options || [];
    if (options.length === 0) return defaultVariant(product);
    return (product.variants || []).find((variant) =>
        options.every((option, index) => variant.option_values?.[index] === selection[option.name]),
    ) || null;
}

// Une valeur est proposable si une variante disponible la porte, compte tenu
// des autres options déjà choisies. Sans options structurées (anciennes
// variantes plates), le choix se fait directement dans la liste des variantes.
export function valueAvailable(
    product: StorefrontProduct,
    selection: Record<string, string>,
    optionIndex: number,
    value: string,
): boolean {
    const options = product.options || [];
    return (product.variants || []).some((variant) => {
        if (!variant.available) return false;
        return options.every((option, index) => {
            if (index === optionIndex) return variant.option_values?.[index] === value;
            const chosen = selection[option.name];
            return !chosen || variant.option_values?.[index] === chosen;
        });
    });
}

// Après un changement d'option, garder la combinaison si elle existe ;
// sinon basculer vers la première variante disponible qui porte la valeur
// choisie, pour ne jamais laisser le client sur une combinaison impossible.
export function chooseValue(
    product: StorefrontProduct,
    selection: Record<string, string>,
    optionName: string,
    value: string,
): { selection: Record<string, string>; variant: StorefrontVariant | null } {
    const next = { ...selection, [optionName]: value };
    const exact = findVariant(product, next);
    if (exact) return { selection: next, variant: exact };
    const optionIndex = (product.options || []).findIndex((option) => option.name === optionName);
    const fallback = (product.variants || []).find(
        (variant) => variant.available && variant.option_values?.[optionIndex] === value,
    ) || (product.variants || []).find(
        (variant) => variant.option_values?.[optionIndex] === value,
    ) || null;
    return { selection: selectionFromVariant(product, fallback), variant: fallback };
}

export function priceRange(product: StorefrontProduct): { min: number; max: number } | null {
    const prices = (product.variants || []).map((variant) => variant.selling_price).filter((price) => price > 0);
    if (prices.length === 0) return null;
    return { min: Math.min(...prices), max: Math.max(...prices) };
}
