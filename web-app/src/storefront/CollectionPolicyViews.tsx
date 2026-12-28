/* eslint-disable @next/next/no-img-element -- les photos produits sont déjà optimisées par Stockman. */
// Pages collection et politique rendues par le serveur : contenu complet dès le premier HTML
// (Google, aperçu sans script), liens vers les fiches produit, navigation des collections et
// pied de page avec les politiques. La commande reste sur la vitrine, via la fiche produit.
import { publicCollections, publicPolicies } from './collections';
import { formatPrice, type PublicCollectionPayload } from './server';
import { serverText, type ServerLanguage } from './serverI18n';
import type { StorefrontPolicy, StorefrontProduct } from './types';

type ViewSite = {
    slug: string;
    name: string;
    currency?: string;
    logo_url?: string | null;
    brand_color?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    show_stock_quantity?: boolean;
    collections?: unknown;
    policies?: unknown;
};

function brandColor(site: ViewSite) {
    const raw = (site.brand_color || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#047857';
}

function homeHref(linkBase: string) {
    return linkBase || '/';
}

function Shell({ site, linkBase, currentCollection, currentPolicy, language = 'fr', children }: {
    site: ViewSite;
    linkBase: string;
    currentCollection?: string;
    currentPolicy?: string;
    language?: ServerLanguage;
    children: React.ReactNode;
}) {
    const collections = publicCollections(site);
    const policies = publicPolicies(site);
    const brand = brandColor(site);
    return (
        <div lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f8f8f5] text-slate-950">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-6 lg:px-8">
                    <a href={homeHref(linkBase)} className="flex min-w-0 items-center gap-3">
                        {site.logo_url ? (
                            <img src={site.logo_url} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                        ) : (
                            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-black text-white" style={{ backgroundColor: brand }}>
                                {site.name.slice(0, 2).toUpperCase()}
                            </span>
                        )}
                        <span className="truncate text-lg font-black tracking-tight">{site.name}</span>
                    </a>
                    <nav aria-label={serverText(language, 'storefront.layout.collections')} className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
                        <a href={homeHref(linkBase)} className="rounded-full px-3 py-2 text-sm font-bold text-slate-600 hover:text-slate-950">{serverText(language, 'storefront.policies.home')}</a>
                        {collections.map((collection) => (
                            <a
                                key={collection.slug}
                                href={`${linkBase}/collections/${encodeURIComponent(collection.slug)}`}
                                aria-current={collection.slug === currentCollection ? 'page' : undefined}
                                className={`rounded-full px-3 py-2 text-sm font-bold ${collection.slug === currentCollection ? 'bg-slate-950 text-white' : 'text-slate-600 hover:text-slate-950'}`}
                            >
                                {collection.title}
                            </a>
                        ))}
                    </nav>
                </div>
            </header>
            <main>{children}</main>
            <footer className="border-t border-slate-200 bg-white">
                <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8">
                    <div>
                        <p className="text-base font-black">{site.name}</p>
                        {site.address && <p className="mt-2 text-sm leading-6 text-slate-600">{site.address}</p>}
                        {site.phone && <p className="mt-1 text-sm text-slate-600"><a href={`tel:${site.phone.replace(/\s+/g, '')}`} className="hover:text-slate-950">{site.phone}</a></p>}
                        {site.email && <p className="mt-1 text-sm text-slate-600"><a href={`mailto:${site.email}`} className="break-all hover:text-slate-950">{site.email}</a></p>}
                    </div>
                    {collections.length > 0 && (
                        <nav aria-label={serverText(language, 'storefront.policies.footer_collections')}>
                            <p className="text-sm font-black">{serverText(language, 'storefront.layout.collections')}</p>
                            <ul className="mt-3 space-y-2">
                                {collections.map((collection) => (
                                    <li key={collection.slug}>
                                        <a href={`${linkBase}/collections/${encodeURIComponent(collection.slug)}`} aria-current={collection.slug === currentCollection ? 'page' : undefined} className="text-sm text-slate-600 hover:text-slate-950">{collection.title}</a>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    )}
                    {policies.length > 0 && (
                        <nav aria-label={serverText(language, 'storefront.layout.information')}>
                            <p className="text-sm font-black">{serverText(language, 'storefront.layout.information')}</p>
                            <ul className="mt-3 space-y-2">
                                {policies.map((policy) => (
                                    <li key={policy.key}>
                                        <a href={`${linkBase}/politiques/${encodeURIComponent(policy.slug || policy.key)}`} aria-current={(policy.slug || policy.key) === currentPolicy ? 'page' : undefined} className="text-sm text-slate-600 hover:text-slate-950">{policy.title}</a>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    )}
                </div>
                <div className="border-t border-slate-100 px-4 py-4 text-center text-xs text-slate-500">© {new Date().getFullYear()} {site.name}</div>
            </footer>
        </div>
    );
}

function productPrice(product: StorefrontProduct, currency: string, language: ServerLanguage) {
    const variantPrices = (product.variants || []).map((variant) => variant.selling_price).filter((price) => Number.isFinite(price));
    if (variantPrices.length > 1 && Math.max(...variantPrices) > Math.min(...variantPrices)) {
        return serverText(language, 'storefront.common.from_price', {
            price: formatPrice(Math.min(...variantPrices), currency, language),
        });
    }
    return formatPrice(product.selling_price, currency, language);
}

function ProductCard({ product, linkBase, currency, showStockQuantity, list, language }: {
    product: StorefrontProduct;
    linkBase: string;
    currency: string;
    showStockQuantity: boolean;
    list: boolean;
    language: ServerLanguage;
}) {
    const href = `${linkBase}/produit/${encodeURIComponent(product.product_id)}`;
    const image = product.image || product.images?.[0] || null;
    const inStock = product.available && product.quantity > 0;
    return (
        <article className={list ? 'flex gap-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm' : 'rounded-2xl border border-slate-200 bg-white p-2 shadow-sm'}>
            <a href={href} aria-label={serverText(language, 'storefront.sections.see_named', { name: product.name })} className={list ? 'block h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:h-36 sm:w-36' : 'block aspect-square overflow-hidden rounded-xl bg-slate-100'}>
                {image ? (
                    <img src={image} srcSet={product.image_srcset || undefined} sizes="(min-width: 1024px) 25vw, 50vw" alt={product.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                    <span className="flex h-full items-center justify-center px-3 text-center text-sm font-bold text-slate-500">{product.name}</span>
                )}
            </a>
            <div className={list ? 'min-w-0 py-1' : 'space-y-2 px-1 pb-2 pt-3'}>
                <h2 className="text-sm font-black tracking-tight sm:text-base">
                    <a href={href} className="line-clamp-2 hover:underline">{product.name}</a>
                </h2>
                {product.category && <p className="text-xs font-bold uppercase text-slate-500">{product.category}</p>}
                {list && product.description && <p className="line-clamp-2 text-sm leading-6 text-slate-600">{product.description}</p>}
                <p className="text-base font-black sm:text-lg">
                    {productPrice(product, currency, language)}
                    {product.compare_at_price != null && product.compare_at_price > product.selling_price && (
                        <span className="ml-2 text-sm font-semibold text-slate-500 line-through">{formatPrice(product.compare_at_price, currency, language)}</span>
                    )}
                </p>
                <p className={`text-xs font-semibold ${inStock ? 'text-slate-500' : 'text-rose-600'}`}>
                    {!inStock ? serverText(language, 'storefront.common.out_of_stock') : showStockQuantity ? serverText(language, 'storefront.policies.available_quantity', { count: product.quantity, unit: product.unit || '' }) : serverText(language, 'storefront.common.available')}
                </p>
            </div>
        </article>
    );
}

// Contenu d'une collection sans l'enveloppe : titre, description, produits et pagination.
// showCatalog faux quand le gabarit du thème porte déjà une section catalogue (produits de la
// collection) : le titre et la pagination restent, sans grille en double.
export function CollectionContent({ payload, site, linkBase, page, showCatalog = true, language = 'fr' }: {
    payload: PublicCollectionPayload;
    site?: ViewSite | null;
    linkBase: string;
    page: number;
    showCatalog?: boolean;
    language?: ServerLanguage;
}) {
    const { collection, products, total, limit } = payload;
    const viewSite: ViewSite = { ...payload.site, ...(site || {}) };
    const currency = viewSite.currency || payload.site.currency || 'XOF';
    const template = (collection.template || '').toLowerCase();
    const list = template === 'list' || template === 'liste';
    const compact = template === 'compact' || template === 'compacte';
    const totalPages = Math.max(page, Math.ceil(total / Math.max(1, limit)), payload.has_more ? page + 1 : 1);
    const pageHref = (target: number) => `${linkBase}/collections/${encodeURIComponent(collection.slug)}${target > 1 ? `?page=${target}` : ''}`;
    return (
        <div lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <nav aria-label={serverText(language, 'storefront.policies.breadcrumb')} className="text-sm font-semibold text-slate-500">
                <a href={homeHref(linkBase)} className="hover:text-slate-950">{viewSite.name}</a>
                <span aria-hidden="true"> / </span>
                <span aria-current="page" className="text-slate-950">{collection.title}</span>
            </nav>
            <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
                <div>
                    <h1 className="text-3xl font-black tracking-tight sm:text-5xl">{collection.title}</h1>
                    {collection.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-base leading-7 text-slate-600">{collection.description}</p>}
                    <p className="mt-4 text-sm font-bold text-slate-500">{serverText(language, total > 1 ? 'storefront.common.products_count_other' : 'storefront.common.products_count_one', { count: total })}</p>
                </div>
                {collection.image_url && (
                    <img src={collection.image_url} alt={collection.title} loading="eager" fetchPriority="high" decoding="async" className="aspect-[16/10] w-full rounded-3xl object-cover shadow-sm" />
                )}
            </div>
            {!showCatalog ? null : products.length === 0 ? (
                <p className="mt-10 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">
                    {serverText(language, 'storefront.policies.no_product_in_collection')}
                </p>
            ) : (
                <div className={list ? 'mt-10 grid gap-4 lg:grid-cols-2' : `mt-10 grid grid-cols-2 gap-x-4 gap-y-7 ${compact ? 'md:grid-cols-4 xl:grid-cols-5' : 'md:grid-cols-3 xl:grid-cols-4'}`}>
                    {products.map((product) => (
                        <ProductCard key={product.product_id} product={product} linkBase={linkBase} currency={currency} showStockQuantity={viewSite.show_stock_quantity !== false} list={list} language={language} />
                    ))}
                </div>
            )}
            {totalPages > 1 && (
                <nav aria-label={serverText(language, 'storefront.policies.collection_pages')} className="mt-10 flex flex-wrap items-center justify-center gap-3">
                    {page > 1 && <a href={pageHref(page - 1)} rel="prev" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm">{serverText(language, 'storefront.common.previous')}</a>}
                    <span className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-500 shadow-sm">{serverText(language, 'storefront.common.page_of', { page, pages: totalPages })}</span>
                    {page < totalPages && <a href={pageHref(page + 1)} rel="next" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm">{serverText(language, 'storefront.common.next')}</a>}
                </nav>
            )}
        </div>
    );
}

export function CollectionPageView({ payload, site, linkBase, page, language = 'fr' }: {
    payload: PublicCollectionPayload;
    // Boutique complète (navigation) ; à défaut, celle de la réponse collection.
    site?: ViewSite | null;
    linkBase: string;
    page: number;
    language?: ServerLanguage;
}) {
    const viewSite: ViewSite = { ...payload.site, ...(site || {}) };
    if (!publicCollections(viewSite).some((item) => item.slug === payload.collection.slug)) {
        viewSite.collections = [...publicCollections(viewSite), payload.collection];
    }
    return (
        <Shell site={viewSite} linkBase={linkBase} currentCollection={payload.collection.slug} language={language}>
            <CollectionContent payload={payload} site={viewSite} linkBase={linkBase} page={page} language={language} />
        </Shell>
    );
}

// Texte de politique en texte brut : paragraphes, titres « ## » et listes « - », jamais de HTML
// du commerçant injecté dans la page.
function PolicyBody({ body }: { body: string }) {
    const blocks = body.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
    return (
        <div className="mt-8 space-y-5 text-base leading-7 text-slate-700">
            {blocks.map((block, index) => {
                const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
                if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
                    return <h2 key={index} className="pt-3 text-xl font-black tracking-tight text-slate-950">{lines[0].replace(/^#{1,3}\s+/, '')}</h2>;
                }
                if (lines.length > 0 && lines.every((line) => line.startsWith('- '))) {
                    return (
                        <ul key={index} className="list-disc space-y-2 pl-6">
                            {lines.map((line, lineIndex) => <li key={lineIndex}>{line.slice(2)}</li>)}
                        </ul>
                    );
                }
                return <p key={index} className="whitespace-pre-line">{block}</p>;
            })}
        </div>
    );
}

export function PolicyPageView({ site, policy, linkBase, language = 'fr' }: {
    site: ViewSite;
    policy: StorefrontPolicy;
    linkBase: string;
    language?: ServerLanguage;
}) {
    const updated = policy.updated_at && !Number.isNaN(Date.parse(policy.updated_at))
        ? new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(policy.updated_at))
        : null;
    return (
        <Shell site={site} linkBase={linkBase} currentPolicy={policy.slug || policy.key} language={language}>
            <div lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <nav aria-label={serverText(language, 'storefront.policies.breadcrumb')} className="text-sm font-semibold text-slate-500">
                <a href={homeHref(linkBase)} className="hover:text-slate-950">{site.name}</a>
                <span aria-hidden="true"> / </span>
                <span aria-current="page" className="text-slate-950">{policy.title}</span>
            </nav>
            <article className="mx-auto mt-8 max-w-3xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
                <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{policy.title}</h1>
                {updated && <p className="mt-3 text-sm font-semibold text-slate-500">{serverText(language, 'storefront.policies.last_updated', { date: updated })}</p>}
                <PolicyBody body={policy.body} />
            </article>
            </div>
        </Shell>
    );
}
