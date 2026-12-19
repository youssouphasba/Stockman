import { isCustomStorefrontHost, requestHost, shopSlugFromSubdomain, requestOrigin } from '../../../storefront/server';
import { notFoundXml, shopSitemapResponse } from '../../../storefront/sitemap';

// Plan du site d'une boutique publique uniquement (sous-domaine ou domaine
// connecté), avec les adresses de cette boutique. app.stockman.pro est
// l'outil de gestion : pas de plan public, rien à soumettre à Google.
export async function GET() {
    const [host, origin] = await Promise.all([requestHost(), requestOrigin()]);
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (subdomainSlug) return shopSitemapResponse(`slug=${encodeURIComponent(subdomainSlug)}`, origin);
    if (isCustomStorefrontHost(host)) return shopSitemapResponse(`domain=${encodeURIComponent(host)}`, origin);
    return notFoundXml();
}
