import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import ProductPageView from '../../../storefront/ProductPageView';
import { fetchProductByDomain, fetchProductBySlug, fetchShopByDomain, fetchShopBySlug, isCustomStorefrontHost, shopSlugFromSubdomain, productMetadata, requestHost, requestLanguage, requestOrigin, shopMetadata } from '../../../storefront/server';

// Page produit d'une boutique ouverte sur son propre domaine (www.ma-boutique.com/produit/<id>).
type PageProps = { params: Promise<{ productId: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const host = await requestHost();
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (!subdomainSlug && !isCustomStorefrontHost(host)) return {};
    const { productId } = await params;
    const origin = await requestOrigin();
    const payload = subdomainSlug ? await fetchProductBySlug(subdomainSlug, productId) : await fetchProductByDomain(host, productId);
    const language = await requestLanguage();
    if (payload) return productMetadata(payload, origin, language);
    return { ...shopMetadata(subdomainSlug ? await fetchShopBySlug(subdomainSlug) : await fetchShopByDomain(host), origin, language), robots: { index: false, follow: true } };
}

export default async function DomainProductPage({ params }: PageProps) {
    const host = await requestHost();
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (!subdomainSlug && !isCustomStorefrontHost(host)) notFound();
    const { productId } = await params;
    const language = await requestLanguage();
    const [payload, shopPayload, origin] = await Promise.all([
        subdomainSlug ? fetchProductBySlug(subdomainSlug, productId) : fetchProductByDomain(host, productId),
        subdomainSlug ? fetchShopBySlug(subdomainSlug) : fetchShopByDomain(host),
        requestOrigin(),
    ]);
    const slug = payload?.site.slug ?? shopPayload?.site?.slug;
    if (!slug) notFound();
    if (subdomainSlug && slug !== subdomainSlug) permanentRedirect(`${(payload?.site.base_url ?? shopPayload.site.base_url).replace(/\/$/, '')}/produit/${encodeURIComponent(productId)}`);
    return <ProductPageView slug={slug} modelId={payload?.site.model_id ?? shopPayload?.site?.model_id} payload={payload} shopPayload={shopPayload} origin={origin} language={language} />;
}
