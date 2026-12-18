const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadServer() {
  const source = read('web-app/src/storefront/server.ts')
    .replace("import type { Metadata } from 'next';", '')
    .replace("import { headers } from 'next/headers';", 'const headers = async () => new Map();');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const sandbox = { exports: {}, module: { exports: {} }, console, URL, Intl, process, fetch: async () => { throw new Error('no network in test'); } };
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
  assert.match(read('web-app/src/storefront/ProductPageView.tsx'), /initialPayload=\{shopPayload/);
  assert.match(read('web-app/src/storefront/sitemap.ts'), /payload\.site\.base_url \|\| base/);
  assert.match(read('web-app/src/app/robots.txt/route.ts'), /Allow: \/api\/public\/ecommerce\//);
  assert.doesNotMatch(read('web-app/src/app/layout.tsx'), /SoftwareApplication/);
});
