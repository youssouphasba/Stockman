// Côté serveur : lecture des boutiques publiques et métadonnées de partage (WhatsApp, Facebook)
// et de référencement (Google). Les robots de partage n'exécutent pas le script de la page :
// tout ce qu'ils doivent voir est produit ici.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { RESERVED_SHOP_SUBDOMAINS, shopSlugFromSubdomain } from './subdomain';
import { findPolicy, isCollectionSlug, publicCollections } from './collections';
import type { StorefrontCollection, StorefrontPolicy, StorefrontProduct } from './types';
import { openGraphLocale, serverLanguage, serverText, type ServerLanguage } from './serverI18n';

export type { ServerLanguage } from './serverI18n';

export { RESERVED_SHOP_SUBDOMAINS, shopSlugFromSubdomain } from './subdomain';

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://stockman-production-149d.up.railway.app').replace(/\/$/, '');
const PRIMARY_WEB_HOSTS = new Set(['app.stockman.pro', 'stockman.pro', 'www.stockman.pro', 'localhost', '127.0.0.1']);
// Aucun cache sur la lecture publique : une boutique désactivée ou renommée
// (préfixe changé) doit cesser d'être servie à l'ancienne adresse aussitôt.
// Avec un cache de revalidation, l'ancien titre et la canonical restaient
// servis alors que l'API répondait déjà 404 (constaté le 29 décembre 2026).

export type PublicProductPayload = {
    site: { slug: string; name: string; currency: string; logo_url?: string | null; address?: string | null; phone?: string | null; email?: string | null; seo_title?: string | null; seo_description?: string | null; model_id?: string; base_url: string };
    product: {
        product_id: string;
        name: string;
        description?: string | null;
        selling_price: number;
        quantity: number;
        unit?: string | null;
        image?: string | null;
        category?: string | null;
        available: boolean;
        template?: string | null;
        updated_at?: string | null;
        reviews?: { count: number; average: number | null };
    };
};

// Page d'une collection : la boutique, la collection et ses produits, page par page.
export type PublicCollectionPayload = {
    site: PublicProductPayload['site'] & { brand_color?: string | null; collections?: unknown; policies?: unknown };
    collection: StorefrontCollection;
    products: StorefrontProduct[];
    total: number;
    offset: number;
    limit: number;
    has_more?: boolean;
};

export function normalizeHost(value: string | null | undefined) {
    return (value || '').split(',')[0].trim().split(':')[0].trim().toLowerCase().replace(/\.$/, '');
}

export function isCustomStorefrontHost(host: string) {
    return !!host && !PRIMARY_WEB_HOSTS.has(host) && !host.endsWith('.vercel.app') && !shopSlugFromSubdomain(host);
}

export function shopSubdomainsEnabled() {
    return process.env.STOCKMAN_SHOP_SUBDOMAINS_ENABLED === 'true';
}

export function shopSubdomainUrl(slug: string) {
    return `https://${slug}.stockman.pro`;
}

export async function requestHost() {
    const store = await headers();
    // Le Worker Cloudflare des sous-domaines boutique relaie vers app.stockman.pro.
    // Vercel remplace x-forwarded-host par l'hôte de destination : l'identifiant de
    // boutique transmis par le Worker est donc la seule trace fiable de l'adresse
    // d'origine. Il ne sert qu'à afficher une boutique publique, jamais à authentifier.
    const relayedSlug = (store.get('x-stockman-shop-slug') || '').trim().toLowerCase();
    if (/^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/.test(relayedSlug) && !RESERVED_SHOP_SUBDOMAINS.has(relayedSlug)) {
        return `${relayedSlug}.stockman.pro`;
    }
    return normalizeHost(store.get('x-forwarded-host') || store.get('host'));
}

// Langue du visiteur d'après l'en-tête Accept-Language, pour les
// métadonnées et les pages rendues par le serveur.
export async function requestLanguage(): Promise<ServerLanguage> {
    const store = await headers();
    return serverLanguage(store.get('accept-language'));
}

