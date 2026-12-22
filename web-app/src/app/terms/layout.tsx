import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Conditions Générales d\'Utilisation',
  description:
    "Conditions générales d'utilisation de Stockman Pro : accès au service, abonnements Starter, Pro et Enterprise, obligations de l'utilisateur et de l'éditeur.",
  alternates: { canonical: 'https://app.stockman.pro/terms' },
  openGraph: {
    type: 'website',
    url: 'https://app.stockman.pro/terms',
    siteName: 'Stockman',
    title: 'Conditions Générales d\'Utilisation | Stockman',
    description:
      "Accès au service, abonnements et obligations des parties dans l'application Stockman Pro.",
    locale: 'fr_FR',
  },
  robots: { index: true, follow: true },
};

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
