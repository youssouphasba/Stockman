import { isCustomStorefrontHost, requestHost, requestOrigin, shopSlugFromSubdomain } from '../../../storefront/server';

// Frontière exacte, selon l'hôte :
// - boutique publique (sous-domaine <boutique>.stockman.pro ou domaine connecté) :
//   indexable, plan du site annoncé, zones privées fermées ;
// - app.stockman.pro : seule la page publique de présentation et les pages
//   publiques (tarifs, fonctionnalités, academy, CGU, confidentialité) sont
//   visibles sur Google. Les onglets du commerçant vivent dans des fragments
//   (#inventory, #pos...) de la même adresse, jamais dans le HTML public, et
//   tout ce qui demande une session, l'API, l'admin et l'authentification
//   interne est fermé ci-dessous.
const APP_PUBLIC_PATHS = ['/', '/pricing', '/features', '/academy', '/privacy', '/terms'];

export async function GET() {
    const host = await requestHost();
    const origin = await requestOrigin();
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
            `Sitemap: ${origin}/sitemap.xml`,
            '',
        ]
        : [
            'User-agent: *',
            ...APP_PUBLIC_PATHS.map((path) => `Allow: ${path === '/' ? '/$' : path}`),
            // Sans ces deux autorisations, le « Disallow: / » final ferme aussi
            // le plan du site annoncé ci-dessous : Google répond alors
            // « Impossible de récupérer » malgré un sitemap en 200.
            'Allow: /robots.txt',
            'Allow: /sitemap.xml',
            'Disallow: /api/',
            'Disallow: /oauth',
            'Disallow: /preview',
            'Disallow: /pay',
            'Disallow: /seo/',
            'Disallow: /shop/',
            'Disallow: /certificat/',
            'Disallow: /*?',
            'Disallow: /',
            `Sitemap: ${origin}/sitemap.xml`,
            '',
        ];
    return new Response(lines.join('\n'), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=60, must-revalidate', 'Vary': 'Host, X-Forwarded-Host, X-Stockman-Shop-Slug' },
    });
}
