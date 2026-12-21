// Worker Cloudflare des sous-domaines boutique : <boutique>.stockman.pro relaie vers
// l'application web Stockman (Vercel) en gardant l'adresse d'origine, pour que le
// rendu serveur, le canonical, le sitemap et les liens produits utilisent le sous-domaine.
// L'application de gestion app.stockman.pro ne passe jamais par ce Worker.
//
// Test sans DNS de production : sur l'adresse *.workers.dev du Worker, ouvrir
// /__shop/<boutique>/... relaie la boutique demandée avec le même routage.

export const RESERVED = new Set([
  'app', 'www', 'api', 'admin', 'mail', 'smtp', 'imap', 'pop', 'ftp', 'ns1', 'ns2', 'dns',
  'stockman', 'support', 'aide', 'help', 'blog', 'academy', 'pricing', 'tarifs', 'features',
  'privacy', 'terms', 'preview', 'pay', 'shop', 'boutique', 'boutiques', 'static', 'cdn',
  'assets', 'media', 'images', 'dev', 'staging', 'test', 'demo', 'status', 'auth', 'login',
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

export function shopSlugFromHostname(hostname) {
  const match = /^([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)\.stockman\.pro$/.exec(hostname || '');
  if (!match || RESERVED.has(match[1])) return null;
  return match[1];
}

export function resolveShop(url) {
  const fromHost = shopSlugFromHostname(url.hostname);
  if (fromHost) return { slug: fromHost, path: url.pathname };
  // Adresse de test *.workers.dev : /__shop/<boutique>/chemin
  if (url.hostname.endsWith('.workers.dev')) {
    const match = /^\/__shop\/([a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?)(\/.*)?$/.exec(url.pathname);
    if (match && !RESERVED.has(match[1]) && SLUG_RE.test(match[1])) {
      return { slug: match[1], path: match[2] || '/' };
    }
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const shop = resolveShop(url);
    if (!shop) {
      // La route wildcard *.stockman.pro/* voit aussi les adresses existantes :
      // application, site et API passent sans changement vers leur origine.
      if (['app.stockman.pro', 'www.stockman.pro', 'api.stockman.pro'].includes(url.hostname)) {
        return fetch(request);
      }
      return new Response('Boutique introuvable', { status: 404 });
    }

    const origin = (env.STOCKMAN_WEB_ORIGIN || 'https://app.stockman.pro').replace(/\/$/, '');
    const target = new URL(`${origin}${shop.path}`);
    target.search = url.search;
    // Robots et sitemap dépendent de la boutique, mais toutes les boutiques
    // partagent la même adresse interne app.stockman.pro. Le paramètre interne
    // donne à chaque boutique sa propre clé de cache, même si un cache partagé
    // ignore les en-têtes Host et X-Stockman-Shop-Slug.
    if (shop.path === '/robots.txt' || shop.path === '/sitemap.xml') {
      target.searchParams.set('__stockman_shop', shop.slug);
    }

    const headers = new Headers(request.headers);
    // L'application web lit l'adresse d'origine pour servir la bonne boutique et ses métadonnées.
    headers.set('x-forwarded-host', `${shop.slug}.stockman.pro`);
    headers.set('x-forwarded-proto', 'https');
    headers.set('x-stockman-shop-slug', shop.slug);
    headers.delete('host');

    const isSeoFile = shop.path === '/robots.txt' || shop.path === '/sitemap.xml';
    const response = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: 'manual',
      ...(isSeoFile ? { cf: { cacheEverything: false, cacheTtl: 0 } } : {}),
    });

    // Les redirections internes de l'application restent sur le sous-domaine de la boutique.
    const location = response.headers.get('location');
    if (location && location.startsWith(origin)) {
      const fixed = new Headers(response.headers);
      fixed.set('location', `https://${shop.slug}.stockman.pro${location.slice(origin.length)}`);
      return new Response(response.body, { status: response.status, headers: fixed });
    }
    return response;
  },
};
