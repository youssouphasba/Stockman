// Page produit rendue par le serveur : données structurées et résumé lisible sans script, puis la
// vitrine habituelle qui ouvre la fiche du produit (son adresse est lue par la vitrine).
import StorefrontClient from '../app/shop/[slug]/StorefrontClient';
import { formatPrice, productJsonLd, type PublicProductPayload } from './server';
import { serverText, type ServerLanguage } from './serverI18n';

export default function ProductPageView({ slug, modelId, payload, shopPayload, origin, language = 'fr' }: {
    slug: string;
    modelId?: string | null;
    payload: PublicProductPayload | null;
    shopPayload?: any;
    origin: string;
    language?: ServerLanguage;
}) {
    // Le produit de l'adresse fait foi pour son gabarit, même s'il est hors de la liste
    // boutique tronquée : sa fiche s'ouvre alors avec les sections de son gabarit.
    const mergedShopPayload = payload && shopPayload
        ? {
            ...shopPayload,
            products: (shopPayload.products || []).some((item: any) => item.product_id === payload.product.product_id)
                ? (shopPayload.products || []).map((item: any) => item.product_id === payload.product.product_id
                    ? { ...item, template: payload.product.template ?? item.template }
                    : item)
                : [{ ...payload.product }, ...(shopPayload.products || [])],
        }
        : shopPayload;
    return (
        <>
            {payload && (
                <>
                    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productJsonLd(payload, origin) }} />
                    <noscript>
                        <article>
                            <h1>{payload.product.name}</h1>
                            <p>{formatPrice(payload.product.selling_price, payload.site.currency, language)}</p>
                            {payload.product.description && <p>{payload.product.description}</p>}
                            <p>{serverText(language, payload.product.available ? 'storefront.common.available' : 'storefront.common.out_of_stock')} · {payload.site.name}</p>
                        </article>
                    </noscript>
                </>
            )}
            <StorefrontClient slug={slug} modelId={modelId} initialPayload={mergedShopPayload || null} />
        </>
    );
}
