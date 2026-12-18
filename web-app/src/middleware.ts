import { NextResponse, type NextRequest } from 'next/server';
import { RESERVED_SHOP_SUBDOMAINS } from './storefront/subdomain';

// Ancienne adresse app.stockman.pro/shop/<boutique> : redirection permanente vers
// <boutique>.stockman.pro, seulement une fois les sous-domaines ouverts en production
// (STOCKMAN_SHOP_SUBDOMAINS_ENABLED=true côté serveur web et backend, DNS Cloudflare actif).
// Tant que l'interrupteur est fermé, rien ne change pour les boutiques en ligne.
export function middleware(request: NextRequest) {
    if (process.env.STOCKMAN_SHOP_SUBDOMAINS_ENABLED !== 'true') return NextResponse.next();
    const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
        .split(',')[0].trim().split(':')[0].toLowerCase();
    if (host !== 'app.stockman.pro') return NextResponse.next();
    const match = /^\/shop\/([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)(\/.*)?$/.exec(request.nextUrl.pathname);
    if (!match || RESERVED_SHOP_SUBDOMAINS.has(match[1])) return NextResponse.next();
    const target = new URL(`https://${match[1]}.stockman.pro${match[2] || '/'}`);
    target.search = request.nextUrl.search;
    return NextResponse.redirect(target, 308);
}

export const config = { matcher: ['/shop/:path*'] };
