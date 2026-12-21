import { isCustomStorefrontHost, requestHost, shopSlugFromSubdomain, requestOrigin } from '../../../storefront/server';
import { shopSitemapResponse } from '../../../storefront/sitemap';

// Boutique publique (sous-domaine ou domaine connecté) : plan de la boutique,
// aux adresses de la boutique. app.stockman.pro : plan limité aux pages
// publiques de présentation, aucun onglet ni écran du commerçant.
const APP_PUBLIC_PATHS = ['/', '/pricing', '/features', '/academy', '/privacy', '/terms'];

export async function GET() {
    const [host, origin] = await Promise.all([requestHost(), requestOrigin()]);
    const subdomainSlug = shopSlugFromSubdomain(host);
    if (subdomainSlug) return shopSitemapResponse(`slug=${encodeURIComponent(subdomainSlug)}`, origin);
    if (isCustomStorefrontHost(host)) return shopSitemapResponse(`domain=${encodeURIComponent(host)}`, origin);
    const entries = APP_PUBLIC_PATHS.map((path) => `<url><loc>${origin}${path === '/' ? '/' : path}</loc></url>`);
    return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`,
        { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate', 'Vary': 'Host, X-Forwarded-Host, X-Stockman-Shop-Slug' } },
    );
}
