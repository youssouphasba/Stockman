import { isCustomStorefrontHost, requestHost, requestOrigin, shopSlugFromSubdomain } from '../../../storefront/server';

// Deux régimes, selon l'hôte :
// - boutique publique (sous-domaine <boutique>.stockman.pro ou domaine connecté) :
//   indexable, plan du site annoncé, zones privées fermées ;
// - app.stockman.pro, l'outil de gestion du commerçant : jamais sur Google,
//   interdiction explicite et aucun plan du site.
export async function GET() {
    const host = await requestHost();
    const isShop = !!shopSlugFromSubdomain(host) || isCustomStorefrontHost(host);
    const lines = isShop
        ? [
            'User-agent: *',
            'Allow: /',
            'Allow: /api/public/ecommerce/',
            'Disallow: /api/',
            'Disallow: /preview',
            'Disallow: /pay',
            'Disallow: /oauth',
            'Disallow: /seo/',
            `Sitemap: ${await requestOrigin()}/sitemap.xml`,
            '',
        ]
        : ['User-agent: *', 'Disallow: /', ''];
    return new Response(lines.join('\n'), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, s-maxage=86400' },
    });
}
