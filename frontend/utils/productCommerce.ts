// Édition des options, variantes et photos d'un produit : logique pure,
// partagée par le formulaire mobile et testée sans appareil.
// Le serveur revérifie tout (backend/product_variants.py) ; ici on prépare
// une fiche cohérente : combinaisons générées depuis les options, prix et
// stock conservés par combinaison, photo de variante suivie dans la galerie.

export type ProductOptionDraft = {
    name: string;
    // Valeurs saisies séparées par des virgules, ex. « S, M, L ».
    valuesText: string;
};

export type ProductOption = {
    name: string;
    values: string[];
};

export type ProductVariantDraft = {
    variant_id?: string;
    name: string;
    option_values?: string[];
    sku?: string | null;
    barcode?: string | null;
    quantity: number;
    purchase_price?: number | null;
    selling_price?: number | null;
    compare_at_price?: number | null;
    weight_kg?: number | null;
    image_index?: number | null;
    is_active?: boolean;
};

export const MAX_PRODUCT_OPTIONS = 3;
export const MAX_PRODUCT_VARIANTS = 100;
export const MAX_PRODUCT_IMAGES = 10;

export function parseOptionValues(valuesText: string): string[] {
    const values: string[] = [];
    const seen = new Set<string>();
    for (const raw of String(valuesText || '').split(',')) {
        const value = raw.replace(/\s+/g, ' ').trim();
        if (!value || seen.has(value.toLowerCase())) continue;
        seen.add(value.toLowerCase());
        values.push(value);
    }
    return values;
}

export function optionsFromDrafts(drafts: ProductOptionDraft[]): ProductOption[] {
    const options: ProductOption[] = [];
    const seen = new Set<string>();
    for (const draft of drafts || []) {
        const name = String(draft.name || '').replace(/\s+/g, ' ').trim();
        const values = parseOptionValues(draft.valuesText);
        if (!name || values.length === 0 || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        options.push({ name, values });
    }
    return options.slice(0, MAX_PRODUCT_OPTIONS);
}

export function optionDraftsFromProduct(options: any): ProductOptionDraft[] {
    if (!Array.isArray(options)) return [];
    return options
        .filter((option) => option && typeof option.name === 'string')
        .map((option) => ({
            name: option.name,
            valuesText: Array.isArray(option.values) ? option.values.join(', ') : '',
        }));
}

// Nombre de combinaisons sans les générer : sert à prévenir avant le plafond.
export function combinationCount(options: ProductOption[]): number {
    if (options.length === 0) return 0;
    return options.reduce((total, option) => total * option.values.length, 1);
}

export function variantCombinations(options: ProductOption[]): string[][] {
    let combinations: string[][] = [[]];
    for (const option of options) {
        const next: string[][] = [];
        for (const combination of combinations) {
            for (const value of option.values) {
                next.push([...combination, value]);
            }
        }
        combinations = next;
    }
    return options.length === 0 ? [] : combinations;
}

const combinationKey = (values: string[]) => values.map((value) => value.toLowerCase()).join('\u0000');

// Régénère les variantes depuis les options en conservant, pour chaque
// combinaison déjà connue, son identifiant, son prix, son coût, son stock,
// ses codes, sa photo et son état actif. Une ancienne variante plate dont le
// nom correspond à la combinaison (« M / Rouge ») est reprise aussi.
// Renvoie null si les options dépassent le plafond de variantes.
export function regenerateVariants(
    options: ProductOption[],
    existing: ProductVariantDraft[],
    defaults: { selling_price?: number | null; purchase_price?: number | null } = {},
): ProductVariantDraft[] | null {
    if (options.length === 0) return null;
    if (combinationCount(options) > MAX_PRODUCT_VARIANTS) return null;
    const byCombination = new Map<string, ProductVariantDraft>();
    const byName = new Map<string, ProductVariantDraft>();
    for (const variant of existing || []) {
        if (Array.isArray(variant.option_values) && variant.option_values.length > 0) {
            byCombination.set(combinationKey(variant.option_values), variant);
        }
        if (variant.name) byName.set(variant.name.toLowerCase(), variant);
    }
    return variantCombinations(options).map((values) => {
        const name = values.join(' / ');
        const known = byCombination.get(combinationKey(values)) || byName.get(name.toLowerCase());
        if (known) {
            return { ...known, name, option_values: values };
        }
        return {
            name,
            option_values: values,
            sku: null,
            barcode: null,
            quantity: 0,
            selling_price: defaults.selling_price && defaults.selling_price > 0 ? defaults.selling_price : null,
            purchase_price: defaults.purchase_price && defaults.purchase_price > 0 ? defaults.purchase_price : null,
            image_index: null,
            is_active: true,
        };
    });
}

export function variantsTotalQuantity(variants: ProductVariantDraft[]): number {
    return (variants || []).reduce((total, variant) => total + (Number(variant.quantity) || 0), 0);
}

// Retirer une photo de la galerie : les variantes qui la montraient
// retombent sur la photo principale, les autres suivent leur photo.
export function removeGalleryImage(
    images: string[],
    variants: ProductVariantDraft[],
    index: number,
): { images: string[]; variants: ProductVariantDraft[] } {
    return {
        images: images.filter((_, i) => i !== index),
        variants: (variants || []).map((variant) => {
            if (variant.image_index == null) return variant;
            if (variant.image_index === index) return { ...variant, image_index: null };
            if (variant.image_index > index) return { ...variant, image_index: variant.image_index - 1 };
            return variant;
        }),
    };
}

// Mettre une photo en première position (photo principale) sans perdre
// la photo choisie par chaque variante.
export function makeGalleryImagePrimary(
    images: string[],
    variants: ProductVariantDraft[],
    index: number,
): { images: string[]; variants: ProductVariantDraft[] } {
    if (index <= 0 || index >= images.length) return { images, variants };
    const nextImages = [images[index], ...images.filter((_, i) => i !== index)];
    return {
        images: nextImages,
        variants: (variants || []).map((variant) => {
            if (variant.image_index == null) return variant;
            if (variant.image_index === index) return { ...variant, image_index: 0 };
            if (variant.image_index < index) return { ...variant, image_index: variant.image_index + 1 };
            return variant;
        }),
    };
}
