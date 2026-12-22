import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Politique de Confidentialité',
  description:
    "Politique de confidentialité de Stockman Pro : données collectées, finalités, sécurité, vos droits et contact de l'entreprise individuelle Youssoupha Saer Ba.",
  alternates: { canonical: 'https://app.stockman.pro/privacy' },
  openGraph: {
    type: 'website',
    url: 'https://app.stockman.pro/privacy',
    siteName: 'Stockman',
    title: 'Politique de Confidentialité | Stockman',
    description:
      "Données collectées, finalités, sécurité et vos droits dans l'application Stockman Pro.",
    locale: 'fr_FR',
  },
  robots: { index: true, follow: true },
};

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
