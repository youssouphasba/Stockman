const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadCollections() {
  const js = ts.transpileModule(read('web-app/src/storefront/collections.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const sandbox = { exports: {}, module: { exports: {} }, console };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(js, sandbox);
  return sandbox.module.exports;
}

function loadServer() {
  const collections = loadCollections();
  const source = read('web-app/src/storefront/server.ts')
    .replace("import type { Metadata } from 'next';", '')
    .replace("import { headers } from 'next/headers';", 'const headers = async () => new Map();')
    .replace("import { RESERVED_SHOP_SUBDOMAINS, shopSlugFromSubdomain } from './subdomain';", 'const shopSlugFromSubdomain = () => null; const RESERVED_SHOP_SUBDOMAINS = new Set(["app", "www", "api"]);')
    .replace("import { findPolicy, isCollectionSlug, publicCollections } from './collections';", '')
    .replace("import type { StorefrontCollection, StorefrontPolicy, StorefrontProduct } from './types';", '')
    .replace("export { RESERVED_SHOP_SUBDOMAINS, shopSlugFromSubdomain } from './subdomain';", '');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const sandbox = { exports: {}, module: { exports: {} }, console, URL, Intl, process, findPolicy: collections.findPolicy, isCollectionSlug: collections.isCollectionSlug, publicCollections: collections.publicCollections, fetch: async () => { throw new Error('no network in test'); } };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(js, sandbox);
  return sandbox.module.exports;
}

const payload = {
  site: { slug: 'ma-boutique', name: 'Ma Boutique', currency: 'EUR', base_url: 'https://www.ma-boutique.fr', seo_title: 'Ma Boutique à Creil', seo_description: 'Sacs et accessoires à Creil, commande en ligne.', address: '1 rue Test, Creil', phone: '+33600000000' },
  products: [{ product_id: 'prod_a', name: 'Sac cuir', description: 'Sac en cuir', selling_price: 49.9, quantity: 3, category: 'Sacs', image: '/api/public/ecommerce/ma-boutique/products/prod_a/image?v=1', available: true }],
};

test('shop metadata: merchant SEO title, canonical custom domain, OpenGraph and Twitter', () => {
  const server = loadServer();
  const meta = server.shopMetadata(payload, 'https://app.stockman.pro');
  assert.equal(meta.title.absolute, 'Ma Boutique à Creil');
  assert.equal(meta.description, 'Sacs et accessoires à Creil, commande en ligne.');
  assert.equal(meta.alternates.canonical, 'https://www.ma-boutique.fr');
  assert.equal(meta.openGraph.url, 'https://www.ma-boutique.fr');
  assert.equal(meta.openGraph.siteName, 'Ma Boutique');
  assert.match(meta.openGraph.images[0].url, /^https:\/\/app\.stockman\.pro\/api\//);
  assert.equal(meta.twitter.card, 'summary_large_image');
  assert.equal(meta.robots.googleBot['max-image-preview'], 'large');
});

test('shop JSON-LD exposes store and product offers with price and availability', () => {
  const server = loadServer();
  const data = JSON.parse(server.shopJsonLd(payload, 'https://app.stockman.pro'));
  assert.equal(data['@type'], 'Store');
  assert.equal(data.url, 'https://www.ma-boutique.fr');
  assert.equal(data.makesOffer[0].price, 49.9);
  assert.equal(data.makesOffer[0].priceCurrency, 'EUR');
  assert.equal(data.makesOffer[0].availability, 'https://schema.org/InStock');
  assert.equal(data.makesOffer[0].url, 'https://www.ma-boutique.fr/produit/prod_a');
});

test('product metadata and JSON-LD keep canonical, price and availability', () => {
  const server = loadServer();
  const productPayload = { site: payload.site, product: payload.products[0] };
  const meta = server.productMetadata(productPayload, 'https://app.stockman.pro');
  assert.equal(meta.title.absolute, 'Sac cuir · Ma Boutique');
  assert.equal(meta.alternates.canonical, 'https://www.ma-boutique.fr/produit/prod_a');
  const data = JSON.parse(server.productJsonLd(productPayload, 'https://app.stockman.pro'));
  assert.equal(data['@type'], 'Product');
  assert.equal(data.offers.price, 49.9);
  assert.equal(data.offers.availability, 'https://schema.org/InStock');
});

test('storefront pages render server payload and sitemap uses canonical base', () => {
  assert.match(read('web-app/src/app/shop/[slug]/page.tsx'), /initialPayload=\{payload\}/);
  assert.match(read('web-app/src/app/shop/[slug]/page.tsx'), /notFound\(\)/);
  assert.match(read('web-app/src/app/page.tsx'), /initialPayload=\{payload\}/);
  assert.match(read('web-app/src/storefront/ProductPageView.tsx'), /initialPayload=\{mergedShopPayload/);
  assert.match(read('web-app/src/storefront/sitemap.ts'), /payload\.site\.base_url \|\| base/);
  assert.match(read('web-app/src/app/seo/robots/route.ts'), /Allow: \/api\/public\/ecommerce\//);
  assert.doesNotMatch(read('web-app/src/app/layout.tsx'), /SoftwareApplication/);
});

test('shop subdomain hostname resolves slug, reserved names refused', () => {
  const source = read('web-app/src/storefront/subdomain.ts');
  const js = require('typescript').transpileModule(source, { compilerOptions: { module: require('typescript').ModuleKind.CommonJS, target: require('typescript').ScriptTarget.ES2022 } }).outputText;
  const sandbox = { exports: {}, module: { exports: {} }, console };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(js, sandbox);
  const { shopSlugFromSubdomain } = sandbox.module.exports;
  assert.equal(shopSlugFromSubdomain('magasin-de-bitik-bi.stockman.pro'), 'magasin-de-bitik-bi');
  for (const reserved of ['app', 'www', 'api', 'admin', 'mail', 'stockman']) {
    assert.equal(shopSlugFromSubdomain(`${reserved}.stockman.pro`), null, reserved);
  }
  assert.equal(shopSlugFromSubdomain('app.stockman.pro'), null);
  assert.equal(shopSlugFromSubdomain('boutique.example.com'), null);
  // Routage par sous-domaine sur vitrine, produit et sitemap ; redirection ancienne adresse gardée par interrupteur.
  assert.match(read('web-app/src/app/page.tsx'), /shopSlugFromSubdomain/);
  assert.match(read('web-app/src/app/produit/[productId]/page.tsx'), /fetchProductBySlug\(subdomainSlug/);
  assert.match(read('web-app/src/app/seo/sitemap/route.ts'), /slug=\$\{encodeURIComponent\(subdomainSlug\)\}/);
  assert.match(read('web-app/src/middleware.ts'), /STOCKMAN_SHOP_SUBDOMAINS_ENABLED/);
  assert.match(read('web-app/src/middleware.ts'), /308/);
});

test('robots et sitemap servis hors des chemins statiques Vercel, réécrits par le middleware', () => {
  // Le constructeur Vercel sert tout chemin finissant par /robots.txt ou
  // /sitemap.xml comme un fichier statique : un gestionnaire dynamique placé
  // directement à cette adresse répond 404 en production malgré sa présence
  // dans le build. Les gestionnaires vivent donc sous /seo/... et le
  // middleware réécrit les adresses publiques dessus.
  const fs = require('node:fs');
  const path = require('node:path');
  const appDir = path.join(__dirname, '..', '..', 'web-app', 'src', 'app');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'robots.txt' || entry.name === 'sitemap.xml') offenders.push(path.join(dir, entry.name));
      walk(path.join(dir, entry.name));
    }
  };
  walk(appDir);
  assert.deepEqual(offenders, []);
  const middleware = read('web-app/src/middleware.ts');
  assert.match(middleware, /'\/robots\.txt': '\/seo\/robots'/);
  assert.match(middleware, /'\/sitemap\.xml': '\/seo\/sitemap'/);
  assert.match(middleware, /seo-sitemap/);
  assert.match(middleware, /matcher: \['\/robots\.txt', '\/sitemap\.xml', '\/shop\/:path\*'\]/);
});

test('app.stockman.pro page publique visible, onglets commerçant fermés, boutique indexable', () => {
  const robots = read('web-app/src/app/seo/robots/route.ts');
  // Boutique : autorisée, zones privées fermées, plan annoncé.
  assert.match(robots, /shopSlugFromSubdomain\(host\)/);
  assert.match(robots, /'Allow: \/api\/public\/ecommerce\/'/);
  assert.match(robots, /'Disallow: \/api\/'/);
  assert.match(robots, /'Disallow: \/pay'/);
  assert.match(robots, /Sitemap: \$\{origin\}\/sitemap\.xml/);
  // App : page publique visible, onglets et session du commerçant fermés.
  assert.match(robots, /APP_PUBLIC_PATHS = \['\/', '\/pricing', '\/features', '\/academy', '\/privacy', '\/terms'\]/);
  assert.match(robots, /'Disallow: \/api\/'/);
  assert.match(robots, /'Disallow: \/oauth'/);
  assert.match(robots, /'Disallow: \/'/);
  const sitemap = read('web-app/src/app/seo/sitemap/route.ts');
  assert.match(sitemap, /APP_PUBLIC_PATHS/);
  assert.doesNotMatch(sitemap, /sitemapIndexResponse/);
  // Accueil public indexable, défaut de gestion en noindex.
  assert.match(read('web-app/src/app/page.tsx'), /robots: \{ index: true, follow: true \}/);
  // Pages de gestion en noindex par défaut ; la boutique écrase avec index.
  assert.match(read('web-app/src/app/layout.tsx'), /robots: \{ index: false, follow: false \}/);
  assert.match(read('web-app/src/storefront/server.ts'), /robots: \{ index: true, follow: true/);
});

test('robots app autorise sitemap et robots malgré Disallow final', () => {
  const robots = read('web-app/src/app/seo/robots/route.ts');
  assert.match(robots, /'Allow: \/robots\.txt'/);
  assert.match(robots, /'Allow: \/sitemap\.xml'/);
});

test('boutique désactivée ou renommée : lecture fraîche, 308, robots fermé', () => {
  // Aucun cache sur la lecture publique : désactivation et renommage immédiats.
  assert.match(read('web-app/src/storefront/server.ts'), /cache: 'no-store'/);
  assert.doesNotMatch(read('web-app/src/storefront/server.ts'), /revalidate: REVALIDATE_SECONDS/);
  assert.match(read('web-app/src/storefront/sitemap.ts'), /cache: 'no-store'/);
  // Ancien préfixe : redirection permanente 308 partout, sitemap compris.
  for (const file of [
    'web-app/src/app/page.tsx',
    'web-app/src/app/produit/[productId]/page.tsx',
    'web-app/src/app/shop/[slug]/page.tsx',
    'web-app/src/app/shop/[slug]/produit/[productId]/page.tsx',
    'web-app/src/storefront/collectionPolicyRoutes.tsx',
  ]) {
    assert.match(read(file), /permanentRedirect/, file);
  }
  assert.match(read('web-app/src/storefront/sitemap.ts'), /status: 308/);
  // Robots d'une boutique désactivée/introuvable : tout fermé, aucun sitemap.
  const robots = read('web-app/src/app/seo/robots/route.ts');
  assert.match(robots, /shopIsOffline/);
  assert.match(robots, /'Disallow: \/panier'/);
  assert.match(robots, /'Disallow: \/commande'/);
  assert.match(robots, /'Disallow: \/compte'/);
});

test('descriptions landing jamais coupées en plein mot', () => {
  assert.doesNotMatch(read('landing-page/scripts/prerender-seo.mjs'), /slice\(0, 160\)/);
  assert.doesNotMatch(read('landing-page/src/FeaturePage.tsx'), /slice\(0, 160\)/);
  assert.match(read('landing-page/scripts/prerender-seo.mjs'), /metaDescription/);
  assert.match(read('landing-page/src/FeaturePage.tsx'), /metaDescription/);
});

test('lastmod boutique normalisé avec fuseau horaire', () => {
  const sitemap = read('web-app/src/storefront/sitemap.ts');
  assert.match(sitemap, /withZone/);
  assert.match(sitemap, /toISOString\(\)/);
  assert.doesNotMatch(sitemap, /<lastmod>\$\{escapeXml\(value\)\}<\/lastmod>/);
});
