import { isCustomStorefrontHost, requestHost, shopSlugFromSubdomain, requestOrigin } from '../../storefront/server';
import { shopSitemapResponse, sitemapIndexResponse } from '../../storefront/sitemap';

// Domaine connecté : plan de sa boutique. app.stockman.pro : index des plans des boutiques.
export async function GET() {
    const [host, origin] = await Promise.all([requestHost(), requestOrigin()]);
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (subdomainSlug) return shopSitemapResponse(`slug=${encodeURIComponent(subdomainSlug)}`, origin);
    if (isCustomStorefrontHost(host)) return shopSitemapResponse(`domain=${encodeURIComponent(host)}`, origin);
    return sitemapIndexResponse(origin);
}
