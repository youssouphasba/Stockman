const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadShared() {
  const exports = {};
  const compiled = ts.transpileModule(read('shared/restaurant.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, { exports });
  return exports;
}

test('Wave QR : Sénégal + configuré seulement, sinon aucun bouton', () => {
  const shared = loadShared();
  const sn = { countryCode: 'SN', currency: 'XOF', serverConfig: { available: true } };
  assert.equal(shared.mobileMoneyButtons({ ...sn, waveQrConfigured: true }).waveQr, true);
  assert.equal(shared.mobileMoneyButtons({ ...sn, waveQrConfigured: false }).waveQr, false);
  assert.equal(shared.mobileMoneyButtons({ ...sn, countryCode: 'FR', currency: 'EUR', waveQrConfigured: true }).any, false);
  assert.equal(shared.mobileMoneyButtons({ ...sn, serverConfig: { available: false }, waveQrConfigured: true }).waveQr, false);

  const qrOnly = {
    mobile_money_available: true,
    wave: { available: false, phone: null, link: null, qr_available: true },
    orange_money: { available: false, qr_available: false },
  };
  assert.equal(shared.hasMobileMoneyButton(qrOnly), true);
  assert.ok(shared.splitMethodChoices(qrOnly).some((choice) => choice.key === 'wave'));
  assert.equal(shared.hasMobileMoneyButton(shared.NO_MOBILE_MONEY_OPTIONS), false);
});

test('API Wave mobile et web : mêmes endpoints, secrets jamais réaffichés', () => {
  for (const file of ['frontend/services/api.ts', 'web-app/src/services/api.ts']) {
    const api = read(file);
    assert.ok(api.includes("request<WaveStatus>('/wave/status')"), file);
    assert.ok(api.includes("request<WaveStatus>('/wave/connection'"), file);
    assert.ok(api.includes("method: 'PUT'"), file);
    assert.ok(api.includes("method: 'DELETE'"), file);
    assert.ok(api.includes("request<WaveIntent>('/pos/wave/qr'"), file);
    assert.ok(api.includes('`/wave/payments/${encodeURIComponent(paymentRef)}`'), file);
    // Le statut ne transporte aucun secret en retour.
    const statusType = api.slice(api.indexOf('export type WaveStatus'), api.indexOf('export function isWaveConnected'));
    assert.ok(!/api_key\??:/.test(statusType), file);
    assert.ok(!/webhook_secret\??:/.test(statusType), file);
  }
});

test('Réglages boutique : connexion guidée, champs masqués, effacés après enregistrement', () => {
  const mobile = read('frontend/components/WaveConnectionCard.tsx');
  assert.ok(mobile.includes('secureTextEntry'));
  assert.ok(mobile.includes("setApiKey('')"));
  assert.ok(mobile.includes("setWebhookSecret('')"));
  assert.ok(mobile.includes('waveApi.updateConnection'));
  assert.ok(mobile.includes('waveApi.disconnect'));
  const web = read('web-app/src/components/WaveConnectionSettings.tsx');
  assert.ok(web.includes('type="password"'));
  assert.ok(web.includes("setApiKey('')"));
  assert.ok(web.includes("setWebhookSecret('')"));
  // Montée uniquement dans le bloc Wave, lui-même gardé Sénégal + admin.
  assert.ok(read('frontend/components/EcommercePaymentCard.tsx').includes('<WaveConnectionCard'));
  assert.ok(read('web-app/src/components/EcommercePaymentSettings.tsx').includes('<WaveConnectionSettings'));
});

test('Caisse mobile et web : QR montant pré-rempli, polling, encaissement après paid', () => {
  const mobile = read('frontend/app/(tabs)/pos.tsx');
  assert.ok(mobile.includes('waveApi.createPosQr'));
  assert.ok(mobile.includes('waveApi.getPaymentStatus'));
  assert.ok(mobile.includes("handleCheckout('wave')"));
  assert.ok(mobile.includes("from 'react-native-qrcode-svg'"));
  const web = read('web-app/src/components/POS.tsx');
  assert.ok(web.includes('waveApi.createPosQr'));
  assert.ok(web.includes('waveApi.getPaymentStatus'));
  assert.ok(web.includes("handleCheckout('wave')"));
  assert.ok(web.includes("from 'qrcode.react'"));
});

test('Boutique : QR/lien Wave de la commande et polling du paiement', () => {
  const shop = read('web-app/src/storefront/OrderPayment.tsx');
  assert.ok(shop.includes('/wave-qr'));
  assert.ok(shop.includes('/api/wave/payments/'));
  assert.ok(shop.includes("chosen.id === 'wave' && chosen.has_qr_api"));
  assert.ok(shop.includes('QRCodeSVG'));
});

test('Addition : QR Wave seulement pour des parts toutes Wave', () => {
  for (const file of ['frontend/components/SplitBillModal.tsx', 'web-app/src/components/SplitBillModal.tsx']) {
    const modal = read(file);
    assert.ok(modal.includes('selectedAllWave'), file);
    assert.ok(modal.includes('onWaveQr'), file);
    assert.ok(modal.includes('QR Wave'), file);
  }
});
