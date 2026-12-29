import type { Metadata } from "next";
import HomeClient from "./HomeClient";
import StorefrontClient from "./shop/[slug]/StorefrontClient";
import { notFound, permanentRedirect } from "next/navigation";
import { fetchShopByDomain, fetchShopBySlug, isCustomStorefrontHost, shopSlugFromSubdomain, requestHost, requestLanguage, requestOrigin, shopJsonLd, shopMetadata } from "../storefront/server";

export async function generateMetadata(): Promise<Metadata> {
  const host = await requestHost();
  const subdomainSlug = shopSlugFromSubdomain(host);
  if (subdomainSlug || isCustomStorefrontHost(host)) {
    const payload = subdomainSlug ? await fetchShopBySlug(subdomainSlug) : await fetchShopByDomain(host);
    if (payload?.site?.slug) return shopMetadata(payload, await requestOrigin(), await requestLanguage());
    return { title: { absolute: "Boutique introuvable" }, robots: { index: false, follow: false } };
  }
  return metadata;
}

const metadata: Metadata = {
  title: "Stockman Enterprise - application web de gestion | Connexion",
  description:
    "Application web Stockman pour piloter stock, ventes, CRM, comptabilite, equipe et multi-boutiques. Starter et Pro consultent le web, Enterprise ajoute les actions completes.",
  alternates: { canonical: "https://app.stockman.pro" },
  openGraph: {
    type: "website",
    url: "https://app.stockman.pro",
    siteName: "Stockman",
    title: "Stockman - Back-Office Enterprise",
    description:
      "Starter et Pro consultent le web et pilotent surtout sur mobile. Enterprise ajoute le back-office web complet pour business, restauration et activites de production.",
    images: [{ url: "https://app.stockman.pro/og-image.png", width: 1200, height: 630, alt: "Stockman Back-Office" }],
    locale: "fr_FR",
  },
  twitter: {
    card: "summary_large_image",
    title: "Stockman - Back-Office Enterprise",
    description: "Starter et Pro consultent le web. Enterprise ajoute les actions web completes, le CRM, la comptabilite et le multi-boutiques.",
    images: ["https://app.stockman.pro/og-image.png"],
  },
  robots: { index: true, follow: true },
  keywords: [
    "gestion de stock", "logiciel caisse", "back-office business",
    "comptabilite business", "CRM boutique", "Stockman Enterprise",
    "logiciel inventaire Afrique", "gestion boutique en ligne", "application web gestion business",
    "logiciel supermarche", "logiciel restaurant",
  ],
};

export default async function Page() {
  const host = await requestHost();
  const subdomainSlug = shopSlugFromSubdomain(host);
  if (subdomainSlug || isCustomStorefrontHost(host)) {
    const payload = subdomainSlug ? await fetchShopBySlug(subdomainSlug) : await fetchShopByDomain(host);
    const slug = payload?.site?.slug;
    if (!slug) notFound();
    if (subdomainSlug && slug !== subdomainSlug) permanentRedirect(payload.site.base_url);
    const jsonLd = shopJsonLd(payload, await requestOrigin(), await requestLanguage());
    return (
      <>
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
        <StorefrontClient slug={slug} modelId={payload.site.model_id} initialPayload={payload} />
      </>
    );
  }
  // Données structurées Stockman : seulement ici, jamais sur la boutique d'un commerçant.
  const softwareJsonLd = JSON.stringify({
    "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Stockman",
    applicationCategory: "BusinessApplication", operatingSystem: "Web, iOS, Android",
    url: "https://app.stockman.pro",
    description: "Logiciel de gestion de stock et back-office professionnel pour business. Dashboard, Caisse POS, Comptabilité P&L, CRM, Multi-boutiques.",
    inLanguage: ["fr", "en", "ar"],
    author: { "@type": "Organization", name: "Stockman", url: "https://stockman.pro" },
    // Prix publics France vérifiés dans le code (backend/services/pricing.py
    // et src/data/marketing.ts) ; essai gratuit 1 mois sans carte bancaire.
    offers: [
      { "@type": "Offer", name: "Starter", price: "6.99", priceCurrency: "EUR",
        url: "https://app.stockman.pro/pricing",
        description: "Starter mobile : 6,99 € par mois en France, après 1 mois d'essai gratuit sans carte bancaire.",
        priceSpecification: { "@type": "UnitPriceSpecification", price: "6.99", priceCurrency: "EUR", billingDuration: "P1M", unitText: "mois" } },
      { "@type": "Offer", name: "Pro", price: "9.99", priceCurrency: "EUR",
        url: "https://app.stockman.pro/pricing",
        description: "Pro mobile : 9,99 € par mois en France, après 1 mois d'essai gratuit sans carte bancaire.",
        priceSpecification: { "@type": "UnitPriceSpecification", price: "9.99", priceCurrency: "EUR", billingDuration: "P1M", unitText: "mois" } },
      { "@type": "Offer", name: "Enterprise", price: "14.99", priceCurrency: "EUR",
        url: "https://app.stockman.pro/pricing",
        description: "Enterprise mobile et web : 14,99 € par mois en France, après 1 mois d'essai gratuit sans carte bancaire.",
        priceSpecification: { "@type": "UnitPriceSpecification", price: "14.99", priceCurrency: "EUR", billingDuration: "P1M", unitText: "mois" } },
    ],
  });
  return (<><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: softwareJsonLd }} /><HomeClient /></>);
}
