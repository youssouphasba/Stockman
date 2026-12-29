// Plan du site d'une boutique publique : vitrine, collections, politiques et pages produit,
// aux adresses de la boutique. app.stockman.pro, outil de gestion, n'a pas de plan public.
import { isCollectionSlug, publicCollections, publicPolicies } from './collections';
import { API_BASE_URL } from './server';

type SitemapPayload = {
    site: { slug: string; base_url: string; updated_at?: string | null; collections?: unknown; policies?: unknown };
    products: { product_id: string; updated_at?: string | null }[];
    collections?: unknown;
    policies?: unknown;
};

const XML_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate', 'Vary': 'Host, X-Forwarded-Host, X-Stockman-Shop-Slug' };

function escapeXml(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

async function getJson<T>(path: string): Promise<T | null> {
    try {
        const response = await fetch(`${API_BASE_URL}${path}`, { cache: 'no-store' });
        return response.ok ? ((await response.json()) as T) : null;
    } catch {
        return null;
    }
}

function lastmod(value: string | null | undefined) {
    if (!value) return '';
    // Search Console refuse un lastmod sans fuseau horaire
    // (« 2026-12-21T06:58:38.945000 », dates invalides). Les dates du serveur
    // sont en UTC : on normalise toujours en ISO 8601 avec fuseau explicite.
    const raw = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        return Number.isNaN(Date.parse(raw)) ? '' : `<lastmod>${raw}</lastmod>`;
    }
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
    const parsed = new Date(withZone);
    if (Number.isNaN(parsed.getTime())) return '';
    return `<lastmod>${parsed.toISOString().replace(/\.\d{3}Z$/, 'Z')}</lastmod>`;
}

// Adresses du plan : entrées slug seul du plan ({ slug, updated_at }, politiques
// { key, slug, updated_at }), ou collections/politiques complètes du payload public.
function sitemapEntries(raw: unknown, kind: 'collections' | 'policies'): { slug: string; updated_at?: string | null }[] {
    const seen = new Set<string>();
    const entries: { slug: string; updated_at?: string | null }[] = [];
    const push = (slug: unknown, updatedAt: unknown) => {
        if (!isCollectionSlug(slug) || seen.has(slug)) return;
        seen.add(slug);
        entries.push({ slug, updated_at: typeof updatedAt === 'string' ? updatedAt : null });
    };
    if (Array.isArray(raw)) {
        for (const item of raw) {
            if (!item || typeof item !== 'object') continue;
            const entry = item as Record<string, unknown>;
            if (entry.enabled === false) continue;
            // Entrée complète du payload public : mêmes règles que la navigation (titre pour une
            // collection, texte pour une politique). Entrée du plan : slug seul, rien à valider.
            if (kind === 'collections' && ('title' in entry || 'name' in entry) && !entry.title && !entry.name) continue;
            if (kind === 'policies' && 'body' in entry && !(typeof entry.body === 'string' && entry.body.trim())) continue;
            push(kind === 'policies' ? (entry.slug ?? entry.key) : entry.slug, entry.updated_at);
        }
        if (entries.length > 0) return entries;
    }
    // Repli : formes complètes (politiques en objet par clé, collections titrées).
    if (kind === 'collections') {
        for (const collection of publicCollections({ collections: raw })) push(collection.slug, collection.updated_at);
    } else {
        for (const policy of publicPolicies({ policies: raw })) push(policy.slug || policy.key, policy.updated_at);
    }
    return entries;
}

function urlset(base: string, payload: SitemapPayload) {
    const root = base.replace(/\/$/, '');
    const entries = [`<url><loc>${escapeXml(root || '/')}</loc>${lastmod(payload.site.updated_at)}</url>`];
    // Collections et politiques : lues dans la réponse du plan (slug et date seuls) si elle les
    // donne, sinon dans le payload public de la boutique (voir shopSitemapResponse), au premier
    // niveau ou sous site.*. Ancienne boutique : aucune.
    for (const entry of sitemapEntries(payload.collections ?? payload.site.collections, 'collections')) {
        entries.push(`<url><loc>${escapeXml(`${root}/collections/${encodeURIComponent(entry.slug)}`)}</loc>${lastmod(entry.updated_at)}</url>`);
    }
    for (const entry of sitemapEntries(payload.policies ?? payload.site.policies, 'policies')) {
        entries.push(`<url><loc>${escapeXml(`${root}/politiques/${encodeURIComponent(entry.slug)}`)}</loc>${lastmod(entry.updated_at)}</url>`);
    }
    for (const product of payload.products || []) {
        entries.push(`<url><loc>${escapeXml(`${root}/produit/${encodeURIComponent(product.product_id)}`)}</loc>${lastmod(product.updated_at)}</url>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`;
}

export function notFoundXml() {
    return new Response('Not found', { status: 404 });
}

// Collections et politiques du payload public, quand la réponse du plan ne les porte pas encore.
async function publicSiteCollectionsPolicies(query: string) {
    const params = new URLSearchParams(query);
    const slug = params.get('slug');
    const domain = params.get('domain');
    const path = slug
        ? `/api/public/ecommerce/${encodeURIComponent(slug)}`
        : domain
            ? `/api/public/ecommerce/by-domain?domain=${encodeURIComponent(domain)}`
            : null;
    if (!path) return null;
    const payload = await getJson<{ collections?: unknown; policies?: unknown; site?: { collections?: unknown; policies?: unknown } }>(path);
    if (!payload) return null;
    return {
        collections: payload.collections ?? payload.site?.collections,
        policies: payload.policies ?? payload.site?.policies,
    };
}

// base : adresse de la vitrine telle que servie par cette requête (domaine connecté ou /shop/<boutique>).
export async function shopSitemapResponse(query: string, base: string) {
    const payload = await getJson<SitemapPayload>(`/api/public/ecommerce/_sitemap?${query}`);
    if (!payload?.site) return notFoundXml();
    // Ancien préfixe d'une boutique renommée : redirection permanente vers le
    // plan de la nouvelle adresse, pour que Google remplace l'ancien sitemap.
    const requestedSlug = new URLSearchParams(query).get('slug');
    if (requestedSlug && payload.site.slug && payload.site.slug !== requestedSlug && payload.site.base_url) {
        return new Response(null, {
            status: 308,
            headers: { Location: `${payload.site.base_url.replace(/\/$/, '')}/sitemap.xml`, 'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate' },
        });
    }
    if ((payload.collections === undefined && payload.site.collections === undefined)
        || (payload.policies === undefined && payload.site.policies === undefined)) {
        const site = await publicSiteCollectionsPolicies(query);
        if (site) {
            if (payload.collections === undefined) payload.collections = site.collections;
            if (payload.policies === undefined) payload.policies = site.policies;
        }
    }
    // Adresse de référence du serveur : domaine connecté vérifié plutôt que l'adresse Stockman,
    // pour ne pas proposer à Google deux adresses de la même boutique.
    return new Response(urlset(payload.site.base_url || base, payload), { headers: XML_HEADERS });
}