// Origine de la requête, pour rendre absolues les adresses des photos.
export async function requestOrigin() {
    const store = await headers();
    const host = (await requestHost()) || 'app.stockman.pro';
    const proto = (store.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim();
    return `${proto}://${host}`;
}

async function getJson<T>(path: string): Promise<T | null> {
    try {
        const response = await fetch(`${API_BASE_URL}${path}`, { cache: 'no-store' });
        if (!response.ok) return null;
        return (await response.json()) as T;
    } catch {
        return null;
    }
}

export function fetchShopBySlug(slug: string) {
    return getJson<any>(`/api/public/ecommerce/${encodeURIComponent(slug)}`);
}

export function fetchShopByDomain(host: string) {
    return getJson<any>(`/api/public/ecommerce/by-domain?domain=${encodeURIComponent(host)}`);
}

export function fetchProductBySlug(slug: string, productId: string) {
    return getJson<PublicProductPayload>(`/api/public/ecommerce/${encodeURIComponent(slug)}/products/${encodeURIComponent(productId)}`);
}

export function fetchProductByDomain(host: string, productId: string) {
    return getJson<PublicProductPayload>(`/api/public/ecommerce/_by-domain/products/${encodeURIComponent(productId)}?domain=${encodeURIComponent(host)}`);
}

// Produits d'une collection par page ; une adresse de collection mal formée ne part même pas
// vers l'API, la page répond introuvable.
export const COLLECTION_PAGE_SIZE = 48;

function collectionQuery(offset: number) {
    return `offset=${Math.max(0, Math.trunc(offset) || 0)}&limit=${COLLECTION_PAGE_SIZE}`;
}

export function fetchCollectionBySlug(slug: string, collectionSlug: string, offset = 0) {
    if (!isCollectionSlug(collectionSlug)) return Promise.resolve(null);
    return getJson<PublicCollectionPayload>(`/api/public/ecommerce/${encodeURIComponent(slug)}/collections/${encodeURIComponent(collectionSlug)}?${collectionQuery(offset)}`);
}

export function fetchCollectionByDomain(host: string, collectionSlug: string, offset = 0) {
    if (!isCollectionSlug(collectionSlug)) return Promise.resolve(null);
    return getJson<PublicCollectionPayload>(`/api/public/ecommerce/_by-domain/collections/${encodeURIComponent(collectionSlug)}?domain=${encodeURIComponent(host)}&${collectionQuery(offset)}`);
}

export function absoluteUrl(value: string | null | undefined, origin: string): string | undefined {
    if (!value || value.startsWith('data:')) return undefined;
    if (/^https?:\/\//i.test(value)) return value;
    return value.startsWith('/') ? `${origin}${value}` : undefined;
}

function shortText(value: string | null | undefined, max = 200) {
    const text = (value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function formatPrice(value: number, currency: string, locale?: string) {
    const activeLocale = locale || undefined;
    try {
        return new Intl.NumberFormat(activeLocale, { style: 'currency', currency: currency || 'XOF', maximumFractionDigits: currency === 'XOF' || currency === 'XAF' ? 0 : 2 }).format(value || 0);
    } catch {
        return `${new Intl.NumberFormat(activeLocale).format(value || 0)} ${currency || ''}`.trim();
    }
}

// Adresse de référence de la boutique : domaine connecté vérifié si le serveur le donne,
// sinon l'adresse Stockman de la requête. Évite les doublons entre les deux adresses.
export function shopCanonical(payload: any, origin: string): string | undefined {
    const base = payload?.site?.base_url;
    if (typeof base === 'string' && /^https?:\/\//i.test(base)) return base.replace(/\/$/, '');
    return payload?.site?.slug ? `${origin}/shop/${encodeURIComponent(payload.site.slug)}` : undefined;
}

function shopTitle(payload: any, language: ServerLanguage = 'fr') {
    const site = payload?.site;
    return shortText(site?.seo_title, 120) || shortText(site?.hero_title, 120) || site?.name
        || serverText(language, 'storefront.server.online_shop');
}

function shopDescription(payload: any, language: ServerLanguage = 'fr') {
    const site = payload?.site;
    const categories = Array.from(new Set((payload?.products || []).map((product: any) => product?.category).filter(Boolean))).slice(0, 3);
    const fallback = site?.name
        ? serverText(language, 'storefront.server.catalog_description', {
            name: site.name,
            place: categories.length ? ` (${categories.join(', ')})` : '',
        })
        : serverText(language, 'storefront.server.catalog_description_no_name');
    return shortText(site?.seo_description, 180) || shortText(site?.welcome_message, 180) || shortText(site?.delivery_info, 180) || fallback;
}

// Métadonnées de la vitrine : titre et description du commerçant (réglages SEO) ou, à défaut,
// son texte d'accueil ; la première photo de produit ou le logo sert d'aperçu.
export function shopMetadata(payload: any, origin: string, language: ServerLanguage = 'fr'): Metadata {
    const site = payload?.site;
    const title = shopTitle(payload, language);
    const description = shopDescription(payload, language);
    const canonical = shopCanonical(payload, origin);
    const firstImage = (payload?.products || []).map((product: any) => absoluteUrl(product?.image, origin)).find(Boolean)
        || absoluteUrl(site?.logo_url, origin);
    return {
        // Titre absolu : pas de suffixe « | Stockman » sur la boutique du commerçant.
        title: { absolute: title },
        description,
        alternates: canonical ? { canonical } : undefined,
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
        openGraph: { title, description, type: 'website', url: canonical, siteName: site?.name || title, locale: openGraphLocale(language), images: firstImage ? [{ url: firstImage, alt: site?.name || title }] : undefined },
        twitter: { card: firstImage ? 'summary_large_image' : 'summary', title, description, images: firstImage ? [firstImage] : undefined },
    };
}

// Données structurées de la vitrine : la boutique (Store) et ses offres produits,
// lus par Google pour afficher la boutique et ses articles avec prix et disponibilité.
export function shopJsonLd(payload: any, origin: string, language: ServerLanguage = 'fr') {
    const site = payload?.site;
    if (!site?.name) return null;
    const canonical = shopCanonical(payload, origin);
    const logo = absoluteUrl(site.logo_url, origin);
    const products = (payload?.products || []).filter((product: any) => product?.product_id && product?.name).slice(0, 100);
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Store',
        name: site.name,
        description: shopDescription(payload, language),
        ...(canonical ? { url: canonical } : {}),
        ...(logo ? { logo, image: logo } : {}),
        ...(site.address ? { address: { '@type': 'PostalAddress', streetAddress: site.address } } : {}),
        ...(site.phone ? { telephone: site.phone } : {}),
        ...(site.email ? { email: site.email } : {}),
        ...(products.length ? {
            makesOffer: products.map((product: any) => ({
                '@type': 'Offer',
                url: canonical ? `${canonical}/produit/${encodeURIComponent(product.product_id)}` : undefined,
                price: product.selling_price,
                priceCurrency: site.currency || 'XOF',
                availability: product.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                itemOffered: { '@type': 'Product', name: product.name, ...(product.category ? { category: product.category } : {}) },
            })),
        } : {}),
    };
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function productCanonical(payload: PublicProductPayload) {
    return `${payload.site.base_url.replace(/\/$/, '')}/produit/${encodeURIComponent(payload.product.product_id)}`;
}

// Métadonnées d'un produit : nom, prix et photo dans l'aperçu WhatsApp ou Facebook.
export function productMetadata(payload: PublicProductPayload, origin: string, language: ServerLanguage = 'fr'): Metadata {
    const { site, product } = payload;
    const price = formatPrice(product.selling_price, site.currency, language);
    const title = `${product.name} · ${site.name}`;
    const description = shortText(product.description) || serverText(language, 'storefront.server.product_description', {
        product: product.name,
        price,
        shop: site.name,
        stock: product.available ? '' : serverText(language, 'storefront.server.currently_out_of_stock'),
    });
    const image = absoluteUrl(product.image, origin);
    const canonical = productCanonical(payload);
    return {
        title: { absolute: title },
        description,
        alternates: { canonical },
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
        openGraph: { title: `${product.name} : ${price}`, description, type: 'website', url: canonical, siteName: site.name, locale: openGraphLocale(language), images: image ? [{ url: image, alt: product.name }] : undefined },
        twitter: { card: image ? 'summary_large_image' : 'summary', title: `${product.name} : ${price}`, description, images: image ? [image] : undefined },
    };
}

// Données structurées d'un produit (schema.org), lues par Google pour afficher prix et disponibilité.
export function productJsonLd(payload: PublicProductPayload, origin: string) {
    const { site, product } = payload;
    const image = absoluteUrl(product.image, origin);
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        sku: product.product_id,
        url: productCanonical(payload),
        ...(product.description ? { description: shortText(product.description, 5000) } : {}),
        ...(image ? { image: [image] } : {}),
        ...(product.category ? { category: product.category } : {}),
        // Note moyenne des avis approuvés seulement ; aucun avis, aucune note inventée.
        ...(product.reviews && product.reviews.count > 0 && product.reviews.average != null
            ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: product.reviews.average, reviewCount: product.reviews.count } }
            : {}),
        offers: {
            '@type': 'Offer',
            url: productCanonical(payload),
            price: product.selling_price,
            priceCurrency: site.currency || 'XOF',
            availability: product.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            seller: { '@type': 'Store', name: site.name, url: site.base_url },
        },
    };
    // « < » échappé : le texte d'un produit ne peut pas fermer la balise de script.
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

// Réponse collection relue défensivement : sans boutique ni collection valide, la page est
// introuvable ; les compteurs absents ou incohérents retombent sur les produits reçus.
export function normalizeCollectionPayload(payload: PublicCollectionPayload | null): PublicCollectionPayload | null {
    if (!payload?.site?.slug || !payload.site.name) return null;
    const collection = publicCollections({ collections: [payload.collection] })[0];
    if (!collection) return null;
    const products = Array.isArray(payload.products)
        ? payload.products.filter((product) => product && product.product_id && product.name)
        : [];
    const total = typeof payload.total === 'number' && Number.isFinite(payload.total)
        ? Math.max(products.length, Math.trunc(payload.total))
        : products.length;
    const offset = typeof payload.offset === 'number' && Number.isFinite(payload.offset)
        ? Math.max(0, Math.trunc(payload.offset))
        : 0;
    const limit = typeof payload.limit === 'number' && Number.isFinite(payload.limit) && payload.limit > 0
        ? Math.trunc(payload.limit)
        : Math.max(products.length, 1);
    const has_more = typeof payload.has_more === 'boolean' ? payload.has_more : offset + products.length < total;
    return { ...payload, collection, products, total, offset, limit, has_more };
}

export function collectionCanonical(payload: PublicCollectionPayload, origin: string) {
    const base = shopCanonical(payload, origin);
    return base ? `${base}/collections/${encodeURIComponent(payload.collection.slug)}` : undefined;
}

function collectionTitle(payload: PublicCollectionPayload) {
    return shortText(payload.collection.seo_title, 120)
        || `${payload.collection.title} · ${payload.site.name}`;
}

function collectionDescription(payload: PublicCollectionPayload, language: ServerLanguage = 'fr') {
    return shortText(payload.collection.seo_description, 180)
        || shortText(payload.collection.description, 180)
        || serverText(language, 'storefront.server.collection_description', {
            collection: payload.collection.title,
            shop: payload.site.name,
            count: payload.total,
        });
}

// Métadonnées d'une collection : titre et description du commerçant (réglages SEO de la
// collection) ou, à défaut, son texte de présentation ; sa photo ou celle du premier produit
// sert d'aperçu. Une page suivante garde sa propre adresse de référence (?page=n).
export function collectionMetadata(payload: PublicCollectionPayload, origin: string, page = 1, language: ServerLanguage = 'fr'): Metadata {
    const { site, collection } = payload;
    const title = collectionTitle(payload);
    const description = collectionDescription(payload, language);
    const root = collectionCanonical(payload, origin);
    const canonical = root && page > 1 ? `${root}?page=${page}` : root;
    const image = absoluteUrl(collection.image_url, origin)
        || payload.products.map((product) => absoluteUrl(product.image, origin)).find(Boolean)
        || absoluteUrl(site.logo_url, origin);
    return {
        title: { absolute: title },
        description,
        alternates: canonical ? { canonical } : undefined,
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
        openGraph: { title, description, type: 'website', url: canonical, siteName: site.name, locale: openGraphLocale(language), images: image ? [{ url: image, alt: collection.title }] : undefined },
        twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
    };
}

// Données structurées d'une collection : la page (CollectionPage) et la liste de ses produits
// (ItemList) avec prix et disponibilité, lus par Google.
export function collectionJsonLd(payload: PublicCollectionPayload, origin: string, language: ServerLanguage = 'fr') {
    const { site, collection } = payload;
    const canonical = collectionCanonical(payload, origin);
    const shopUrl = shopCanonical(payload, origin);
    const image = absoluteUrl(collection.image_url, origin);
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: collection.title,
        description: collectionDescription(payload, language),
        ...(canonical ? { url: canonical } : {}),
        ...(image ? { image } : {}),
        isPartOf: { '@type': 'Store', name: site.name, ...(shopUrl ? { url: shopUrl } : {}) },
        mainEntity: {
            '@type': 'ItemList',
            numberOfItems: payload.total,
            itemListElement: payload.products.map((product, index) => ({
                '@type': 'ListItem',
                position: payload.offset + index + 1,
                item: {
                    '@type': 'Product',
                    name: product.name,
                    ...(shopUrl ? { url: `${shopUrl}/produit/${encodeURIComponent(product.product_id)}` } : {}),
                    ...(absoluteUrl(product.image, origin) ? { image: absoluteUrl(product.image, origin) } : {}),
                    offers: {
                        '@type': 'Offer',
                        price: product.selling_price,
                        priceCurrency: site.currency || 'XOF',
                        availability: product.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                    },
                },
            })),
        },
    };
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function policyCanonical(shopPayload: any, policy: StorefrontPolicy, origin: string) {
    const base = shopCanonical(shopPayload, origin);
    return base ? `${base}/politiques/${encodeURIComponent(policy.slug || policy.key)}` : undefined;
}

// Métadonnées d'une page de politique : son titre, le début de son texte en description.
export function policyMetadata(shopPayload: any, policy: StorefrontPolicy, origin: string, language: ServerLanguage = 'fr'): Metadata {
    const site = shopPayload?.site;
    const title = `${policy.title} · ${site?.name || serverText(language, 'storefront.server.online_shop')}`;
    const description = shortText(policy.body.replace(/^#+\s+/gm, ''), 180)
        || serverText(language, 'storefront.server.policy_description', {
            title: policy.title,
            shop: site?.name || serverText(language, 'storefront.server.the_shop'),
        });
    const canonical = policyCanonical(shopPayload, policy, origin);
    const image = absoluteUrl(site?.logo_url, origin);
    return {
        title: { absolute: title },
        description,
        alternates: canonical ? { canonical } : undefined,
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-snippet': -1 } },
        openGraph: { title, description, type: 'website', url: canonical, siteName: site?.name || title, locale: openGraphLocale(language), images: image ? [{ url: image, alt: site?.name || title }] : undefined },
        twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
    };
}

export function policyJsonLd(shopPayload: any, policy: StorefrontPolicy, origin: string, language: ServerLanguage = 'fr') {
    const site = shopPayload?.site;
    const canonical = policyCanonical(shopPayload, policy, origin);
    const shopUrl = shopCanonical(shopPayload, origin);
    const updated = policy.updated_at && !Number.isNaN(Date.parse(policy.updated_at)) ? policy.updated_at : undefined;
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: policy.title,
        description: shortText(policy.body.replace(/^#+\s+/gm, ''), 500),
        ...(canonical ? { url: canonical } : {}),
        ...(updated ? { dateModified: updated } : {}),
        isPartOf: { '@type': 'Store', name: site?.name || serverText(language, 'storefront.server.online_shop'), ...(shopUrl ? { url: shopUrl } : {}) },
    };
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

export { findPolicy };
