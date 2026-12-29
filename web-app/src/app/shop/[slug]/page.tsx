import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import StorefrontClient from './StorefrontClient';
import { fetchShopBySlug, requestLanguage, requestOrigin, shopJsonLd, shopMetadata } from '../../../storefront/server';

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  return shopMetadata(await fetchShopBySlug(slug), await requestOrigin(), await requestLanguage());
}

export default async function ShopPage({ params }: PageProps) {
  const { slug } = await params;
  const [payload, origin] = await Promise.all([fetchShopBySlug(slug), requestOrigin()]);
  // Boutique inconnue ou hors ligne : vraie page introuvable, pas une page vide référencée.
  if (!payload?.site?.slug) notFound();
  // Ancien préfixe : redirection permanente (308) vers la nouvelle adresse.
  if (payload.site.slug !== slug) permanentRedirect(payload.site.base_url);
  const jsonLd = shopJsonLd(payload, origin, await requestLanguage());
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
      <StorefrontClient slug={payload.site.slug} modelId={payload.site.model_id} initialPayload={payload} />
    </>
  );
}
