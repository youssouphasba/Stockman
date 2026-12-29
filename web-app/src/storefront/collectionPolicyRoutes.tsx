// Logique commune des pages collection et politique, servies sous /shop/<boutique>/… sur
// Stockman et à la racine sur un domaine connecté ou un sous-domaine boutique. Collection ou
// politique inconnue (ou ancienne boutique sans ces pages) : vraie page introuvable.
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { CollectionContent, CollectionPageView, PolicyPageView } from './CollectionPolicyViews';
import ThemeStorefront from './ThemeStorefront';
import { templatePage } from './templates';
import { isCollectionSlug } from './collections';
import { serverText } from './serverI18n';
import {
    COLLECTION_PAGE_SIZE,
    collectionJsonLd,
    collectionMetadata,
    fetchCollectionByDomain,
    fetchCollectionBySlug,
    fetchShopByDomain,
    fetchShopBySlug,
    findPolicy,
    isCustomStorefrontHost,
    normalizeCollectionPayload,
    policyJsonLd,
    policyMetadata,
    requestHost,
    requestLanguage,
    requestOrigin,
    shopSlugFromSubdomain,
    type PublicCollectionPayload,
} from './server';

// Boutique visée : par son adresse Stockman, ou par le domaine de la requête.
// root : boutique servie à la racine de son domaine ou sous-domaine, liens sans préfixe /shop/.
export type ShopTarget = { slug: string; root?: boolean } | { host: string };

function notFoundMetadata(title: string): Metadata {
    return { title: { absolute: title }, robots: { index: false, follow: false } };
}

// Numéro de page demandé ; absent ou illisible : première page.
export function collectionPageNumber(raw: string | string[] | undefined): number {
    const value = Array.isArray(raw) ? raw[0] : raw;
    const page = Number.parseInt(value || '', 10);
    return Number.isFinite(page) && page > 1 ? page : 1;
}

async function loadCollection(target: ShopTarget, collectionSlug: string, page: number) {
    const offset = (page - 1) * COLLECTION_PAGE_SIZE;
    const [raw, shopPayload, origin] = await Promise.all([
        'slug' in target
            ? fetchCollectionBySlug(target.slug, collectionSlug, offset)
            : fetchCollectionByDomain(target.host, collectionSlug, offset),
        'slug' in target ? fetchShopBySlug(target.slug) : fetchShopByDomain(target.host),
        requestOrigin(),
    ]);
    return { payload: normalizeCollectionPayload(raw), shopPayload, origin };
}

export async function collectionRouteMetadata(target: ShopTarget, collectionSlug: string, page: number): Promise<Metadata> {
    const language = await requestLanguage();
    if (!isCollectionSlug(collectionSlug)) {
        return notFoundMetadata(serverText(language, 'storefront.server.collection_not_found'));
    }
    const { payload, origin } = await loadCollection(target, collectionSlug, page);
    if (!payload) return notFoundMetadata(serverText(language, 'storefront.server.collection_not_found'));
    return collectionMetadata(payload, origin, page, language);
}

