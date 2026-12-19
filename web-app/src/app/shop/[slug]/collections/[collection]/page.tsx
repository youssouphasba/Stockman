import type { Metadata } from 'next';
import { CollectionRoutePage, collectionPageNumber, collectionRouteMetadata } from '../../../../../storefront/collectionPolicyRoutes';

type PageProps = {
    params: Promise<{ slug: string; collection: string }>;
    searchParams: Promise<{ page?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
    const [{ slug, collection }, query] = await Promise.all([params, searchParams]);
    return collectionRouteMetadata({ slug }, collection, collectionPageNumber(query.page));
}

export default async function ShopCollectionPage({ params, searchParams }: PageProps) {
    const [{ slug, collection }, query] = await Promise.all([params, searchParams]);
    return <CollectionRoutePage target={{ slug }} collectionSlug={collection} page={collectionPageNumber(query.page)} />;
}
