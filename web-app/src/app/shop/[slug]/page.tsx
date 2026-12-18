import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import StorefrontClient from './StorefrontClient';
import { fetchShopBySlug, requestOrigin, shopJsonLd, shopMetadata } from '../../../storefront/server';

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  return shopMetadata(await fetchShopBySlug(slug), await requestOrigin());
}

export default async function ShopPage({ params }: PageProps) {
  const { slug } = await params;
  const [payload, origin] = await Promise.all([fetchShopBySlug(slug), requestOrigin()]);
  // Boutique inconnue ou hors ligne : vraie page introuvable, pas une page vide référencée.
  if (!payload?.site?.slug) notFound();
  const jsonLd = shopJsonLd(payload, origin);
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
      <StorefrontClient slug={slug} modelId={payload.site.model_id} initialPayload={payload} />
    </>
  );
}
