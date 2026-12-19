import { NextResponse, type NextRequest } from 'next/server';
import { RESERVED_SHOP_SUBDOMAINS } from './storefront/subdomain';

// robots.txt et sitemap.xml sont servis par des gestionnaires dynamiques rangés
// sous /seo/... et /shop/<boutique>/seo-sitemap, puis réécrits ici vers leurs
// adresses publiques. Raison : le constructeur Vercel traite tout chemin se
// terminant par /robots.txt ou /sitemap.xml comme un fichier statique de
// métadonnées ; un gestionnaire dynamique placé directement à cette adresse
// est présent dans le build mais répond 404 en production (vérifié le
// 19 décembre 2026 sur app.stockman.pro et les sous-domaines boutiques).
const SEO_REWRITES: Record<string, string> = {
    '/robots.txt': '/seo/robots',
    '/sitemap.xml': '/seo/sitemap',
};

export function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    const seoTarget = SEO_REWRITES[pathname];
    if (seoTarget) {
        const url = request.nextUrl.clone();
        url.pathname = seoTarget;
        return NextResponse.rewrite(url);
    }

    // Ancienne adresse app.stockman.pro/shop/<boutique> : redirection permanente vers
    // <boutique>.stockman.pro, seulement une fois les sous-domaines ouverts en production
    // (STOCKMAN_SHOP_SUBDOMAINS_ENABLED=true côté serveur web et backend, DNS Cloudflare actif).
    // Tant que l'interrupteur est fermé, rien ne change pour les boutiques en ligne.
    if (process.env.STOCKMAN_SHOP_SUBDOMAINS_ENABLED === 'true') {
        const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
            .split(',')[0].trim().split(':')[0].toLowerCase();
        if (host === 'app.stockman.pro') {
            const match = /^\/shop\/([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)(\/.*)?$/.exec(pathname);
            if (match && !RESERVED_SHOP_SUBDOMAINS.has(match[1])) {
                const target = new URL(`https://${match[1]}.stockman.pro${match[2] || '/'}`);
                target.search = request.nextUrl.search;
                return NextResponse.redirect(target, 308);
            }
        }
    }

    // Plan d'une boutique à son ancienne adresse, quand la redirection
    // ci-dessus ne s'applique pas (sous-domaines fermés ou autre hôte).
    const shopSitemap = /^\/shop\/([a-z0-9-]{2,80})\/sitemap\.xml$/.exec(pathname);
    if (shopSitemap) {
        const url = request.nextUrl.clone();
        url.pathname = `/shop/${shopSitemap[1]}/seo-sitemap`;
        return NextResponse.rewrite(url);
    }

    return NextResponse.next();
}

export const config = { matcher: ['/robots.txt', '/sitemap.xml', '/shop/:path*'] };
