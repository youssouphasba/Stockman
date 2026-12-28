import type { Metadata } from 'next';
import { headers } from 'next/headers';
import AcademyPortal from '@/components/AcademyPortal';
import { openGraphLocale, serverLanguage, serverText } from '@/storefront/serverI18n';

export async function generateMetadata(): Promise<Metadata> {
    const language = serverLanguage((await headers()).get('accept-language'));
    const title = serverText(language, 'academy.meta.title');
    const description = serverText(language, 'academy.meta.description');
    return {
        title,
        description,
        alternates: { canonical: 'https://app.stockman.pro/academy' },
        openGraph: {
            type: 'website',
            url: 'https://app.stockman.pro/academy',
            siteName: 'Stockman',
            title,
            description,
            locale: openGraphLocale(language),
        },
        twitter: {
            card: 'summary',
            title,
            description: serverText(language, 'academy.meta.short_description'),
        },
        robots: { index: true, follow: true },
    };
}

export default function AcademyPage() {
    return <AcademyPortal />;
}
