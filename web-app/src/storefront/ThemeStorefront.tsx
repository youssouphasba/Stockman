'use client';

// Moteur commun des modèles à sections : le document de thème publié (ou prévisualisé) décrit
// les pages et leurs sections ; le catalogue, le panier et les commandes restent ceux de Stockman.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './storefront.css';
import { CartDrawer, CartToast, ProductDialog, accentButtonClass } from './commerce-ui';
import type { InlineEdit } from './editable';
import { FONT_VARIABLES, fontStyle } from './fonts';
import { AnnouncementBar, Footer, Header, PreviewBanner, siteDisplayName } from './layout';
import { renderSection, sectionLabel, type MotionStyle, type SectionContext } from './sections';
import { buildTokens, FONT_PAIRINGS } from './tokens';
import { enumSetting, type StorefrontPayload, type StorefrontProduct, type StorefrontRoute, type StorefrontVariant } from './types';
import { withVariant } from './variantSelection';
import { useStorefrontCommerce } from './useStorefrontCommerce';
import { readEmbedReturnUrl, shouldAutoOpenCartFromLocation, useProductRoute } from './productLinks';
import ShareProduct from './ShareProduct';
import StorefrontMarketing, { trackCommerce } from './marketing';
import { relatedProducts } from './catalogSearch';
import { LIVE_PREVIEW_EDIT, LIVE_PREVIEW_INSERT, LIVE_PREVIEW_READY, LIVE_PREVIEW_SELECT, readLivePreviewMessage } from './livePreview';
import { documentTitle, hashForRoute, resolvePage, routeFromHash, siteNavigation } from './routes';
import { AccountButton, CustomerAccountProvider, ProductReviews } from './CustomerAccount';
import { collectionLinks, policyLinks, storefrontLinkBase } from './collections';
import { hasCatalogSection, templatePage, templateSections } from './templates';
import { usePathname } from 'next/navigation';
import themeContract from '../lib/ecommerceThemeContract.json';
import { useTranslation } from 'react-i18next';
import { isRtlLanguage, sf } from '../lib/i18nText';

const previewUnavailable = () => sf('catalog.preview_expired');
const HEADING_SECTIONS = ['hero', 'catalog', 'contact'];
const MOTION_STYLES = ['none', 'subtle', 'expressive'] as const;
const TOAST_DURATION = 4000;

function StatusScreen({ title, text }: { title: string; text?: string }) {
    return (
        <main className="flex min-h-screen items-center justify-center bg-[#F7F7F5] px-4 text-[#111827]">
            <div className="max-w-md rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-center shadow-sm">
                <h1 className="text-xl font-semibold">{title}</h1>
                {text && <p className="mt-2 text-sm text-[#4B5563]">{text}</p>}
            </div>
        </main>
    );
}

// Apparition au défilement : chaque élément marqué s'affiche une seule fois, quand il entre à
// l'écran. Sans script, sans animation demandée ou avec « moins de mouvement », tout reste visible.
function useScrollReveal(root: HTMLElement | null, enabled: boolean) {
    const [active, setActive] = useState(false);
    useLayoutEffect(() => {
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!root || !enabled || reduced || typeof IntersectionObserver === 'undefined') {
            setActive(false);
            return undefined;
        }
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.setAttribute('data-sf-shown', '');
                observer.unobserve(entry.target);
            }
        }, { rootMargin: '0px 0px -8% 0px' });
        const scan = () => root.querySelectorAll('[data-sf-reveal]:not([data-sf-shown])').forEach((node) => observer.observe(node));
        scan();
        const mutations = new MutationObserver(scan);
        mutations.observe(root, { childList: true, subtree: true });
        setActive(true);
        return () => {
            observer.disconnect();
            mutations.disconnect();
        };
    }, [enabled, root]);
    return active;
}

export type CollectionTemplate = {
    // Gabarit choisi pour la collection : default ou alternate.
    template?: string | null;
    // Produits de la collection (page courante) : les sections catalogue les montrent.
    products: StorefrontProduct[];
    total: number;
    // Contenu collection rendu par le serveur (titre, produits, pagination).
    content: React.ReactNode;
    // Contenu sans grille, quand le gabarit porte déjà une section catalogue.
    headerContent: React.ReactNode;
};

