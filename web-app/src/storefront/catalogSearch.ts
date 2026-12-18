// Recherche et filtres du catalogue public, partagés par les modèles à sections et Stockman Basic.
// La recherche ignore les accents et la casse, et chaque mot saisi doit se retrouver dans le nom,
// la description ou la catégorie : « cafe moulu » trouve « Café en grains, moulu sur demande ».

export type SearchableProduct = {
    product_id: string;
    name: string;
    description?: string | null;
    category?: string | null;
    selling_price: number;
    available: boolean;
    sales_count?: number;
};

export function normalizeSearchText(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .toLowerCase()
        .replace(/['’`]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function matchesProductSearch(product: SearchableProduct, query: string): boolean {
    const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
    if (tokens.length === 0) return true;
    const haystack = normalizeSearchText([product.name, product.description, product.category].filter(Boolean).join(' '));
    return tokens.every((token) => haystack.includes(token));
}

export type CatalogFilters = {
    query?: string;
    category?: string | null;
    // Prix maximum saisi par le client ; null ou absent : aucun plafond.
    maxPrice?: number | null;
    inStockOnly?: boolean;
};

export function filterCatalogProducts<T extends SearchableProduct>(products: T[], filters: CatalogFilters): T[] {
    const maxPrice = typeof filters.maxPrice === 'number' && Number.isFinite(filters.maxPrice) && filters.maxPrice >= 0
        ? filters.maxPrice
        : null;
    return products.filter((product) => (
        (!filters.category || product.category === filters.category)
        && (maxPrice === null || product.selling_price <= maxPrice)
        && (!filters.inStockOnly || product.available)
        && matchesProductSearch(product, filters.query || '')
    ));
}

// Nombre de produits par catégorie, pour les compteurs des filtres.
export function categoryCounts(products: SearchableProduct[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const product of products) {
        if (product.category) counts.set(product.category, (counts.get(product.category) || 0) + 1);
    }
    return counts;
}

// Produits de la même catégorie que la fiche ouverte, disponibles d'abord, puis par rang de ventes
// (sales_count public est un rang, pas un nombre de ventes), puis par nom. Sans catégorie : aucun.
export function relatedProducts<T extends SearchableProduct>(products: T[], product: T, limit = 4): T[] {
    const category = normalizeSearchText(product.category || '');
    if (!category) return [];
    return products
        .filter((item) => item.product_id !== product.product_id && normalizeSearchText(item.category || '') === category)
        .sort((a, b) => (
            (b.available ? 1 : 0) - (a.available ? 1 : 0)
            || (b.sales_count || 0) - (a.sales_count || 0)
            || a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' })
        ))
        .slice(0, Math.max(0, limit));
}
