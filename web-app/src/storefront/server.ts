// Côté serveur : lecture des boutiques publiques et métadonnées de partage (WhatsApp, Facebook)
// et de référencement (Google). Les robots de partage n'exécutent pas le script de la page :
// tout ce qu'ils doivent voir est produit ici.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { shopSlugFromSubdomain } from './subdomain';

export { RESERVED_SHOP_SUBDOMAINS, shopSlugFromSubdomain } from './subdomain';

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://stockman-production-149d.up.railway.app').replace(/\/$/, '');
const PRIMARY_WEB_HOSTS = new Set(['app.stockman.pro', 'stockman.pro', 'www.stockman.pro', 'localhost', '127.0.0.1']);
// Une minute de cache : un changement publié apparaît rapidement, sans surcharger l'API.
const REVALIDATE_SECONDS = 60;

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
        updated_at?: string | null;
        reviews?: { count: number; average: number | null };
    };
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
    return normalizeHost(store.get('x-forwarded-host') || store.get('host'));
}

// Origine de la requête, pour rendre absolues les adresses des photos.
export async function requestOrigin() {
    const store = await headers();
    const host = (store.get('x-forwarded-host') || store.get('host') || 'app.stockman.pro').split(',')[0].trim();
    const proto = (store.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim();
    return `${proto}://${host}`;
}

async function getJson<T>(path: string): Promise<T | null> {
    try {
        const response = await fetch(`${API_BASE_URL}${path}`, { next: { revalidate: REVALIDATE_SECONDS } });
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

export function absoluteUrl(value: string | null | undefined, origin: string): string | undefined {
    if (!value || value.startsWith('data:')) return undefined;
    if (/^https?:\/\//i.test(value)) return value;
    return value.startsWith('/') ? `${origin}${value}` : undefined;
}

function shortText(value: string | null | undefined, max = 200) {
    const text = (value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function formatPrice(value: number, currency: string) {
    try {
        return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: currency || 'XOF', maximumFractionDigits: currency === 'XOF' ? 0 : 2 }).format(value || 0);
    } catch {
        return `${new Intl.NumberFormat('fr-FR').format(value || 0)} ${currency || ''}`.trim();
    }
}

// Adresse de référence de la boutique : domaine connecté vérifié si le serveur le donne,
// sinon l'adresse Stockman de la requête. Évite les doublons entre les deux adresses.
export function shopCanonical(payload: any, origin: string): string | undefined {
    const base = payload?.site?.base_url;
    if (typeof base === 'string' && /^https?:\/\//i.test(base)) return base.replace(/\/$/, '');
    return payload?.site?.slug ? `${origin}/shop/${encodeURIComponent(payload.site.slug)}` : undefined;
}

function shopTitle(payload: any) {
    const site = payload?.site;
    return shortText(site?.seo_title, 120) || shortText(site?.hero_title, 120) || site?.name || 'Boutique en ligne';
}

function shopDescription(payload: any) {
    const site = payload?.site;
    const categories = Array.from(new Set((payload?.products || []).map((product: any) => product?.category).filter(Boolean))).slice(0, 3);
    const fallback = site?.name
        ? `${site.name} : catalogue en ligne${categories.length ? ` (${categories.join(', ')})` : ''}, prix et disponibilité à jour, commande en ligne.`
        : 'Catalogue en ligne et commandes web.';
    return shortText(site?.seo_description, 180) || shortText(site?.welcome_message, 180) || shortText(site?.delivery_info, 180) || fallback;
}

// Métadonnées de la vitrine : titre et description du commerçant (réglages SEO) ou, à défaut,
// son texte d'accueil ; la première photo de produit ou le logo sert d'aperçu.
export function shopMetadata(payload: any, origin: string): Metadata {
    const site = payload?.site;
    const title = shopTitle(payload);
    const description = shopDescription(payload);
    const canonical = shopCanonical(payload, origin);
    const firstImage = (payload?.products || []).map((product: any) => absoluteUrl(product?.image, origin)).find(Boolean)
        || absoluteUrl(site?.logo_url, origin);
    return {
        // Titre absolu : pas de suffixe « | Stockman » sur la boutique du commerçant.
        title: { absolute: title },
        description,
        alternates: canonical ? { canonical } : undefined,
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
        openGraph: { title, description, type: 'website', url: canonical, siteName: site?.name || title, locale: 'fr_FR', images: firstImage ? [{ url: firstImage, alt: site?.name || title }] : undefined },
        twitter: { card: firstImage ? 'summary_large_image' : 'summary', title, description, images: firstImage ? [firstImage] : undefined },
    };
}

// Données structurées de la vitrine : la boutique (Store) et ses offres produits,
// lus par Google pour afficher la boutique et ses articles avec prix et disponibilité.
export function shopJsonLd(payload: any, origin: string) {
    const site = payload?.site;
    if (!site?.name) return null;
    const canonical = shopCanonical(payload, origin);
    const logo = absoluteUrl(site.logo_url, origin);
    const products = (payload?.products || []).filter((product: any) => product?.product_id && product?.name).slice(0, 100);
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Store',
        name: site.name,
        description: shopDescription(payload),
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
export function productMetadata(payload: PublicProductPayload, origin: string): Metadata {
    const { site, product } = payload;
    const price = formatPrice(product.selling_price, site.currency);
    const title = `${product.name} · ${site.name}`;
    const description = shortText(product.description) || `${product.name} à ${price} chez ${site.name}.${product.available ? '' : ' Actuellement en rupture de stock.'}`;
    const image = absoluteUrl(product.image, origin);
    const canonical = productCanonical(payload);
    return {
        title: { absolute: title },
        description,
        alternates: { canonical },
        robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
        openGraph: { title: `${product.name} : ${price}`, description, type: 'website', url: canonical, siteName: site.name, locale: 'fr_FR', images: image ? [{ url: image, alt: product.name }] : undefined },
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