export default function ThemeStorefront({ slug, previewToken, initialPayload, fallback, collectionTemplate }: {
    slug: string;
    previewToken?: string | null;
    initialPayload?: StorefrontPayload | null;
    fallback?: React.ReactNode;
    // Page collection servie dans le thème : sections du gabarit autour du contenu collection.
    collectionTemplate?: CollectionTemplate | null;
}) {
    // Abonnement à la langue : les textes sf() des sections se relisent au changement.
    const { i18n } = useTranslation();
    const language = i18n.language;
    const preview = Boolean(previewToken);
    const pathname = usePathname() || '/';
    const [payload, setPayload] = useState<StorefrontPayload | null>(initialPayload || null);
    const [error, setError] = useState<string | null>(null);
    const [route, setRoute] = useState<StorefrontRoute>('home');
    // Aperçu intégré à l'éditeur visuel : section mise en évidence, sélection et textes modifiés sur place.
    const [embedded, setEmbedded] = useState(false);
    const [highlighted, setHighlighted] = useState<string | null>(null);
    const localSelection = useRef<string | null>(null);
    const [catalogFilter, setCatalogFilter] = useState<{ query: string; category: string | null }>({ query: '', category: null });
    const [cartOpen, setCartOpen] = useState(false);
    const [embedReturnUrl, setEmbedReturnUrl] = useState<string | null>(null);
    useEffect(() => {
        if (preview || !slug) return;
        const ret = readEmbedReturnUrl(slug);
        if (ret) setEmbedReturnUrl(ret);
        if (shouldAutoOpenCartFromLocation()) setCartOpen(true);
    }, [preview, slug]);
    const [added, setAdded] = useState<{ product: StorefrontProduct; at: number } | null>(null);
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    const commerce = useStorefrontCommerce(payload, preview);
    // Fiche produit ouverte : elle a sa propre adresse sur le site public (partage, référencement).
    // Sur une page collection, ses produits s'ajoutent à ceux de la boutique pour ouvrir leur fiche.
    const routableProducts = collectionTemplate
        ? [...(payload?.products || []), ...collectionTemplate.products.filter((item) => !(payload?.products || []).some((known) => known.product_id === item.product_id))]
        : payload?.products;
    const productRoute = useProductRoute(slug, routableProducts, preview);
    const product = productRoute.product;
    // Le client revient de l'application de son opérateur ou de la page Stripe : la page de
    // paiement de sa commande se rouvre, y compris si Stripe a déjà confirmé le paiement.
    const placedOrder = commerce.placedOrder.placed;
    const paymentExpected = Boolean(placedOrder && (commerce.placedOrder.stripeReturn || (placedOrder.status !== 'paid' && !['on_delivery', 'other'].includes(placedOrder.method))));
    useEffect(() => {
        if (paymentExpected || commerce.placedOrder.trackingLinkOpened) setCartOpen(true);
    }, [paymentExpected, commerce.placedOrder.trackingLinkOpened]);
    useEffect(() => {
        if (product && !preview) {
            trackCommerce(slug, { type: 'product_view', productId: product.product_id, value: product.selling_price, quantity: 1 });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [product?.product_id, preview, slug]);
    useEffect(() => {
        if (cartOpen && !preview && commerce.lines.length > 0) {
            trackCommerce(slug, { type: 'checkout_started', quantity: commerce.count, value: commerce.total });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cartOpen, preview, slug]);

    useEffect(() => {
        // Données du rendu serveur : elles font foi, sans re-télécharger tout le
        // catalogue dans le navigateur (cache serveur de 60 secondes ; prix et
        // stock sont revérifiés par le serveur à la commande). Sans rendu
        // serveur, ou pour un aperçu privé, on lit la boutique ici.
        if (initialPayload && !previewToken) return;
        if (initialPayload && previewToken) return;
        let cancelled = false;
        // L'aperçu privé lit une révision grâce au jeton transmis dans le corps ; le site public lit par adresse.
        const request = previewToken
            ? fetch('/api/public/ecommerce/preview', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: previewToken }) })
            : fetch(`/api/public/ecommerce/${slug}`, { cache: 'no-store' });
        request
            .then(async (response) => {
                if (!response.ok) throw new Error(previewToken ? previewUnavailable() : sf('catalog.shop_not_found'));
                return response.json();
            })
            .then((data: StorefrontPayload) => { if (!cancelled) { setPayload(data); setError(null); } })
            .catch((err) => { if (!cancelled && !initialPayload) setError(err?.message || sf('catalog.cannot_load_shop')); });
        return () => { cancelled = true; };
    }, [initialPayload, previewToken, slug]);

    // Sur le site public, l'adresse garde la page ouverte (partage, retour arrière). Dans l'aperçu,
    // le fragment de l'adresse contient le jeton : la navigation reste en mémoire.
    useEffect(() => {
        if (preview) return;
        const sync = () => setRoute((current) => routeFromHash(window.location.hash, current));
        setRoute(routeFromHash(window.location.hash));
        window.addEventListener('hashchange', sync);
        window.addEventListener('popstate', sync);
        return () => {
            window.removeEventListener('hashchange', sync);
            window.removeEventListener('popstate', sync);
        };
    }, [preview]);

    useEffect(() => {
        if (!preview || window.parent === window) return;
        setEmbedded(true);
        const receive = (event: MessageEvent) => {
            const message = readLivePreviewMessage(event, window.location.origin, window.parent);
            if (!message) return;
            setPayload((current) => current && ({
                ...current,
                theme: { model_id: message.document.model_id, document: message.document, media: { ...(current.theme?.media || {}), ...message.media } },
            }));
            setRoute(`id:${message.page}`);
            if (message.selected !== localSelection.current) localSelection.current = null;
            setHighlighted(message.selected);
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [preview]);

    // L'éditeur attend ce signal pour envoyer le document en cours, une fois la boutique chargée.
    useEffect(() => {
        if (embedded && payload) window.parent.postMessage({ type: LIVE_PREVIEW_READY }, window.location.origin);
    }, [embedded, payload !== null]); // eslint-disable-line react-hooks/exhaustive-deps

    // Une section choisie dans l'éditeur est amenée à l'écran ; une section choisie dans l'aperçu ne bouge pas.
    useEffect(() => {
        if (!embedded || !highlighted || localSelection.current === highlighted) return;
        document.querySelector(`[data-sf-section="${CSS.escape(highlighted)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, [embedded, highlighted, route]);

    const selectSection = useCallback((id: string) => {
        localSelection.current = id;
        setHighlighted(id);
        window.parent.postMessage({ type: LIVE_PREVIEW_SELECT, section: id }, window.location.origin);
    }, []);

    // « + » entre deux sections : l'éditeur ouvre la liste des sections pour cette place.
    const insertAt = useCallback((index: number) => {
        window.parent.postMessage({ type: LIVE_PREVIEW_INSERT, index }, window.location.origin);
    }, []);

    const edit = useMemo<InlineEdit | null>(() => (embedded ? {
        onEdit: (field: string, value: string) => window.parent.postMessage({ type: LIVE_PREVIEW_EDIT, field, value }, window.location.origin),
    } : null), [embedded]);

    const goTo = useCallback((target: StorefrontRoute) => {
        setRoute(target);
        if (!preview) {
            const hash = hashForRoute(target);
            window.history.pushState(null, '', hash || `${window.location.pathname}${window.location.search}`);
        }
        window.scrollTo({ top: 0 });
    }, [preview]);

    const navigate = useCallback((target: StorefrontRoute, category?: string | null) => {
        if (collectionTemplate) {
            // Page collection : les pages de la boutique vivent à son adresse, pas ici.
            const home = storefrontLinkBase(pathname, slug) || '/';
            window.location.href = `${home}${hashForRoute(target)}`;
            return;
        }
        if (target === 'catalog') setCatalogFilter({ query: '', category: category ?? null });
        goTo(target);
    }, [collectionTemplate, goTo, pathname, slug]);

    const search = useCallback((query: string) => {
        if (collectionTemplate) { navigate('catalog'); return; }
        setCatalogFilter({ query, category: null });
        goTo('catalog');
    }, [collectionTemplate, goTo, navigate]);

    // Confirmation visible après chaque ajout, avec un accès direct au panier.
    const { addToCart } = commerce;
    const addWithFeedback = useCallback((item: StorefrontProduct, quantity = 1, variant?: StorefrontVariant | null) => {
        const lineProduct = variant ? withVariant(item, variant) : item;
        if (!lineProduct.available || lineProduct.quantity <= 0) return false;
        if (!addToCart(item, quantity, variant)) return false;
        setAdded({ product: lineProduct, at: Date.now() });
        return true;
    }, [addToCart]);
    useEffect(() => {
        if (!added) return undefined;
        const timer = window.setTimeout(() => setAdded(null), TOAST_DURATION);
        return () => window.clearTimeout(timer);
    }, [added]);

    // Le fond de la page suit l'ambiance du modèle : aucune bande sombre de l'application lors d'un défilement élastique.
    const schemeBackground = payload?.theme ? String(buildTokens(payload.theme.document.global_settings, null).style['--sf-bg' as keyof React.CSSProperties] || '') : '';
    useEffect(() => {
        if (!schemeBackground) return;
        const { documentElement, body } = document;
        const previous = [documentElement.style.backgroundColor, body.style.backgroundColor];
        documentElement.style.backgroundColor = schemeBackground;
        body.style.backgroundColor = schemeBackground;
        return () => {
            documentElement.style.backgroundColor = previous[0];
            body.style.backgroundColor = previous[1];
        };
    }, [schemeBackground]);

    // Une page personnalisée donne son titre à l'onglet du navigateur.
    const tabTitle = payload?.theme ? documentTitle(resolvePage(payload.theme.document, route), siteDisplayName(payload.theme.document.global_settings, payload.site)) : null;
    useEffect(() => {
        if (!tabTitle) return undefined;
        const previous = document.title;
        document.title = tabTitle;
        return () => { document.title = previous; };
    }, [tabTitle]);

    // Les sites publiés avant le réglage des animations gardent un rendu immobile tant que rien n'est choisi.
    const motion: MotionStyle = payload?.theme ? enumSetting(payload.theme.document.global_settings, 'animation_style', MOTION_STYLES, 'none') : 'none';
    const revealing = useScrollReveal(root, motion !== 'none');

    if (error && !payload) return <StatusScreen title={sf('catalog.shop_unavailable')} text={error} />;
    if (!payload) return <StatusScreen title={sf('catalog.loading_shop')} />;
    // Sans thème à sections (par exemple juste après un retour à Stockman Basic), le rendu Basic prend le relais.
    if (!payload.theme) return <>{fallback ?? <StatusScreen title={sf('catalog.shop_unavailable')} />}</>;

    const { document: themeDocument, media } = payload.theme;
    const settings = themeDocument.global_settings;
    const tokens = buildTokens(settings, typeof settings.brand_color === 'string' ? settings.brand_color : payload.site.brand_color);
    const fonts = fontStyle(enumSetting(settings, 'font_pairing', FONT_PAIRINGS, 'modern'));
    const logo = typeof settings.logo_asset_id === 'string' ? media[settings.logo_asset_id] : undefined;
    const logoUrl = logo ? (logo.urls['192'] || Object.values(logo.urls).pop()) : payload.site.logo_url;
    // Une page personnalisée inconnue (lien ancien ou mal saisi) affiche « Page introuvable ».
    // Page collection : la page de gabarit collection du thème, si elle existe.
    const collectionPage = collectionTemplate ? templatePage(themeDocument, 'collection', collectionTemplate.template) : null;
    const currentPage = collectionTemplate
        ? collectionPage
        : resolvePage(themeDocument, route)
            || (route.startsWith('/') ? null : themeDocument.pages.find((item) => item.kind === 'home') || themeDocument.pages[0] || null);
    const navigation = siteNavigation(themeDocument);
    // Collections et politiques : vraies pages liées depuis la navigation et le pied de page,
    // sauf dans l'aperçu privé où elles peuvent ne pas être encore publiques.
    const collections = collectionLinks(pathname, payload.site.slug || slug, payload, preview);
    const policies = policyLinks(pathname, payload.site.slug || slug, payload, preview);
    // Une section masquée n'existe pas pour les visiteurs ; l'éditeur la montre, atténuée et signalée.
    const sections = (currentPage?.sections || []).filter((section) => embedded || !section.hidden);
    const firstVisible = sections.find((section) => !section.hidden)?.id;
    const context: SectionContext = {
        site: payload.site,
        // Sur une page collection, les sections produits montrent la collection, pas toute la boutique.
        products: collectionTemplate ? collectionTemplate.products : payload.products,
        media,
        commerce: { ...commerce, addToCart: addWithFeedback },
        preview,
        outline: tokens.accentNeedsOutline,
        motion,
        pageId: currentPage?.id || '',
        edit,
        navigate,
        openProduct: productRoute.open,
        catalogQuery: catalogFilter.query,
        catalogCategory: catalogFilter.category,
        catalog: collectionTemplate ? { total: collectionTemplate.total, truncated: false } : payload.catalog,
        slug,
    };
    const name = siteDisplayName(settings, payload.site);
    const modelStudio = (themeContract as { models?: Record<string, { studio?: { category?: string; style_signature?: string; style_family?: string } }> }).models?.[themeDocument.model_id]?.studio;
    const firstType = sections.find((section) => !section.hidden)?.type;
    const customTitle = currentPage?.kind === 'custom' && typeof currentPage.title === 'string' ? currentPage.title.trim() : '';

    return (
        <CustomerAccountProvider slug={payload.site.slug || slug} settings={payload.site.customer_accounts}
            preview={preview} products={routableProducts || payload.products} currency={payload.site.currency}
            onOpenProduct={productRoute.open}>
        <div
            ref={setRoot}
            lang={language}
            dir={isRtlLanguage(language) ? 'rtl' : 'ltr'}
            data-motion={motion}
            data-model={themeDocument.model_id}
            data-category={modelStudio?.category || 'general'}
            data-style={modelStudio?.style_family || 'basic'}
            data-signature={modelStudio?.style_signature || 'basic'}
            className={`sf-root ${revealing ? 'sf-js' : ''} ${FONT_VARIABLES} min-h-screen bg-[var(--sf-bg)] text-[var(--sf-text)] antialiased [font-family:var(--sf-font-body)]`}
            style={{ ...tokens.style, ...fonts } as React.CSSProperties}
        >
            <StorefrontMarketing payload={payload} preview={preview} />
            <a href="#sf-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-[var(--sf-bg)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold">{sf('catalog.go_to_content')}</a>
            {preview && !embedded && <PreviewBanner expiresAt={payload.preview?.expires_at} siteEnabled={payload.preview?.site_enabled} demoMessage={payload.preview?.demo_products?.message?.includes('démonstration') ? payload.preview.demo_products.message : null} />}
            {!preview && embedReturnUrl && (
                <div className="border-b border-black/10 bg-slate-900 px-4 py-2 text-center text-xs font-semibold text-white">
                    <a href={embedReturnUrl} className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
                        ← Retour sur {(() => { try { return new URL(embedReturnUrl).hostname; } catch { return 'le site'; } })()}
                    </a>
                </div>
            )}
            <AnnouncementBar settings={settings} onNavigate={navigate} />
            <Header settings={settings} site={payload.site} logoUrl={logoUrl} items={navigation.header} collections={collections} currentPageId={currentPage?.id ?? null} cartCount={commerce.count} onNavigate={navigate} onSearch={search} onOpenCart={() => setCartOpen(true)} isHome={currentPage?.kind === 'home'} account={<AccountButton />} />
            <main id="sf-main">
                <div key={currentPage?.id || 'page'} className="sf-page">
                    {!currentPage && (
                        <section className="mx-auto max-w-2xl px-4 py-24 text-center sm:px-6">
                            <h1 className="text-2xl font-semibold tracking-tight [font-family:var(--sf-font-heading)] sm:text-3xl">{sf('catalog.page_not_found')}</h1>
                            <p className="mt-3 text-sm leading-6 text-[var(--sf-muted)]">{sf('catalog.page_gone')}</p>
                            <button type="button" onClick={() => navigate('home')} className={`mt-8 ${accentButtonClass(tokens.accentNeedsOutline)}`}>{sf('catalog.back_home')}</button>
                        </section>
                    )}
                    {collectionTemplate && !currentPage && collectionTemplate.content}
                    {collectionTemplate && currentPage && (hasCatalogSection(sections) ? collectionTemplate.headerContent : collectionTemplate.content)}
                    {currentPage && !collectionTemplate && !HEADING_SECTIONS.includes(firstType || '') && <h1 className="sr-only">{customTitle || name}</h1>}
                    {sections.map((section, index) => embedded ? (
                        <div
                            key={section.id}
                            data-sf-section={section.id}
                            data-sf-hidden={section.hidden ? 'true' : undefined}
                            onFocus={(event) => { if ((event.target as HTMLElement).isContentEditable && highlighted !== section.id) selectSection(section.id); }}
                            onClick={(event) => { if ((event.target as HTMLElement).closest('[data-sf-complete]')) selectSection(section.id); }}
                            className={`group/sf relative ${highlighted === section.id ? 'outline outline-2 -outline-offset-2 outline-[#10B981]' : 'hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-[#10B981]'}`}
                        >
                            <InsertButton index={index} onInsert={insertAt} edge="top" />
                            <div className="absolute left-2 top-2 z-30 flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => selectSection(section.id)}
                                    className={`rounded-full bg-[#10B981] px-3 py-1 text-xs font-semibold text-[#052e16] shadow ${highlighted === section.id || section.hidden ? '' : 'opacity-0 group-hover/sf:opacity-100 focus:opacity-100'}`}
                                >
                                    {sf('catalog.edit_label', { label: sectionLabel(section.type) })}
                                </button>
                                {section.hidden && <span className="rounded-full bg-[#1F2937] px-3 py-1 text-xs font-semibold text-[#F9FAFB] shadow">{sf('catalog.hidden_public')}</span>}
                            </div>
                            <div className={section.hidden ? 'opacity-40' : undefined}>{renderSection(section, context, section.id === firstVisible)}</div>
                            {index === sections.length - 1 && <InsertButton index={index + 1} onInsert={insertAt} edge="bottom" />}
                        </div>
                    ) : renderSection(section, context, index === 0))}
                    {embedded && currentPage && sections.length === 0 && (
                        <div className="relative py-16"><InsertButton index={0} onInsert={insertAt} edge="center" /></div>
                    )}
                </div>
            </main>
            <Footer settings={settings} site={payload.site} items={navigation.footer} collections={collections} policies={policies} onNavigate={navigate} />
            {product && (
                <ProductDialog
                    key={product.product_id}
                    product={product}
                    related={relatedProducts(payload.products, product)}
                    onOpenRelated={productRoute.open}
                    currency={payload.site.currency}
                    outline={tokens.accentNeedsOutline}
                    cartQuantities={Object.fromEntries(commerce.lines.map((line) => [line.key, line.quantity]))}
                    onClose={productRoute.close}
                    onAdd={(item, quantity, variant) => { addToCart(item, quantity, variant); productRoute.close(); setAdded(null); setCartOpen(true); }}
                    share={<ShareProduct slug={slug} productId={product.product_id} name={product.name} disabled={preview} className="inline-flex min-h-11 items-center gap-2 rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] px-4 text-sm font-medium text-[var(--sf-text)] transition hover:border-[var(--sf-text)]" />}
                    reviews={<ProductReviews slug={payload.site.slug || slug} product={product} />}
                    templateSections={(() => {
                        const page = templatePage(themeDocument, 'product', product.template);
                        const pageSections = templateSections(page);
                        if (!page || pageSections.length === 0) return undefined;
                        const sectionContext: SectionContext = {
                            ...context,
                            pageId: page.id,
                            edit: null,
                            navigate: (target, category) => { productRoute.close(); navigate(target, category); },
                        };
                        return pageSections.map((section, index) => renderSection(section, sectionContext, index === 0));
                    })()}
                />
            )}
            {cartOpen && <CartDrawer commerce={commerce} site={payload.site} preview={preview} outline={tokens.accentNeedsOutline} onClose={() => setCartOpen(false)} />}
            <p className="sr-only" aria-live="polite">{added ? sf('catalog.added_named_to_cart', { name: added.product.name }) : ''}</p>
            {added && !cartOpen && !product && (
                <CartToast
                    key={added.at}
                    product={added.product}
                    currency={payload.site.currency}
                    count={commerce.count}
                    outline={tokens.accentNeedsOutline}
                    onOpenCart={() => { setAdded(null); setCartOpen(true); }}
                    onClose={() => setAdded(null)}
                />
            )}
        </div>
        </CustomerAccountProvider>
    );
}

// Dans l'éditeur seulement : ajouter une section à cette place de la page, comme entre deux blocs d'un document.
function InsertButton({ index, onInsert, edge }: { index: number; onInsert: (index: number) => void; edge: 'top' | 'bottom' | 'center' }) {
    const place = edge === 'top' ? 'top-0 -translate-y-1/2' : edge === 'bottom' ? 'bottom-0 translate-y-1/2' : 'top-1/2 -translate-y-1/2';
    return (
        <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onInsert(index); }}
            aria-label={sf('catalog.add_section_here')}
            title={sf('catalog.add_section_here')}
            className={`absolute left-1/2 z-40 inline-flex h-8 -translate-x-1/2 items-center gap-1 rounded-full bg-[#10B981] px-3 text-xs font-semibold text-[#052e16] shadow ${place} ${edge === 'center' ? '' : 'opacity-0 group-hover/sf:opacity-100 focus:opacity-100'}`}
        >
            <span aria-hidden="true" className="text-base leading-none">+</span>{sf('catalog.section')}
        </button>
    );
}
