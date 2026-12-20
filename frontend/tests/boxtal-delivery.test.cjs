const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');
const { frText } = require('./helpers/frT.cjs');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = (file) => JSON.parse(read(file).replace(/^\uFEFF/, ''));

function loadShipping() {
  const exports = {};
  const compiled = ts.transpileModule(read('frontend/utils/boxtalShipping.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports });
  return exports;
}

// Réglages techniques de test : valeurs neutres, jamais affichées par l'application.
const catalog = [
  { code: 'relay-a', label: 'Relais A', mode: 'relay', network: 'Réseau A' },
  { code: 'home-a', label: 'Domicile A', mode: 'home', network: null },
];
const status = {
  available: true,
  eligible: true,
  platform_enabled: true,
  connected: true,
  enabled: true,
  environment: 'production',
  key_hint: '1234',
  reason_code: 'active',
  sender: { first_name: 'Prénom', last_name: 'Nom', company: 'Boutique A', email: 'contact@boutique.example', phone: '0600000000', street: 'rue des Tests', number: '1', postal_code: '75001', city: 'Paris', country: 'FR' },
  parcel: { weight_kg: 1.5, length_cm: 30, width_cm: 20, height_cm: 10, content_category: 'category-a' },
  offers_catalog: catalog,
  offers: ['relay-a', 'home-a'],
  grids: { relay: [{ max_weight_kg: 1, price: 4.9 }, { max_weight_kg: 5, price: 7.9 }], home: [{ max_weight_kg: 2, price: 6.9 }] },
  free_shipping_threshold: 80,
  label_type: 'PDF_10x15',
  signup_url: 'https://example.invalid/inscription',
  developer_url: 'https://example.invalid/developpeur',
  setup_complete: true,
  missing: [],
};

test('Mobile and web share the same Boxtal rules', () => {
  assert.equal(read('frontend/utils/boxtalShipping.ts'), read('web-app/src/lib/boxtalShipping.ts'));
});

test('Each Boxtal connection state shows only the gestures that make sense in it', () => {
  const s = loadShipping();
  assert.equal(s.boxtalSettingsView(null).stateKey, 'loading');
  // Non éligible et non connecté : carte masquée, comme Denkma.
  assert.deepEqual({ ...s.boxtalSettingsView({ ...status, eligible: false, connected: false }) }, {
    visible: false, stateKey: 'not_eligible', tone: 'neutral', canConnect: false, canDisconnect: false, ready: false,
  });
  // Connecté mais devenu non éligible : la carte reste visible pour pouvoir déconnecter.
  assert.equal(s.boxtalSettingsView({ ...status, eligible: false }).visible, true);
  assert.equal(s.boxtalSettingsView({ ...status, connected: false, platform_enabled: false }).stateKey, 'platform_disabled');
  assert.equal(s.boxtalSettingsView({ ...status, connected: false }).canConnect, true);
  assert.equal(s.boxtalSettingsView({ ...status, setup_complete: false }).stateKey, 'setup_incomplete');
  assert.equal(s.boxtalSettingsView({ ...status, enabled: false }).stateKey, 'disabled');
  const active = s.boxtalSettingsView(status);
  assert.equal(active.stateKey, 'active');
  assert.equal(active.ready, true);
  assert.equal(active.canDisconnect, true);
});

test('Sandbox pilot can connect in test mode while the platform switch stays closed', () => {
  const s = loadShipping();
  // Pilote : interrupteur global fermé, mais la boutique test peut se connecter.
  const pilot = s.boxtalSettingsView({ ...status, connected: false, platform_enabled: false, sandbox_pilot: true });
  assert.equal(pilot.stateKey, 'not_connected');
  assert.equal(pilot.canConnect, true);
  assert.equal(pilot.visible, true);
  // Sans pilote, l'interrupteur fermé bloque toujours la connexion.
  const closed = s.boxtalSettingsView({ ...status, connected: false, platform_enabled: false, sandbox_pilot: false });
  assert.equal(closed.stateKey, 'platform_disabled');
  assert.equal(closed.canConnect, false);
  // Pilote avec plateforme ouverte : flux normal inchangé.
  assert.equal(s.boxtalSettingsView({ ...status, connected: false, sandbox_pilot: true }).stateKey, 'not_connected');
  // Les écrans forcent l'environnement sandbox et n'affichent que le choix test en pilote.
  for (const file of ['frontend/components/BoxtalSettingsCard.tsx', 'web-app/src/components/BoxtalSettingsPanel.tsx']) {
    const source = read(file);
    assert.match(source, /status\?\.sandbox_pilot\) && status\?\.platform_enabled === false/, file);
    assert.match(source, /environment: sandboxPilot \? 'sandbox' : environment/, file);
    assert.match(source, /boxtal_settings\.sandbox_pilot_note/, file);
  }
  assert.equal(
    frText('boxtal_settings.sandbox_pilot_note'),
    'Mode pilote : connexion en test (sandbox) uniquement, aucune étiquette réelle ne sera créée.',
  );
});

test('Settings draft validates sender, parcel, offers, grids and threshold before saving', () => {
  const s = loadShipping();
  const draft = s.boxtalDraftFromStatus(status);
  assert.deepEqual([...s.validateBoxtalSettings(draft, catalog)], []);
  const payload = s.boxtalSettingsPayload(draft);
  assert.equal(payload.sender.country, 'FR');
  assert.equal(payload.parcel.weight_kg, 1.5);
  assert.equal(payload.free_shipping_threshold, 80);
  assert.equal(payload.label_type, 'PDF_10x15');
  assert.deepEqual(JSON.parse(JSON.stringify(payload.grids.relay)), [{ max_weight_kg: 1, price: 4.9 }, { max_weight_kg: 5, price: 7.9 }]);

  const empty = s.boxtalDraftFromStatus({ ...status, sender: null, parcel: null, offers: [], grids: { relay: [], home: [] }, free_shipping_threshold: null });
  const missing = s.validateBoxtalSettings(empty, catalog);
  for (const code of ['sender_first_name', 'sender_email', 'parcel_weight', 'content_category', 'offers']) assert.ok(missing.includes(code), code);
  assert.equal(s.boxtalSettingsPayload(empty).free_shipping_threshold, null);

  // Une grille dont les poids ne croissent pas est refusée ; sans offre relais, sa grille n'est pas exigée.
  const badGrid = { ...draft, grids: { ...draft.grids, relay: [{ max_weight_kg: '5', price: '7,90' }, { max_weight_kg: '1', price: '4,90' }] } };
  assert.ok(s.validateBoxtalSettings(badGrid, catalog).includes('grid_relay'));
  const homeOnly = { ...draft, offers: ['home-a'], grids: { relay: [], home: draft.grids.home } };
  assert.deepEqual([...s.validateBoxtalSettings(homeOnly, catalog)], []);
  assert.deepEqual([...s.toggleBoxtalOffer(['home-a'], 'relay-a')], ['home-a', 'relay-a']);
  assert.deepEqual([...s.toggleBoxtalOffer(['home-a', 'relay-a'], 'relay-a')], ['home-a']);
  assert.equal(s.parseDecimal('1,5'), 1.5);
  assert.equal(s.parseDecimal(''), null);
});

test('Offers not enabled by Stockman in the admin do not count as chosen offers', () => {
  const s = loadShipping();
  const draft = s.boxtalDraftFromStatus(status);
  const lockedCatalog = catalog.map((offer) => ({ ...offer, platform_enabled: offer.code !== 'relay-a' }));
  // L'offre relais verrouillée ne suffit plus : sa grille n'est plus exigée,
  // l'offre domicile activée garde les réglages valides.
  const relayLocked = { ...draft, grids: { relay: [], home: draft.grids.home } };
  assert.deepEqual([...s.validateBoxtalSettings(relayLocked, lockedCatalog)], []);
  // Si toutes les offres choisies sont verrouillées, il manque une offre.
  const allLocked = catalog.map((offer) => ({ ...offer, platform_enabled: false }));
  assert.ok(s.validateBoxtalSettings(draft, allLocked).includes('offers'));
  // Les écrans commerçant verrouillent l'interrupteur des offres non activées.
  for (const file of ['frontend/components/BoxtalSettingsCard.tsx', 'web-app/src/components/BoxtalSettingsPanel.tsx']) {
    const source = read(file);
    assert.match(source, /platform_enabled === false/, file);
    assert.match(source, /offer_platform_disabled/, file);
  }
  // Le panneau admin pilote les offres plateforme, comme les moyens Stripe.
  const panel = read('web-app/src/components/admin/AdminBoxtalOffersPanel.tsx');
  assert.match(panel, /getBoxtalPlatformOffers/);
  assert.match(panel, /setBoxtalPlatformOffer/);
  assert.match(read('web-app/src/components/AdminDashboard.tsx'), /AdminBoxtalOffersPanel/);
});

test('Storefront fee is free from the merchant threshold, and the choice payload matches the contract', () => {
  const s = loadShipping();
  assert.equal(s.boxtalDeliveryFee(4.9, 79.99, 80), 4.9);
  assert.equal(s.boxtalDeliveryFee(4.9, 80, 80), 0);
  assert.equal(s.boxtalDeliveryFee(4.9, 500, null), 4.9);
  const address = { first_name: 'Prénom', last_name: 'Nom', street: 'rue des Tests', number: '2', postal_code: '69001', city: 'Lyon', country: 'fr', phone: '0600000000', email: 'client@example.invalid' };
  assert.deepEqual([...s.validateBoxtalAddress(address)], []);
  assert.ok(s.validateBoxtalAddress({ ...address, email: 'pas-un-email' }).includes('email'));
  const relay = s.boxtalChoicePayload({ offer_code: 'relay-a', label: 'Relais A', mode: 'relay', fee: 4.9 }, address, { code: 'point-a', name: 'Point A', street: 'rue du Point', postal_code: '69001', city: 'Lyon' });
  assert.equal(relay.provider, 'boxtal');
  assert.equal(relay.address.country, 'FR');
  assert.equal(relay.parcel_point.code, 'point-a');
  const home = s.boxtalChoicePayload({ offer_code: 'home-a', label: 'Domicile A', mode: 'home', fee: 6.9 }, address, { code: 'point-a', name: 'Point A' });
  assert.equal(home.parcel_point, null);
});

test('A Boxtal order shows its destination and state, and each gesture is gated by the shipment state', () => {
  const s = loadShipping();
  const order = {
    status: 'confirmed', total_amount: 50, delivery_fee: 4.9, amount_due: 54.9,
    delivery: {
      provider: 'boxtal', mode: 'relay', offer_code: 'relay-a', offer_label: 'Relais A', fee: 4.9,
      address: { first_name: 'Prénom', last_name: 'Nom', street: 'rue des Tests', number: '2', postal_code: '69001', city: 'Lyon', country: 'FR', phone: '0600000000', email: 'client@example.invalid' },
      parcel_point: { code: 'point-a', name: 'Point A', street: 'rue du Point', postal_code: '69001', city: 'Lyon' },
      status: 'pending',
    },
  };
  assert.equal(s.boxtalDestination(order.delivery), 'Point relais : Point A (rue du Point, 69001 Lyon)');
  assert.equal(s.boxtalDestination({ mode: 'home', address: order.delivery.address }), 'À domicile : 2 rue des Tests, 69001 Lyon, FR');
  assert.deepEqual({ ...s.boxtalState(order.delivery) }, { label: 'À expédier : créez l’étiquette Boxtal', tone: 'neutral' });
  assert.equal(s.boxtalState({ ...order.delivery, status: 'delivered' }).tone, 'success');
  assert.equal(s.boxtalState({ ...order.delivery, status: 'exception' }).tone, 'warning');
  assert.equal(s.boxtalState({ ...order.delivery, status: 'label_created', cancel_state: 'pending' }).tone, 'warning');
  assert.equal(s.canShipWithBoxtal(order), true);
  assert.equal(s.canShipWithBoxtal({ ...order, delivery: { ...order.delivery, status: 'label_created' } }), false);
  // Expédition annulée : nouvelle étiquette possible, ancienne étiquette et suivi masqués.
  assert.equal(s.canShipWithBoxtal({ ...order, delivery: { ...order.delivery, status: 'cancelled' } }), true);
  assert.equal(s.canShipWithBoxtal({ ...order, status: 'delivered' }), false);
  assert.equal(s.canCancelBoxtal({ ...order, delivery: { ...order.delivery, status: 'label_created' } }), true);
  assert.equal(s.canCancelBoxtal({ ...order, delivery: { ...order.delivery, status: 'in_transit' } }), false);
  assert.equal(s.canCreateBoxtalReturn({ ...order, delivery: { ...order.delivery, status: 'delivered' } }), true);
  assert.equal(s.canCreateBoxtalReturn({ ...order, delivery: { ...order.delivery, status: 'delivered', return: { label_url: 'https://example.invalid/retour.pdf' } } }), false);
  assert.equal(s.boxtalState({ ...order.delivery, status: 'label_uncertain' }).tone, 'warning');
  assert.match(s.boxtalState({ ...order.delivery, status: 'label_uncertain' }).label, /ne recréez pas/);
  assert.equal(s.canShipWithBoxtal({ ...order, delivery: { ...order.delivery, status: 'label_uncertain' } }), false);
  assert.equal(s.canShipWithBoxtal({ ...order, delivery: { ...order.delivery, status: 'creating_label' } }), false);
  assert.equal(s.canShipWithBoxtal({ ...order, delivery: { ...order.delivery, error: "Boxtal n'a pas renvoyé le numéro d'expédition." } }), false);
  assert.equal(s.canCreateBoxtalReturn({ ...order, delivery: { ...order.delivery, status: 'delivered', return: { status: 'label_uncertain' } } }), false);
  assert.equal(s.canCreateBoxtalReturn({ ...order, delivery: { ...order.delivery, status: 'delivered', return: { status: 'creating_label' } } }), false);
  assert.equal(s.boxtalAmountDue(order), 54.9);
  assert.equal(s.boxtalAmountDue({ total_amount: 50, delivery: { provider: 'boxtal', fee: 4.9 } }), 54.9);
});

test('The API calls the Boxtal routes, outside the cache and the offline queue', () => {
  for (const file of ['frontend/services/api.ts', 'web-app/src/services/api.ts']) {
    const source = read(file);
    for (const route of [
      "'/ecommerce/boxtal/status'",
      "'/ecommerce/boxtal/connect'",
      "'/ecommerce/boxtal/settings'",
      "'/ecommerce/boxtal/content-categories'",
      '/boxtal/ship`',
      '/boxtal/label`',
      '/boxtal/refresh`',
      '/boxtal/cancel`',
      '/boxtal/return`',
    ]) assert.ok(source.includes(route), `${file} ${route}`);
    assert.match(source, /endpoint\.startsWith\('\/ecommerce\/boxtal'\) \|\| endpoint\.includes\('\/boxtal\/'\)/);
    assert.match(source, /boxtal_delivery\?: boolean/);
  }
  assert.match(read('web-app/src/services/api.ts'), /NON_CACHEABLE_GET_PREFIXES = \[[\s\S]*?'\/ecommerce\/boxtal'/);
  assert.match(read('web-app/src/services/api.ts'), /ONLINE_ONLY_MUTATION_PREFIXES = \[[\s\S]*?'\/ecommerce\/boxtal'/);
});

test('Guided connection and settings live in the delivery step, after Denkma, on mobile and web', () => {
  const card = read('frontend/components/BoxtalSettingsCard.tsx');
  const panel = read('web-app/src/components/BoxtalSettingsPanel.tsx');
  for (const source of [card, panel]) {
    for (const key of ['step1_title', 'step2_title', 'step2_desc', 'step3_title', 'step3_secret_warning', 'step4_title', 'sender_title', 'parcel_title', 'offers_title', 'grids_title', 'free_shipping_threshold', 'label_type', 'enabled_title', 'disconnect_desc']) {
      assert.ok(source.includes(`boxtal_settings.${key}`), key);
    }
    assert.match(source, /if \(status && !view\.visible\) return null;/);
    assert.match(source, /signup_url/);
    assert.match(source, /developer_url/);
    assert.match(source, /getBoxtalContentCategories/);
    assert.match(source, /validateBoxtalSettings\(draft, catalog\)/);
  }
  assert.match(frText('boxtal_settings.step2_desc'), /paiement différé par prélèvement bancaire : il est obligatoire pour utiliser l’API Boxtal/);
  assert.match(frText('boxtal_settings.step3_secret_warning'), /ne s’affiche qu’une seule fois/);
  assert.match(frText('boxtal_settings.disconnect_desc'), /Votre compte Boxtal, lui, reste ouvert chez Boxtal/);
  assert.match(frText('boxtal_settings.intro'), /Stockman ne supporte aucun coût de livraison/);

  const settings = read('frontend/app/(tabs)/settings.tsx');
  assert.ok(settings.indexOf('<DenkmaSettingsCard') < settings.indexOf('<BoxtalSettingsCard'));
  assert.match(settings, /incomplete=\{!boxtalReady && !ecommerceSite\?\.boxtal_delivery && !\(ecommerceDraft\.delivery_info \|\| ''\)\.trim\(\)\}/);
  const workspace = read('web-app/src/components/SettingsWorkspace.tsx');
  assert.ok(workspace.indexOf('<DenkmaSettingsPanel') < workspace.indexOf('<BoxtalSettingsPanel'));
  assert.match(workspace, /canEdit=\{canManageOrgSettings && !webConsultationOnly\}[\s\S]*?<BoxtalSettingsPanel|BoxtalSettingsPanel[\s\S]*?canEdit=\{canManageOrgSettings && !webConsultationOnly\}/);
  assert.match(workspace, /incomplete=\{!boxtalReady && !ecommerceSite\?\.boxtal_delivery/);
});

test('Both storefronts offer Boxtal, coexist with Denkma and drop payment on delivery at relay points', () => {
  const picker = read('web-app/src/storefront/BoxtalDelivery.tsx');
  assert.match(picker, /\/boxtal\/options`/);
  assert.match(picker, /\/boxtal\/parcel-points`/);
  assert.match(picker, /country: 'FR'/);
  assert.match(picker, /Livraison offerte dès/);
  assert.match(picker, /Rechercher les points relais/);
  for (const file of ['web-app/src/app/shop/[slug]/StorefrontClient.tsx', 'web-app/src/storefront/commerce-ui.tsx']) {
    const source = read(file);
    assert.match(source, /useBoxtalDelivery\(/);
    assert.match(source, /bothProviders/);
    assert.match(source, /Livraison Boxtal/);
    // Le paiement à la livraison est retiré pour Denkma et en point relais Boxtal.
    assert.match(source, /paymentOptionsFor\([^,]+, provider === 'denkma' \|\| \(provider === 'boxtal' && boxtal\.selected\?\.mode === 'relay'\)\)/);
    assert.match(source, /boxtal\.reset\(\)/);
  }
  assert.match(read('web-app/src/storefront/useStorefrontCommerce.ts'), /'boxtal' in delivery \? delivery\.boxtal/);
  assert.match(read('web-app/src/storefront/types.ts'), /boxtal_delivery\?: boolean/);
});

test('Both storefront layouts render the Boxtal picker with offers, address and relay search', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const shipping = loadShipping();
  const exports = {};
  const compiled = ts.transpileModule(read('web-app/src/storefront/BoxtalDelivery.tsx'), {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  assert.deepEqual(compiled.diagnostics.filter((item) => item.category === ts.DiagnosticCategory.Error), []);
  const fakeRequire = (request) => {
    if (request === 'react') return React;
    if (request === 'react/jsx-runtime') return require('react/jsx-runtime');
    if (request === '../lib/boxtalShipping') return shipping;
    throw new Error(request);
  };
  vm.runInNewContext(compiled.outputText, { exports, require: fakeRequire });
  const address = { first_name: '', last_name: '', street: '', number: '', postal_code: '', city: '', country: 'FR', phone: '', email: '' };
  for (const variant of ['theme', 'basic']) {
    const markup = renderToStaticMarkup(React.createElement(exports.default, {
      variant,
      format: (amount) => `${amount} €`,
      itemsTotal: 50,
      contact: { name: 'Prénom Nom', phone: '0600000000', email: 'client@example.invalid' },
      delivery: {
        loading: false,
        options: [
          { offer_code: 'relay-a', label: 'Relais A', mode: 'relay', fee: 4.9 },
          { offer_code: 'home-a', label: 'Domicile A', mode: 'home', fee: 6.9 },
        ],
        freeShippingThreshold: 80,
        selected: { offer_code: 'relay-a', label: 'Relais A', mode: 'relay', fee: 4.9 },
        selectOffer() {},
        address,
        setAddressField() {},
        parcelPoint: null,
        setParcelPoint() {},
        points: [{ code: 'point-a', name: 'Point A', street: 'rue du Point', postal_code: '69001', city: 'Lyon' }],
        searching: false,
        searchPoints() {},
        error: null,
      },
    }));
    assert.match(markup, /Livraison Boxtal/);
    assert.match(markup, /Relais A · 4\.9 €/);
    assert.match(markup, /Livraison offerte dès 80 €/);
    assert.match(markup, /Rechercher les points relais/);
    assert.match(markup, /Point A/);
    assert.match(markup, /Code postal/);
    // Coordonnées demandées une seule fois, dans le panier : le bloc Boxtal
    // ne garde que l'adresse structurée, sans prénom, nom, téléphone ni e-mail.
    assert.match(markup, /Adresse de livraison/);
    assert.match(markup, /Numéro/);
    assert.match(markup, /Rue/);
    assert.match(markup, /Ville/);
    assert.match(markup, /Pays/);
    assert.doesNotMatch(markup, /Prénom|Téléphone|E-mail/);
    assert.doesNotMatch(markup, />Nom </);
  }
  // Les deux vitrines passent leurs coordonnées uniques au bloc Boxtal.
  const pickerSource = read('web-app/src/storefront/BoxtalDelivery.tsx');
  assert.match(pickerSource, /contact: \{ name: string; phone: string; email: string \}/);
  assert.doesNotMatch(pickerSource, /onContactChange/);
  assert.match(pickerSource, /setAddressField\('first_name', parts\[0\]/);
  assert.match(pickerSource, /setAddressField\('last_name', parts\.slice\(1\)/);
  for (const file of ['web-app/src/app/shop/[slug]/StorefrontClient.tsx', 'web-app/src/storefront/commerce-ui.tsx']) {
    const source = read(file);
    assert.match(source, /Prénom et nom/, file);
    assert.doesNotMatch(source, /onContactChange/, file);
  }
});

test('Order cards create and open labels, refresh, cancel and create returns on mobile and web', () => {
  for (const file of ['frontend/components/BoxtalOrderCard.tsx', 'web-app/src/components/BoxtalOrderCard.tsx']) {
    const source = read(file);
    for (const call of ['shipWithBoxtal', 'getBoxtalLabel', 'refreshBoxtal', 'cancelBoxtal', 'returnWithBoxtal']) {
      assert.ok(source.includes(call), `${file} ${call}`);
    }
    assert.match(source, /boxtalDestination\(delivery\)/);
    assert.match(source, /boxtalState\(delivery\)/);
    assert.match(source, /canShipWithBoxtal\(order\)/);
    assert.match(source, /canCancelBoxtal\(order\)/);
    assert.match(source, /canCreateBoxtalReturn\(order\)/);
  }
  assert.match(read('frontend/app/(tabs)/orders.tsx'), /<BoxtalOrderCard/);
  assert.match(read('web-app/src/components/Orders.tsx'), /<BoxtalOrderCard/);
});

test('Boxtal texts exist in French and English with the same keys, and the guide is conditional', () => {
  const sections = ['boxtal_settings', 'boxtal_ship', 'boxtal_shipping'];
  for (const folder of ['frontend/locales', 'web-app/src/locales', 'web-app/public/locales']) {
    const fr = readJson(`${folder}/fr.json`);
    const en = readJson(`${folder}/en.json`);
    for (const section of sections) {
      assert.deepEqual(Object.keys(en[section]).sort(), Object.keys(fr[section]).sort(), `${folder} ${section}`);
      for (const value of Object.values(fr[section])) assert.ok(String(value).trim(), `${folder} ${section}`);
    }
  }
  for (const file of ['frontend/constants/guides.ts', 'frontend/constants/helpContent.ts']) {
    assert.match(read(file), /boxtal_title[\s\S]*?requires: ["']ecommerce_boxtal_available["']/);
  }
  assert.match(read('frontend/utils/ecommerceGuideFeatures.ts'), /ecommerce_boxtal_available/);
  assert.ok(frText('screen_guide.ecommerce.boxtal_description').includes('paiement différé par prélèvement'));
});

test('Reference rates warn, without blocking, when customer fees are below the estimated Boxtal cost', () => {
  const s = loadShipping();
  const pricedCatalog = [
    { code: 'relay-cheap', label: 'Relais éco', mode: 'relay', platform_enabled: true, reference_rates: [{ max_weight_kg: 0.5, price_ht: 3.14 }, { max_weight_kg: 1, price_ht: 3.51 }, { max_weight_kg: 2, price_ht: 4.9 }] },
    { code: 'relay-dear', label: 'Relais cher', mode: 'relay', platform_enabled: true, reference_rates: [{ max_weight_kg: 1, price_ht: 5.11 }, { max_weight_kg: 2, price_ht: 6.16 }] },
    { code: 'relay-locked', label: 'Relais verrouillé', mode: 'relay', platform_enabled: false, reference_rates: [{ max_weight_kg: 1, price_ht: 9.99 }] },
    { code: 'relay-unknown', label: 'Relais sans tarif public', mode: 'relay', platform_enabled: true, reference_rates: null },
    { code: 'home-partial', label: 'Domicile partiel', mode: 'home', platform_enabled: true, reference_rates_partial: true, reference_rates: [{ max_weight_kg: 0.25, price_ht: 3.7 }, { max_weight_kg: 1, price_ht: 4.26 }] },
  ];
  const draft = s.boxtalDraftFromStatus(status);
  const withGrids = (offers, relay, home) => ({ ...draft, offers, grids: { relay, home } });

  // Écart : l'offre sélectionnée la plus chère du mode est signalée, avec les montants.
  const gap = s.boxtalGridWarnings(
    withGrids(['relay-cheap', 'relay-dear'], [{ max_weight_kg: '1', price: '4,90' }], []),
    pricedCatalog,
  );
  assert.equal(gap.length, 1);
  assert.equal(gap[0].offer_code, 'relay-dear');
  assert.equal(gap[0].customer_price, 4.9);
  assert.equal(gap[0].reference_price_ht, 5.11);
  assert.equal(gap[0].difference, 0.21);
  assert.equal(gap[0].partial, false);

  // Égalité ou frais supérieurs : aucun avertissement.
  assert.deepEqual([...s.boxtalGridWarnings(
    withGrids(['relay-cheap'], [{ max_weight_kg: '1', price: '3,51' }, { max_weight_kg: '2', price: '5,90' }], []),
    pricedCatalog,
  )], []);

  // Offre verrouillée par Stockman, non sélectionnée ou sans tarif public : ignorée.
  assert.deepEqual([...s.boxtalGridWarnings(
    withGrids(['relay-locked', 'relay-unknown'], [{ max_weight_kg: '1', price: '1,00' }], []),
    pricedCatalog,
  )], []);
  assert.deepEqual([...s.boxtalGridWarnings(
    withGrids([], [{ max_weight_kg: '1', price: '1,00' }], []),
    pricedCatalog,
  )], []);

  // Au-delà de la dernière tranche publique : pas d'écart chiffré, mention dédiée.
  const beyondDraft = withGrids(['relay-cheap'], [{ max_weight_kg: '5', price: '4,90' }], []);
  assert.deepEqual([...s.boxtalGridWarnings(beyondDraft, pricedCatalog)], []);
  const notes = s.boxtalGridBeyondNotes(beyondDraft, pricedCatalog);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].offer_code, 'relay-cheap');
  assert.equal(notes[0].last_public_kg, 2);
  assert.equal(notes[0].max_weight_kg, 5);

  // Tarif partiel : la borne couvrante sert à l'estimation, signalée partielle.
  const partial = s.boxtalGridWarnings(
    withGrids(['home-partial'], [], [{ max_weight_kg: '0,5', price: '4,00' }]),
    pricedCatalog,
  );
  assert.equal(partial.length, 1);
  assert.equal(partial[0].reference_price_ht, 4.26);
  assert.equal(partial[0].partial, true);

  // Ligne incomplète en cours de saisie : ignorée, sans erreur.
  assert.deepEqual([...s.boxtalGridWarnings(
    withGrids(['relay-dear'], [{ max_weight_kg: '', price: '' }], []),
    pricedCatalog,
  )], []);

  // L'avertissement ne bloque jamais la validation des réglages.
  const valid = {
    ...draft,
    offers: ['relay-dear'],
    grids: { relay: [{ max_weight_kg: '1', price: '1,00' }], home: [] },
  };
  assert.deepEqual([...s.validateBoxtalSettings(valid, pricedCatalog)], []);
  assert.equal(s.boxtalGridWarnings(valid, pricedCatalog).length, 1);

  // Formatage des montants et poids affichés.
  assert.equal(s.boxtalFormatEuro(3.51, 'fr'), '3,51 €');
  assert.equal(s.boxtalFormatEuro(3.51, 'en'), '3.51 €');
  assert.equal(s.boxtalFormatKg(0.25, 'fr'), '0,25');
  assert.equal(s.boxtalReferenceRateAt(pricedCatalog[0], 0.75).price_ht, 3.51);
  assert.equal(s.boxtalReferenceRateAt(pricedCatalog[0], 3), null);
  assert.equal(s.boxtalReferenceRateAt(pricedCatalog[3], 1), null);

  // Les deux écrans affichent avertissement et note HT/datée ; les coûts vivent
  // dans la grille séparée, plus sous chaque offre (écran court).
  for (const file of ['frontend/components/BoxtalSettingsCard.tsx', 'web-app/src/components/BoxtalSettingsPanel.tsx']) {
    const source = read(file);
    assert.match(source, /boxtalGridWarnings\(draft, catalog\)/, file);
    assert.match(source, /boxtalGridBeyondNotes\(draft, catalog\)/, file);
    assert.doesNotMatch(source, /referenceCostText/, file);
    for (const key of ['reference_note', 'grid_warning', 'grid_warning_partial', 'grid_beyond_note']) {
      assert.ok(source.includes(`boxtal_settings.${key}`), `${file} ${key}`);
    }
  }
  assert.match(frText('boxtal_settings.reference_not_public'), /Tarif Boxtal non public/);
  assert.match(frText('boxtal_settings.reference_note'), /HT indicatifs France → France, grille publique de novembre 2026/);
  assert.match(frText('boxtal_settings.reference_note'), /à réviser début janvier 2027/);
  assert.match(frText('boxtal_settings.grid_warning'), /avertissement seulement/);
});

test('Rate grid table: modes in rows, weight bands in columns, dash when not public', () => {
  const s = loadShipping();
  assert.deepEqual([...s.BOXTAL_RATE_GRID_COLUMNS_KG], [0.25, 0.5, 1, 2, 5, 10, 20]);
  const priced = { code: 'x', label: 'X', mode: 'relay', platform_enabled: true, reference_rates: [{ max_weight_kg: 0.5, price_ht: 3.14 }, { max_weight_kg: 1, price_ht: 3.51 }, { max_weight_kg: 2, price_ht: 4.9 }] };
  assert.equal(s.boxtalRateGridCell(priced, 0.25), 3.14);
  assert.equal(s.boxtalRateGridCell(priced, 1), 3.51);
  assert.equal(s.boxtalRateGridCell(priced, 5), null);
  const partial = { ...priced, reference_rates_partial: true, reference_rates: [{ max_weight_kg: 0.25, price_ht: 3.7 }, { max_weight_kg: 1, price_ht: 4.26 }] };
  assert.equal(s.boxtalRateGridCell(partial, 0.25), 3.7);
  assert.equal(s.boxtalRateGridCell(partial, 0.5), null);
  assert.equal(s.boxtalRateGridCell(partial, 1), 4.26);
  assert.equal(s.boxtalRateGridCell({ ...priced, reference_rates: null }, 1), null);
  for (const file of ['frontend/components/BoxtalSettingsCard.tsx', 'web-app/src/components/BoxtalSettingsPanel.tsx']) {
    const source = read(file);
    assert.match(source, /BOXTAL_RATE_GRID_COLUMNS_KG\.map/, file);
    assert.match(source, /boxtalRateGridCell\(offer, weight\)/, file);
    assert.match(source, /platform_enabled !== false/, file);
    for (const key of ['rate_grid_title', 'rate_grid_desc', 'rate_grid_official', 'rate_grid_table_note', 'rate_grid_weight_col']) {
      assert.ok(source.includes(`boxtal_settings.${key}`), `${file} ${key}`);
    }
  }
  assert.match(frText('boxtal_settings.rate_grid_title'), /Grille tarifaire Boxtal consultable/);
  assert.match(frText('boxtal_settings.rate_grid_table_note'), /tarif Boxtal non public/);
});

test('Storefront groups many carriers by mode, best price and speed first, rest expandable', () => {
  const s = loadShipping();
  const options = [
    { offer_code: 'home-std', label: 'Domicile standard', mode: 'home', speed: 'standard', fee: 6.9 },
    { offer_code: 'relay-eco', label: 'Relais éco', mode: 'relay', speed: 'economy', fee: 4.9 },
    { offer_code: 'relay-express', label: 'Relais express', mode: 'relay', speed: 'express', fee: 4.9 },
    { offer_code: 'relay-std', label: 'Relais standard', mode: 'relay', speed: 'standard', fee: 4.9 },
    { offer_code: 'relay-std-2', label: 'Relais standard bis', mode: 'relay', speed: 'standard', fee: 4.9 },
    { offer_code: 'home-express', label: 'Domicile express', mode: 'home', speed: 'express', fee: 6.9 },
  ];
  const groups = s.groupBoxtalPublicOptions(options, 20, 60);
  // Mode le moins cher d'abord, express avant standard avant économique à prix égal.
  assert.equal(groups.map((g) => g.mode).join(','), 'relay,home');
  assert.equal(groups[0].options.map((o) => o.offer_code).join(','), 'relay-express,relay-std,relay-std-2,relay-eco');
  assert.equal(groups[0].bestFee, 4.9);
  assert.equal(groups[1].bestFee, 6.9);
  // Franco atteint : tous les frais tombent à zéro, la rapidité départage.
  const free = s.groupBoxtalPublicOptions(options, 60, 60);
  assert.equal(free[0].bestFee, 0);
  assert.equal(s.sortBoxtalPublicOptions(options, 20, 60)[0].offer_code, 'relay-express');
  assert.equal(s.BOXTAL_STOREFRONT_VISIBLE_PER_MODE, 3);
  assert.equal(s.boxtalSpeedLabel('express'), 'Express');
  assert.equal(s.boxtalSpeedLabel('economy'), 'Économique');
  assert.equal(s.boxtalSpeedLabel(null), null);
  // L'écran vitrine regroupe, replie le surplus et garde le choix visible.
  const picker = read('web-app/src/storefront/BoxtalDelivery.tsx');
  assert.match(picker, /groupBoxtalPublicOptions\(delivery\.options, itemsTotal, threshold\)/);
  assert.match(picker, /BOXTAL_STOREFRONT_VISIBLE_PER_MODE/);
  assert.match(picker, /aria-expanded=\{expanded\}/);
  assert.match(picker, /autres transporteurs/);
  assert.match(picker, /à partir de/);
});

test('Boxtal order confirmation names the remaining payment, never a callback to confirm', () => {
  const s = loadShipping();
  const onDelivery = s.boxtalOrderSuccessMessage('WEB-1', 'on_delivery', '24,90 €');
  assert.match(onDelivery, /Commande envoyée : WEB-1\. Paiement à la livraison : 24,90 €\./);
  assert.match(onDelivery, /suivi Boxtal dès l'expédition/);
  assert.doesNotMatch(onDelivery, /recontactera pour confirmer/);
  assert.match(s.boxtalOrderSuccessMessage('WEB-2', 'stripe', '24,90 €'), /Paiement en ligne : 24,90 €/);
  assert.match(s.boxtalOrderSuccessMessage('WEB-3', null, '24,90 €'), /Montant à régler, livraison comprise : 24,90 €/);
  // Les deux vitrines valident avant envoi et effacent l'erreur d'un essai précédent.
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  assert.match(basic, /setError\(null\);\s+setOrderSuccess\(null\);/);
  assert.match(basic, /boxtalOrderSuccessMessage\(data\.order_number, paymentMethod/);
  assert.match(basic, /cartLines\.length === 0 \? 0 : provider === 'denkma'/);
  const theme = read('web-app/src/storefront/useStorefrontCommerce.ts');
  assert.match(theme, /validateBoxtalAddress\(delivery\.boxtal\.address\)/);
  assert.match(theme, /boxtalOrderSuccessMessage\(data\.order_number, paymentMethod/);
});

test('No delivery price in an empty cart, on either storefront', () => {
  const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
  // Frais à zéro panier vide ou mode non choisi, sélecteur et total masqués panier vide.
  assert.match(basic, /const deliveryFee = cartLines\.length === 0 \? 0 : provider === 'denkma' \? \(denkma\.choice \? denkma\.fee : 0\) : provider === 'boxtal' \? \(boxtal\.selected \? boxtal\.fee : 0\) : 0;/);
  assert.match(basic, /\{cartLines\.length > 0 && \(\s*<div className="my-5 flex items-center justify-between border-t/);
  assert.match(basic, /\{cartLines\.length > 0 && \(denkma\.available \|\| denkma\.loading \|\| boxtal\.available \|\| boxtal\.loading \? \(/);
  const theme = read('web-app/src/storefront/commerce-ui.tsx');
  assert.match(theme, /const deliveryFee = commerce\.lines\.length === 0 \? 0 : provider === 'denkma' \? \(denkma\.choice \? denkma\.fee : 0\) : provider === 'boxtal' \? \(boxtal\.selected \? boxtal\.fee : 0\) : 0;/);
  // Le formulaire thème, total compris, ne s'affiche qu'avec au moins un produit.
  assert.match(theme, /\{commerce\.lines\.length > 0 && \(\s*<form/);
});

test('Boxtal settings stay short: searchable categories, grouped offers, folded sections', () => {
  const s = loadShipping();
  const categories = [
    { code: 'vetements', label: 'Vêtements et accessoires' },
    { code: 'livres', label: 'Livres' },
    { code: 'jouets', label: 'Jouets' },
  ];
  // Recherche insensible aux accents, choix en tête, liste bornée.
  assert.equal(s.filterBoxtalCategories(categories, 'vetement', '').visible.map((c) => c.code).join(','), 'vetements');
  assert.equal(s.filterBoxtalCategories(categories, '', 'jouets', 2).visible[0].code, 'jouets');
  assert.equal(s.filterBoxtalCategories(categories, '', '', 2).hiddenCount, 1);
  const groups = s.groupBoxtalOffersForSettings([
    { code: 'r2', label: 'Relais B', mode: 'relay' },
    { code: 'r1', label: 'Relais A', mode: 'relay', platform_enabled: false },
    { code: 'h1', label: 'Domicile A', mode: 'home' },
  ], ['r2']);
  assert.equal(groups.map((g) => [g.mode, g.available.map((o) => o.code).join('+'), g.locked.map((o) => o.code).join('+'), g.selectedCount].join(':')).join('|'),
    'relay:r2:r1:1|home:h1::0');
  // Mobile et web : résumé, sections repliées, recherche, verrouillées repliées,
  // coûts seulement dans la grille séparée (plus sous chaque offre).
  for (const file of ['frontend/components/BoxtalSettingsCard.tsx', 'web-app/src/components/BoxtalSettingsPanel.tsx']) {
    const src = read(file);
    assert.match(src, /summary_title/);
    assert.match(src, /filterBoxtalCategories\(categories/);
    assert.match(src, /groupBoxtalOffersForSettings\(catalog, draft\.offers\)/);
    assert.match(src, /offers_locked_show/);
    assert.match(src, /costs_show_all/);
    assert.doesNotMatch(src, /referenceCostText/);
  }
});
