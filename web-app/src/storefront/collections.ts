// Collections et pages de politique publiées par le commerçant : lecture défensive du payload
// public et adresses des pages, qui suivent la même règle que les fiches produit :
// /shop/<boutique>/… sur Stockman, /… sur un domaine connecté ou un sous-domaine boutique.
// Formes lues : clés au premier niveau du payload (collections, policies en objet par clé),
// ou sous site.* en liste ; les anciennes boutiques n'ont ni l'une ni l'autre.
import type { StorefrontCollection, StorefrontPolicy } from './types';

// Adresse lisible d'une collection ou d'une politique : lettres minuscules, chiffres, tirets.
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/;

export function isCollectionSlug(value: unknown): value is string {
    return typeof value === 'string' && SLUG_PATTERN.test(value);
}

function cleanText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function cleanNullable(value: unknown): string | null {
    const text = cleanText(value);
    return text || null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

// Valeur cherchée au premier niveau du payload, sinon sous site.*.
function pick(container: unknown, key: 'collections' | 'policies'): unknown {
    const record = asRecord(container);
    if (!record) return undefined;
    if (record[key] !== undefined) return record[key];
    return asRecord(record.site)?.[key];
}

// Collections affichables : activées, titre et adresse valides, sans doublon d'adresse.
// Tout le reste (champ absent, type inattendu, ancienne boutique) donne une liste vide.
export function publicCollections(container: unknown): StorefrontCollection[] {
    const raw = pick(container, 'collections');
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const collections: StorefrontCollection[] = [];
    for (const item of raw) {
        const entry = asRecord(item);
        if (!entry || entry.enabled === false) continue;
        const slug = cleanText(entry.slug);
        const title = cleanText(entry.title) || cleanText(entry.name);
        if (!title || !isCollectionSlug(slug) || seen.has(slug)) continue;
        seen.add(slug);
        collections.push({
            id: cleanText(entry.id) || slug,
            title,
            slug,
            description: cleanNullable(entry.description),
            image_url: cleanNullable(entry.image_url) || cleanNullable(entry.image),
            seo_title: cleanNullable(entry.seo_title),
            seo_description: cleanNullable(entry.seo_description),
            product_count: typeof entry.product_count === 'number' && Number.isFinite(entry.product_count)
                ? Math.max(0, Math.trunc(entry.product_count))
                : null,
            template: cleanNullable(entry.template),
            updated_at: cleanNullable(entry.updated_at),
        });
    }
    return collections;
}

// Titres de repli si le serveur n'en donne pas, par clé de politique connue.
// Ce module est aussi lu côté serveur (sitemap, métadonnées) : il ne peut pas
// importer l'i18n client. Le client enregistre son traducteur (voir
// lib/i18nText) ; sans lui, les titres français historiques restent le repli.
const POLICY_TITLE_KEYS: Record<string, string> = {
    terms: 'policies.terms',
    privacy: 'policies.privacy',
    shipping: 'common.delivery',
    delivery: 'common.delivery',
    returns: 'policies.returns_refunds',
    refunds: 'policies.returns_refunds',
    payment: 'common.payment',
    legal: 'policies.legal_notice',
};
const POLICY_TITLES_FR: Record<string, string> = {
    terms: 'Conditions générales de vente',
    privacy: 'Politique de confidentialité',
    shipping: 'Livraison',
    delivery: 'Livraison',
    returns: 'Retours et remboursements',
    refunds: 'Retours et remboursements',
    payment: 'Paiement',
    legal: 'Mentions légales',
};

let policyTitleTranslator: ((key: string) => string) | null = null;

export function setPolicyTitleTranslator(translator: ((key: string) => string) | null) {
    policyTitleTranslator = translator;
}

function policyTitle(entry: Record<string, unknown>, key: string): string {
    const fallbackKey = POLICY_TITLE_KEYS[key];
    return cleanText(entry.title)
        || (fallbackKey && policyTitleTranslator ? policyTitleTranslator(fallbackKey) : '')
        || POLICY_TITLES_FR[key]
        || key.replace(/[-_]+/g, ' ').replace(/^./, (char) => char.toUpperCase());
}

// Politiques affichables : activées et avec un texte (une page sans texte n'est ni liée ni
// servie). Lues en objet par clé ({ terms: { title, body, enabled, updated_at } }) ou en liste
// ([{ key, title, body, updated_at }]). L'adresse de la page est le slug s'il est donné,
// sinon la clé ; les deux retrouvent la page.
export function publicPolicies(container: unknown): StorefrontPolicy[] {
    const raw = pick(container, 'policies');
    const entries: [string, Record<string, unknown>][] = [];
    if (Array.isArray(raw)) {
        for (const item of raw) {
            const entry = asRecord(item);
            if (entry) entries.push([cleanText(entry.key), entry]);
        }
    } else {
        const record = asRecord(raw);
        if (!record) return [];
        for (const [key, value] of Object.entries(record)) {
            const entry = asRecord(value);
            if (entry) entries.push([key, entry]);
        }
    }
    const seen = new Set<string>();
    const policies: StorefrontPolicy[] = [];
    for (const [rawKey, entry] of entries) {
        if (entry.enabled === false) continue;
        const key = cleanText(entry.key) || rawKey;
        const slug = cleanText(entry.slug);
        const address = isCollectionSlug(slug) ? slug : key;
        const body = typeof entry.body === 'string' ? entry.body.trim() : '';
        if (!body || !isCollectionSlug(address) || seen.has(address)) continue;
        seen.add(address);
        policies.push({
            key: isCollectionSlug(key) ? key : address,
            slug: address,
            title: policyTitle(entry, key),
            body,
            updated_at: cleanNullable(entry.updated_at),
        });
    }
    return policies;
}

export function findPolicy(container: unknown, key: string): StorefrontPolicy | null {
    return publicPolicies(container).find((policy) => policy.key === key || policy.slug === key) || null;
}

// Préfixe des adresses de la boutique dans l'adresse courante : /shop/<boutique> sur Stockman,
// rien sur un domaine connecté ou un sous-domaine (la boutique y est à la racine).
export function storefrontLinkBase(pathname: string, slug: string): string {
    return pathname.startsWith('/shop/') ? `/shop/${encodeURIComponent(slug)}` : '';
}

export function collectionHref(pathname: string, slug: string, collectionSlug: string): string {
    return `${storefrontLinkBase(pathname, slug)}/collections/${encodeURIComponent(collectionSlug)}`;
}

export function policyHref(pathname: string, slug: string, key: string): string {
    return `${storefrontLinkBase(pathname, slug)}/politiques/${encodeURIComponent(key)}`;
}

export type StorefrontLink = { label: string; href: string };

// Liens de navigation des collections ; dans l'aperçu privé, les pages publiques peuvent ne pas
// exister encore : aucun lien sortant, comme pour le partage de produit.
export function collectionLinks(pathname: string, slug: string, container: unknown, preview = false): StorefrontLink[] {
    if (preview) return [];
    return publicCollections(container).map((collection) => ({
        label: collection.title,
        href: collectionHref(pathname, slug, collection.slug),
    }));
}

export function policyLinks(pathname: string, slug: string, container: unknown, preview = false): StorefrontLink[] {
    if (preview) return [];
    return publicPolicies(container).map((policy) => ({
        label: policy.title,
        href: policyHref(pathname, slug, policy.slug || policy.key),
    }));
}
