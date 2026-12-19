import type { Metadata } from 'next';
import { PolicyRoutePage, policyRouteMetadata } from '../../../../../storefront/collectionPolicyRoutes';

type PageProps = { params: Promise<{ slug: string; policy: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { slug, policy } = await params;
    return policyRouteMetadata({ slug }, policy);
}

export default async function ShopPolicyPage({ params }: PageProps) {
    const { slug, policy } = await params;
    return <PolicyRoutePage target={{ slug }} policyKey={policy} />;
}
