import type { Metadata } from 'next';
import AcademyPortal from '@/components/AcademyPortal';

export const metadata: Metadata = {
    title: 'Stockman Academy — Formation certifiante en gestion de commerce',
    description:
        'Formez-vous à la gestion commerciale moderne (catalogue, marges, caisse, stock, crédit client, trésorerie) et obtenez votre certificat Stockman vérifiable par QR code.',
  robots: { index: true, follow: true },
};

export default function AcademyPage() {
    return <AcademyPortal />;
}
