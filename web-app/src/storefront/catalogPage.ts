'use client';

// Page de catalogue cherchée côté serveur, pour les très grands catalogues :
// la vitrine ne télécharge qu'une page (48 produits) au lieu de tout le
// catalogue. Recherche insensible aux accents, filtres et pagination serveur.
import { useEffect, useState } from 'react';
import type { StorefrontProduct } from './types';

export type CatalogPageResult = {
    products: StorefrontProduct[];
    total: number;
    categories: { name: string; count: number }[];
    loading: boolean;
    error: boolean;
};

const SERVER_SORTS: Record<string, string> = {
    name: 'name',
    price_asc: 'price_asc',
    price_desc: 'price_desc',
    newest: 'newest',
    // Recommandés et meilleures ventes : le serveur renvoie la page, le tri
    // fin se fait sur la page avec le rang de ventes public.
    featured: 'name',
    best_sellers: 'name',
};

export function useServerCatalogPage(options: {
    enabled: boolean;
    slug: string;
    query: string;
    category: string | null;
    maxPrice: number | null;
    inStockOnly: boolean;
    sort?: string;
    page: number;
    perPage: number;
}): CatalogPageResult {
    const [result, setResult] = useState<CatalogPageResult>({
        products: [], total: 0, categories: [], loading: false, error: false,
    });
    const { enabled, slug, query, category, maxPrice, inStockOnly, sort, page, perPage } = options;

    useEffect(() => {
        if (!enabled || !slug) return undefined;
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            const params = new URLSearchParams({
                q: query.trim(),
                sort: SERVER_SORTS[sort || 'name'] || 'name',
                offset: String(Math.max(0, (page - 1) * perPage)),
                limit: String(perPage),
            });
            if (category) params.set('category', category);
            if (maxPrice !== null && Number.isFinite(maxPrice)) params.set('max_price', String(maxPrice));
            if (inStockOnly) params.set('in_stock_only', 'true');
            setResult((current) => ({ ...current, loading: true, error: false }));
            fetch(`/api/public/ecommerce/${encodeURIComponent(slug)}/products?${params.toString()}`,
                { signal: controller.signal })
                .then(async (response) => {
                    if (!response.ok) throw new Error('catalogue');
                    return response.json();
                })
                .then((data) => {
                    setResult({
                        products: Array.isArray(data?.products) ? data.products : [],
                        total: typeof data?.total === 'number' ? data.total : 0,
                        categories: Array.isArray(data?.categories) ? data.categories : [],
                        loading: false,
                        error: false,
                    });
                })
                .catch((error) => {
                    if (error?.name !== 'AbortError') {
                        setResult((current) => ({ ...current, loading: false, error: true }));
                    }
                });
        }, 300);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [enabled, slug, query, category, maxPrice, inStockOnly, sort, page, perPage]);

    return result;
}