export async function CollectionRoutePage({ target, collectionSlug, page }: {
    target: ShopTarget;
    collectionSlug: string;
    page: number;
}) {
    if (!isCollectionSlug(collectionSlug)) notFound();
    const { payload, shopPayload, origin } = await loadCollection(target, collectionSlug, page);
    if (!payload) notFound();
    const current: PublicCollectionPayload = payload;
    // Ancien préfixe de boutique ou collection renommée : redirection vers l'adresse actuelle.
    const requestedSlug = 'slug' in target ? target.slug : null;
    if ((requestedSlug && current.site.slug !== requestedSlug) || current.collection.slug !== collectionSlug) {
        const base = (current.site.base_url || `${origin}/shop/${encodeURIComponent(current.site.slug)}`).replace(/\/$/, '');
        permanentRedirect(`${base}/collections/${encodeURIComponent(current.collection.slug)}${page > 1 ? `?page=${page}` : ''}`);
    }
    // Page au-delà du catalogue : introuvable, pas une page vide référencée.
    if (page > 1 && current.offset >= current.total) notFound();
    const linkBase = requestedSlug && !('root' in target && target.root) ? `/shop/${encodeURIComponent(current.site.slug)}` : '';
    const navSite = shopPayload?.site
        ? { ...shopPayload.site, collections: shopPayload.collections ?? shopPayload.site.collections, policies: shopPayload.policies ?? shopPayload.site.policies }
        : null;
    const language = await requestLanguage();
    const plain = <CollectionPageView payload={current} site={navSite} linkBase={linkBase} page={page} language={language} />;
    // Gabarit collection du thème publié : ses sections entourent le contenu collection, avec
    // l'en-tête, le pied de page et le panier du thème. Absent ou modèle Basic : rendu habituel.
    const themed = shopPayload?.theme?.document
        ? templatePage(shopPayload.theme.document, 'collection', current.collection.template)
        : null;
    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: collectionJsonLd(current, origin, language) }} />
            {themed ? (
                <ThemeStorefront
                    slug={current.site.slug}
                    initialPayload={shopPayload}
                    fallback={plain}
                    collectionTemplate={{
                        template: current.collection.template,
                        products: current.products,
                        total: current.total,
                        content: <CollectionContent payload={current} site={navSite} linkBase={linkBase} page={page} language={language} />,
                        headerContent: <CollectionContent payload={current} site={navSite} linkBase={linkBase} page={page} showCatalog={false} language={language} />,
                    }}
                />
            ) : plain}
        </>
    );
}

async function loadPolicy(target: ShopTarget, key: string) {
    const [shopPayload, origin] = await Promise.all([
        'slug' in target ? fetchShopBySlug(target.slug) : fetchShopByDomain(target.host),
        requestOrigin(),
    ]);
    const policy = shopPayload?.site?.slug && isCollectionSlug(key) ? findPolicy(shopPayload, key) : null;
    return { shopPayload, policy, origin };
}

export async function policyRouteMetadata(target: ShopTarget, policyKey: string): Promise<Metadata> {
    const language = await requestLanguage();
    const { shopPayload, policy, origin } = await loadPolicy(target, policyKey);
    if (!policy) return notFoundMetadata(serverText(language, 'storefront.server.page_not_found'));
    return policyMetadata(shopPayload, policy, origin, language);
}

export async function PolicyRoutePage({ target, policyKey }: { target: ShopTarget; policyKey: string }) {
    const { shopPayload, policy, origin } = await loadPolicy(target, policyKey);
    if (!shopPayload?.site?.slug || !policy) notFound();
    const requestedSlug = 'slug' in target ? target.slug : null;
    if (requestedSlug && shopPayload.site.slug !== requestedSlug) {
        const base = (shopPayload.site.base_url || `${origin}/shop/${encodeURIComponent(shopPayload.site.slug)}`).replace(/\/$/, '');
        permanentRedirect(`${base}/politiques/${encodeURIComponent(policy.slug || policy.key)}`);
    }
    const linkBase = requestedSlug && !('root' in target && target.root) ? `/shop/${encodeURIComponent(shopPayload.site.slug)}` : '';
    const language = await requestLanguage();
    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: policyJsonLd(shopPayload, policy, origin, language) }} />
            <PolicyPageView site={{ ...shopPayload.site, collections: shopPayload.collections ?? shopPayload.site.collections, policies: shopPayload.policies ?? shopPayload.site.policies }} policy={policy} linkBase={linkBase} language={language} />
        </>
    );
}

// Cible d'une adresse racine (/collections/…, /politiques/…) : sous-domaine boutique ou domaine
// connecté seulement ; sur app.stockman.pro, ces adresses n'existent pas.
export async function domainShopTarget(): Promise<ShopTarget | null> {
    const host = await requestHost();
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (subdomainSlug) return { slug: subdomainSlug, root: true };
    return isCustomStorefrontHost(host) ? { host } : null;
}
