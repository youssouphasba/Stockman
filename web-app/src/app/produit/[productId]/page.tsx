import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ProductPageView from '../../../storefront/ProductPageView';
import { fetchProductByDomain, fetchShopByDomain, isCustomStorefrontHost, productMetadata, requestHost, requestOrigin, shopMetadata } from '../../../storefront/server';

// Page produit d'une boutique ouverte sur son propre domaine (www.ma-boutique.com/produit/<id>).
type PageProps = { params: Promise<{ productId: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const host = await requestHost();
    if (!isCustomStorefrontHost(host)) return {};
    const { productId } = await params;
    const origin = await requestOrigin();
    const payload = await fetchProductByDomain(host, productId);
    if (payload) return productMetadata(payload, origin);
    return { ...shopMetadata(await fetchShopByDomain(host), origin), robots: { index: false, follow: true } };
}

export default async function DomainProductPage({ params }: PageProps) {
    const host = await requestHost();
    if (!isCustomStorefrontHost(host)) notFound();
    const { productId } = await params;
    const [payload, shopPayload, origin] = await Promise.all([fetchProductByDomain(host, productId), fetchShopByDomain(host), requestOrigin()]);
    const slug = payload?.site.slug ?? shopPayload?.site?.slug;
    if (!slug) notFound();
    return <ProductPageView slug={slug} modelId={payload?.site.model_id ?? shopPayload?.site?.model_id} payload={payload} shopPayload={shopPayload} origin={origin} />;
}
