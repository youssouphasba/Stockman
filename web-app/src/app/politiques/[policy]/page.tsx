import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PolicyRoutePage, domainShopTarget, policyRouteMetadata } from '../../../storefront/collectionPolicyRoutes';

// Page de politique d'une boutique ouverte sur son propre domaine ou son sous-domaine
// (www.ma-boutique.com/politiques/<clé>, ma-boutique.stockman.pro/politiques/<clé>).
type PageProps = { params: Promise<{ policy: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const target = await domainShopTarget();
    if (!target) return {};
    const { policy } = await params;
    return policyRouteMetadata(target, policy);
}

export default async function DomainPolicyPage({ params }: PageProps) {
    const target = await domainShopTarget();
    if (!target) notFound();
    const { policy } = await params;
    return <PolicyRoutePage target={target} policyKey={policy} />;
}
