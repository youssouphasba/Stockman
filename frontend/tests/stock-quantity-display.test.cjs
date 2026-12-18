const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Stock quantity switch lives in Produits affichés on mobile and web', () => {
  const mobile = read('frontend/app/(tabs)/settings.tsx');
  const productsStep = mobile.slice(mobile.indexOf("title={t('settings_screen.produits_affiches')}"), mobile.indexOf("title={t('settings_screen.apparence')}"));
  assert.match(productsStep, /afficher_nombre_pieces_stock/);
  assert.match(productsStep, /show_stock_quantity: value/);
  assert.match(productsStep, /value=\{ecommerceDraft\.show_stock_quantity !== false\}/);

  const web = read('web-app/src/components/SettingsWorkspace.tsx');
  const webStep = web.slice(web.indexOf('title="Produits affichés"'), web.indexOf('title="Apparence"'));
  assert.match(webStep, /Afficher le nombre de pièces en stock/);
  assert.match(webStep, /show_stock_quantity: event\.target\.checked/);
  assert.match(webStep, /checked=\{ecommerceDraft\.show_stock_quantity !== false\}/);
});

test('Basic storefront shows Disponible without a number when the switch is off', () => {
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  assert.equal((basic.match(/show_stock_quantity === false \? 'Disponible'/g) || []).length, 2);
  assert.match(basic, /disponible\(s\)/);
});

test('Theme storefront hides the Plus que badge when the switch is off', () => {
  const card = read('web-app/src/storefront/commerce-ui.tsx');
  assert.match(card, /showStockQuantity && product\.available && product\.quantity > 0 && product\.quantity <= 3/);
  const sections = read('web-app/src/storefront/sections.tsx');
  assert.match(sections, /showStockQuantity=\{context\.site\.show_stock_quantity !== false\}/);
});
