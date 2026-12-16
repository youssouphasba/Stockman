const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');

function loadShared() {
  const filename = path.join(repoRoot, 'shared/restaurant.ts');
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext('(function(require, module, exports) {' + compiled + '\n})')(
    () => { throw new Error('shared/restaurant.ts must stay dependency-free'); },
    module, module.exports,
  );
  return module.exports;
}

const shared = loadShared();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Mobile Money: Sénégal + configuré par le propriétaire, sinon aucun bouton', () => {
  const sn = { countryCode: 'SN', currency: 'XOF' };
  assert.deepEqual(
    { ...shared.mobileMoneyButtons({ ...sn, serverConfig: { available: true, wave: true, orange_money: false, orange_qr: false } }) },
    { wave: true, orangeMoney: false, orangeQr: false, any: true },
  );
  // Sénégal mais rien configuré
  assert.equal(shared.mobileMoneyButtons({ ...sn, serverConfig: { available: true, wave: false, orange_money: false, orange_qr: false } }).any, false);
  // Configuré mais hors Sénégal
  assert.equal(shared.mobileMoneyButtons({ countryCode: 'FR', currency: 'EUR', waveConfigured: true, orangeQrConfigured: true }).any, false);
  // XOF hors Sénégal (autre pays) : refusé aussi
  assert.equal(shared.mobileMoneyButtons({ countryCode: 'ML', currency: 'XOF', waveConfigured: true }).any, false);
  // Serveur dit non disponible
  assert.equal(shared.mobileMoneyButtons({ ...sn, serverConfig: { available: false, wave: true } }).any, false);
});

test('Réglages: effets client paiement avant préparation et rupture', () => {
  assert.equal(shared.paymentTimingBlocksKitchenSend({ payment_timing: 'before_prep' }, true), true);
  assert.equal(shared.paymentTimingBlocksKitchenSend({ payment_timing: 'after_meal' }, true), false);
  assert.equal(shared.paymentTimingBlocksKitchenSend({ payment_timing: 'before_prep' }, false), false);
  assert.equal(shared.stockoutDecision({ stockout_behavior: 'warn' }, 0, 1), 'warn');
  assert.equal(shared.stockoutDecision({ stockout_behavior: 'block' }, 0, 1), 'block');
  assert.equal(shared.stockoutDecision({ stockout_behavior: 'block' }, 5, 1), 'ok');
  assert.equal(shared.STAFF_LIMITS_BY_PLAN.starter, 3);
  assert.match(shared.RESTAURANT_SUBSCRIPTION_FEATURES.starter.usersLabel, /opérateurs PIN/);
  assert.equal(shared.isWebConsultationOnly('starter'), true);
  assert.equal(shared.isWebConsultationOnly('pro'), true);
  assert.equal(shared.isWebConsultationOnly('enterprise'), false);
});

test('Bascule PIN présente Salle/Cuisine/Réservations/Caisse, sans verrou Starter', () => {
  for (const rel of [
    'frontend/app/(tabs)/tables.tsx',
    'frontend/app/(tabs)/kitchen.tsx',
    'frontend/app/(tabs)/reservations.tsx',
    'frontend/app/(tabs)/pos.tsx',
    'frontend/app/(tabs)/restaurant.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /StaffPinSwitchModal/, rel);
    assert.doesNotMatch(src, /!== 'starter'\) && \(user\?\.role === 'staff'/, rel);
  }
  assert.doesNotMatch(read('web-app/src/components/Sidebar.tsx'), /!== 'starter'\) && \(user\?\.role === 'staff'/);
});

test('Échec de chargement des réglages bloque l’enregistrement (mobile + web)', () => {
  const mobile = read('frontend/components/RestaurantServiceSettingsModal.tsx');
  assert.match(mobile, /loadError/);
  assert.match(mobile, /disabled=\{saving \|\| loading \|\| !!loadError\}/);
  assert.doesNotMatch(mobile, /\.catch\(\(\) => \{\}\)/);
  const web = read('web-app/src/components/RestaurantServiceSettingsPanel.tsx');
  assert.match(web, /loadError/);
  assert.match(web, /consultationOnly/);
  assert.doesNotMatch(web, /\.catch\(\(\) => \{\}\)/);
});

test('Web: erreurs visibles, pas de liste vide sur échec, gating serveur pas localStorage', () => {
  const kitchen = read('web-app/src/components/KitchenDisplay.tsx');
  assert.match(kitchen, /loadError/);
  assert.doesNotMatch(kitchen, /kitchen\/ready'\)\.catch\(\(\) => \[\]\)/);
  assert.match(read('web-app/src/components/TableManagement.tsx'), /Salle non actualisée/);
  assert.match(read('web-app/src/components/Reservations.tsx'), /Réservations non chargées/);
  const api = read('web-app/src/services/api.ts');
  assert.doesNotMatch(api, /isConsultationOnlyWebMode/);
  assert.doesNotMatch(api, /localStorage\.getItem\(WEB_ACCESS_MODE_KEY\) === 'read_only'/);
});

test('Web: aucun menu page blanche (liste blanche des onglets rendus)', () => {
  const home = read('web-app/src/app/HomeClient.tsx');
  assert.match(home, /RENDERABLE_TABS/);
  assert.match(home, /sanitizeTab/);
  for (const tab of ['tables', 'reservations', 'kitchen', 'staff', 'ecommerce', 'orders']) {
    assert.ok(home.includes(`'${tab}'`), tab);
  }
});

test('Caisse mobile/web: aucun bouton Mobile Money générique inconditionnel', () => {
  for (const rel of ['frontend/app/(tabs)/pos.tsx', 'web-app/src/components/POS.tsx']) {
    const src = read(rel);
    assert.doesNotMatch(src, /autre opérateur/, rel);
    assert.match(src, /mobileMoneyButtons/, rel);
  }
});
