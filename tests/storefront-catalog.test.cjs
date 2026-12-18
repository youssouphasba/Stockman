const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

// Modules purs de la boutique (recherche, filtres, produits liés, clé d'idempotence),
// importés tels quels depuis le code web : aucun doublon de logique dans le test.
const storefront = path.resolve(__dirname, '../web-app/src/storefront');
const load = (name) => import(pathToFileURL(path.join(storefront, name)).href);

const products = [
    { product_id: 'p1', name: 'Café en grains', description: 'Moulu sur demande', category: 'Épicerie', selling_price: 5000, available: true, sales_count: 3 },
    { product_id: 'p2', name: 'Thé vert', description: 'Feuilles entières', category: 'Épicerie', selling_price: 3000, available: false, sales_count: 2 },
    { product_id: 'p3', name: 'Café décaféiné', description: null, category: 'Épicerie', selling_price: 4500, available: true, sales_count: 1 },
    { product_id: 'p4', name: 'Savon au karité', description: 'Fait main', category: 'Beauté', selling_price: 2000, available: true, sales_count: 5 },
    { product_id: 'p5', name: 'Produit sans catégorie', description: null, category: null, selling_price: 1000, available: true, sales_count: 0 },
];

test('la recherche ignore les accents et exige chaque mot', async () => {
    const { matchesProductSearch, normalizeSearchText } = await load('catalogSearch.ts');
    assert.equal(normalizeSearchText('  Café  DÉCA '), 'cafe deca');
    assert.equal(matchesProductSearch(products[0], 'cafe moulu'), true);
    assert.equal(matchesProductSearch(products[0], 'café epicerie'), true);
    assert.equal(matchesProductSearch(products[0], 'cafe chocolat'), false);
    assert.equal(matchesProductSearch(products[2], 'decafeine'), true);
    assert.equal(matchesProductSearch(products[0], ''), true);
});

test('les filtres prix maximum, en stock et catégorie se combinent', async () => {
    const { filterCatalogProducts, categoryCounts } = await load('catalogSearch.ts');
    const ids = (list) => list.map((item) => item.product_id);
    assert.deepEqual(ids(filterCatalogProducts(products, { maxPrice: 4500 })), ['p2', 'p3', 'p4', 'p5']);
    assert.deepEqual(ids(filterCatalogProducts(products, { inStockOnly: true })), ['p1', 'p3', 'p4', 'p5']);
    assert.deepEqual(ids(filterCatalogProducts(products, { category: 'Épicerie', inStockOnly: true, maxPrice: 4600 })), ['p3']);
    assert.deepEqual(ids(filterCatalogProducts(products, { query: 'cafe', maxPrice: null })), ['p1', 'p3']);
    assert.equal(categoryCounts(products).get('Épicerie'), 3);
    assert.equal(categoryCounts(products).get('Beauté'), 1);
});

test('les produits liés sont ceux de la même catégorie, disponibles d’abord', async () => {
    const { relatedProducts } = await load('catalogSearch.ts');
    assert.deepEqual(relatedProducts(products, products[0]).map((item) => item.product_id), ['p3', 'p2']);
    assert.deepEqual(relatedProducts(products, products[3]), []);
    assert.deepEqual(relatedProducts(products, products[4]), []);
});

test('la clé d’idempotence est gardée pour le même envoi et renouvelée si le contenu change', async () => {
    const { checkoutFingerprint, checkoutKeyFor } = await load('checkout.ts');
    let counter = 0;
    const create = () => `cle-${++counter}`;
    const body = { items: [{ product_id: 'p1', quantity: 1 }], customer_name: 'Awa' };
    const first = checkoutKeyFor(null, checkoutFingerprint(body), create);
    const retry = checkoutKeyFor(first.state, checkoutFingerprint({ ...body }), create);
    assert.equal(retry.key, first.key);
    const changed = checkoutKeyFor(retry.state, checkoutFingerprint({ ...body, items: [{ product_id: 'p1', quantity: 2 }] }), create);
    assert.notEqual(changed.key, first.key);
});
