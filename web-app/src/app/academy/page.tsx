import type { Metadata } from 'next';
import AcademyPortal from '@/components/AcademyPortal';

export const metadata: Metadata = {
    title: 'Stockman Academy — Formation certifiante en gestion de commerce',
    description:
        'Formez-vous à la gestion commerciale moderne (catalogue, marges, caisse, stock, crédit client, trésorerie) et obtenez votre certificat Stockman vérifiable par QR code.',
  alternates: { canonical: 'https://app.stockman.pro/academy' },
  openGraph: {
    type: 'website',
    url: 'https://app.stockman.pro/academy',
    siteName: 'Stockman',
    title: 'Stockman Academy — Formation certifiante en gestion de commerce',
    description:
      'Formez-vous à la gestion commerciale moderne (catalogue, marges, caisse, stock, crédit client, trésorerie) et obtenez votre certificat Stockman vérifiable par QR code.',
    locale: 'fr_FR',
  },
  twitter: {
    card: 'summary',
    title: 'Stockman Academy — Formation certifiante en gestion de commerce',
    description:
      'Formation en gestion commerciale moderne et certificat Stockman vérifiable par QR code.',
  },
  robots: { index: true, follow: true },
};

export default function AcademyPage() {
    return <AcademyPortal />;
}
