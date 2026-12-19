const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('?preview=1 (visite commerçant) ne désactive pas le paiement, seul l’aperçu privé le fait', () => {
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  assert.match(basic, /usePlacedOrder\(slug, !privatePreview\)/);
  assert.match(basic, /OrderPaymentPanel[^>]*preview=\{privatePreview\}/);
  assert.doesNotMatch(basic, /usePlacedOrder\(slug, !isPreview\)/);
});

test('Commander et payer ouvre Stripe automatiquement après la commande', () => {
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  const theme = read('web-app/src/storefront/useStorefrontCommerce.ts');
  assert.match(basic, /startStripeCheckout\(\{ orderId: data\.order_id, token: data\.payment_token \}\)/);
  assert.match(theme, /startStripeCheckout\(\{ orderId: data\.order_id, token: data\.payment_token \}\)/);
});

test('?preview=1 affiche le choix de livraison Boxtal, Denkma et générique', () => {
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  assert.match(basic, /useBoxtalDelivery\(slug, Boolean\(payload\?\.site\.boxtal_delivery\), privatePreview/);
  assert.match(basic, /useDenkmaDelivery\(slug, Boolean\(payload\?\.site\.denkma_delivery\), privatePreview\)/);
  assert.match(basic, /slug, preview: privatePreview,/);
});
