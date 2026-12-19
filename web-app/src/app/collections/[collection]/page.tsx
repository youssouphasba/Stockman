import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CollectionRoutePage, collectionPageNumber, collectionRouteMetadata, domainShopTarget } from '../../../storefront/collectionPolicyRoutes';

// Page collection d'une boutique ouverte sur son propre domaine ou son sous-domaine
// (www.ma-boutique.com/collections/<slug>, ma-boutique.stockman.pro/collections/<slug>).
type PageProps = {
    params: Promise<{ collection: string }>;
    searchParams: Promise<{ page?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
    const target = await domainShopTarget();
    if (!target) return {};
    const [{ collection }, query] = await Promise.all([params, searchParams]);
    return collectionRouteMetadata(target, collection, collectionPageNumber(query.page));
}

export default async function DomainCollectionPage({ params, searchParams }: PageProps) {
    const target = await domainShopTarget();
    if (!target) notFound();
    const [{ collection }, query] = await Promise.all([params, searchParams]);
    return <CollectionRoutePage target={target} collectionSlug={collection} page={collectionPageNumber(query.page)} />;
}
