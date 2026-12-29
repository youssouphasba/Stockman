import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import ProductPageView from '../../../../../storefront/ProductPageView';
import { fetchProductBySlug, fetchShopBySlug, productMetadata, requestLanguage, requestOrigin, shopMetadata } from '../../../../../storefront/server';

type PageProps = { params: Promise<{ slug: string; productId: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { slug, productId } = await params;
    const origin = await requestOrigin();
    const payload = await fetchProductBySlug(slug, productId);
    const language = await requestLanguage();
    if (payload) return productMetadata(payload, origin, language);
    // Produit retiré ou épuisé : la vitrine s'affiche, mais cette adresse n'est pas référencée.
    return { ...shopMetadata(await fetchShopBySlug(slug), origin, language), robots: { index: false, follow: true } };
}

export default async function ShopProductPage({ params }: PageProps) {
    const { slug, productId } = await params;
    const language = await requestLanguage();
    const [payload, shopPayload, origin] = await Promise.all([fetchProductBySlug(slug, productId), fetchShopBySlug(slug), requestOrigin()]);
    const currentSlug = payload?.site.slug ?? shopPayload?.site?.slug;
    if (currentSlug && currentSlug !== slug) permanentRedirect(`${(payload?.site.base_url ?? shopPayload.site.base_url).replace(/\/$/, '')}/produit/${encodeURIComponent(productId)}`);
    return <ProductPageView slug={currentSlug || slug} modelId={payload?.site.model_id ?? shopPayload?.site?.model_id} payload={payload} shopPayload={shopPayload} origin={origin} language={language} />;
}
