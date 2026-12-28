import type { Metadata } from "next";
import FeaturesClient from "./FeaturesClient";

export const metadata: Metadata = {
  title: "Fonctionnalités Enterprise - app web de gestion stock, POS, CRM et comptabilité",
  description:
    "Stockman Enterprise : 12 modules web pour supermarchés, business, restaurants, boulangeries et activités de production.",
  alternates: { canonical: "https://app.stockman.pro/features" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: "https://app.stockman.pro/features",
    title: "Fonctionnalités Stockman Enterprise - Back-Office Web Professionnel",
    description:
      "12 modules pour piloter business, restauration et production depuis le web. Stock, CRM, compta et multi-boutiques.",
    images: [{ url: "https://app.stockman.pro/og-image.png", width: 1200, height: 630 }],
    locale: "fr_FR",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fonctionnalités Stockman Enterprise",
    description: "12 modules pour gérer votre activité depuis le web. Essai gratuit 1 mois.",
    images: ["https://app.stockman.pro/og-image.png"],
  },
  keywords: [
    "back-office web business", "logiciel gestion boutique", "caisse enregistreuse web",
    "comptabilité business", "CRM fidélité", "multi-boutiques", "gestion stock Afrique",
    "Stockman fonctionnalités", "logiciel supermarché", "logiciel restaurant", "logiciel boulangerie",
  ],
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebPage",
  name: "Fonctionnalités Stockman Enterprise",
  url: "https://app.stockman.pro/features",
  description: "12 modules professionnels pour gérer votre activité depuis le web.",
  breadcrumb: {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: "https://app.stockman.pro" },
      { "@type": "ListItem", position: 2, name: "Fonctionnalités", item: "https://app.stockman.pro/features" },
    ],
  },
};

export default function FeaturesPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <FeaturesClient />
    </>
  );
}
