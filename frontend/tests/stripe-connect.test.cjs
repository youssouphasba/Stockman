const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const locale = (language) => JSON.parse(read(`frontend/locales/${language}.json`));

function loadView() {
  const exports = {};
  const compiled = ts.transpileModule(read('frontend/utils/stripeConnect.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, { exports });
  return exports.stripeConnectView;
}

// États techniques de test, tels que le serveur les renvoie.
const status = (overrides = {}) => ({
  eligible: true,
  reason_code: 'not_connected',
  platform_enabled: true,
  platform_configured: true,
  livemode: true,
  country_code: 'FR',
  currency: 'EUR',
  commission_percent: 0,
  connected: false,
  enabled: false,
  charges_enabled: false,
  payouts_enabled: false,
  card_payments_status: 'not_connected',
  onboarding_status: 'not_connected',
  dashboard_available: false,
  onboarding_available: true,
  card_available: false,
  stripe_available: false,
  payment_methods_available: false,
  ...overrides,
});

test('Each Stripe state shows only the gestures that make sense in it', () => {
  const view = loadView();
  assert.equal(view(null).canConnect, false);

  const notEligible = view(status({ eligible: false, reason_code: 'country_currency_not_eligible', onboarding_available: false }));
  assert.equal(notEligible.stateKey, 'not_eligible');
  assert.equal(notEligible.canConnect, false);

  for (const reason of ['platform_disabled', 'not_configured']) {
    assert.equal(view(status({ reason_code: reason, onboarding_available: false })).canConnect, false, reason);
  }

  const notConnected = view(status());
  assert.equal(notConnected.stateKey, 'not_connected');
  assert.equal(notConnected.canConnect, true);
  assert.equal(notConnected.canOpenDashboard, false);
  assert.equal(notConnected.canToggle, false);

  const incomplete = view(status({ reason_code: 'onboarding_incomplete', connected: true, dashboard_available: true }));
  assert.equal(incomplete.canConnect, false);
  assert.equal(incomplete.canContinueOnboarding, true);
  assert.equal(incomplete.canOpenDashboard, true);
  assert.equal(incomplete.canDisconnect, true);

  for (const reason of ['action_required', 'restricted', 'verification_pending']) {
    const current = view(status({ reason_code: reason, connected: true, dashboard_available: true }));
    assert.equal(current.stateKey, reason);
    assert.equal(current.canContinueOnboarding, true, reason);
    assert.equal(current.canToggle, false, reason);
  }

  const active = view(status({
    reason_code: 'active', connected: true, enabled: true, charges_enabled: true,
    payouts_enabled: true, card_available: true, dashboard_available: true,
  }));
  assert.equal(active.stateKey, 'active');
  assert.equal(active.tone, 'success');
  assert.equal(active.canToggle, true);
  assert.equal(active.canManagePaymentMethods, false);
  const activeWithMethods = view(status({
    reason_code: 'active', connected: true, enabled: true, charges_enabled: true,
    payouts_enabled: true, card_available: true, stripe_available: true,
    payment_methods_available: true, dashboard_available: true,
  }));
  assert.equal(activeWithMethods.canManagePaymentMethods, true);
  assert.equal(view(status({ reason_code: 'active', connected: true, payment_methods_available: true })).canManagePaymentMethods, false);
  assert.equal(active.canContinueOnboarding, false);
  assert.equal(active.canDisconnect, true);

  const disabled = view(status({ reason_code: 'disabled_by_merchant', connected: true, charges_enabled: true, dashboard_available: true }));
  assert.equal(disabled.canToggle, true);

  const disconnected = view(status({ reason_code: 'disconnected', connected: true, dashboard_available: true }));
  assert.equal(disconnected.canConnect, true);
  assert.equal(disconnected.canToggle, false);
  assert.equal(disconnected.canDisconnect, false);

  for (const reason of ['closed', 'rejected', 'unsupported']) {
    const current = view(status({ reason_code: reason, connected: true, dashboard_available: reason !== 'closed' }));
    assert.equal(current.stateKey, reason);
    assert.equal(current.tone, 'danger');
    assert.equal(current.canToggle, false, reason);
  }
  assert.equal(view(status({ reason_code: 'closed', connected: true })).canDisconnect, false);
});

test('The API calls the Stripe Connect routes, with the refund idempotency key', () => {
  const api = read('frontend/services/api.ts');
  assert.match(api, /\/ecommerce\/stripe-connect\/status\?refresh=/);
  assert.match(api, /'\/ecommerce\/stripe-connect\/account', \{ method: 'POST' \}/);
  // Origine mobile transmise au serveur : le retour Stripe ramène dans
  // l'application, pas sur le web (404 constaté le 19 déc. 2026).
  assert.match(api, /'\/ecommerce\/stripe-connect\/onboarding-link', \{ method: 'POST', body: \{ origin: 'mobile' \} \}/);
  assert.match(api, /'\/ecommerce\/stripe-connect\/dashboard-link', \{ method: 'POST', body: \{ origin: 'mobile' \} \}/);
  assert.match(api, /'\/ecommerce\/stripe-connect\/enabled', \{ method: 'PUT', body: \{ enabled \} \}/);
  assert.match(api, /'\/ecommerce\/stripe-connect', \{ method: 'DELETE' \}/);
  assert.match(api, /'\/ecommerce\/stripe-connect\/payment-methods'/);
  assert.match(api, /\/ecommerce\/stripe-connect\/payment-methods\/\$\{encodeURIComponent\(method\)\}/);
  assert.match(api, /method: 'PUT',\s+body: \{ enabled \}/);
  assert.match(api, /\/stripe-refund`/);
  assert.match(api, /headers: \{ 'Idempotency-Key': idempotencyKey \}/);
  // Argent Stripe : jamais de cache ni de file hors ligne.
  assert.match(api, /endpoint\.startsWith\('\/ecommerce\/stripe-connect'\) \|\| endpoint\.includes\('\/stripe-refund'\)\) return rawRequest/);
  // Aucun SDK Stripe de paiement en ligne dans l'application mobile : seul Stripe Terminal
  // (Tap to Pay à la caisse physique) est embarqué, jamais dans Boutique en ligne.
  assert.doesNotMatch(read('frontend/package.json'), /@stripe\/stripe-react-native/);
  assert.match(read('frontend/package.json'), /@stripe\/stripe-terminal-react-native/);
});

test('The settings card opens Stripe by link, refreshes on return and respects canEdit', () => {
  const card = read('frontend/components/StripeConnectCard.tsx');
  // Navigateur intégré : l'application Stripe du téléphone ne doit pas
  // intercepter le lien et afficher un autre compte déjà connecté.
  assert.match(card, /WebBrowser\.openBrowserAsync\(link\.url\)/);
  assert.doesNotMatch(card, /Linking\.openURL\(link\.url\)/);
  assert.match(card, /stripeHost !== 'stripe\.com' && !stripeHost\.endsWith\('\.stripe\.com'\)/);
  assert.match(card, /open_dashboard_shop', \{ shop: status\.shop_name \}/);
  assert.match(card, /dashboard_choose_hint/);
  assert.match(card, /AppState\.addEventListener\('change'/);
  assert.match(card, /load\(true\)/);
  assert.match(card, /createStripeConnectAccount\(\)/);
  assert.match(card, /createStripeOnboardingLink\(\)/);
  assert.match(card, /createStripeDashboardLink\(\)/);
  assert.match(card, /setStripeConnectEnabled\(enabled\)/);
  assert.match(card, /disconnectStripeConnect\(\)/);
  assert.match(card, /canEdit && view\.canConnect/);
  assert.match(card, /canEdit && view\.canToggle/);
  assert.match(card, /canEdit && view\.canDisconnect/);
  assert.match(card, /canManagePaymentMethods/);
  assert.match(card, /getStripePaymentMethods\(\)/);
  assert.match(card, /setStripePaymentMethod\(method\.id, enabled\)/);
  assert.match(card, /method_warning_\$\{method\.warning_code \|\| method\.id\}/);
  assert.doesNotMatch(card, /@stripe/);

  // Dans les réglages : toujours dans la rubrique Paiement, sans condition mobile money ni formule.
  const settings = read('frontend/app/(tabs)/settings.tsx');
  // Retour Stripe par lien profond : l'étape Paiement se rouvre et la carte
  // resynchronise tout de suite, même à froid.
  assert.match(settings, /stripe_connect\?: string/);
  assert.match(settings, /if \(params\.stripe_connect\) setEcommerceStep\('payment'\)/);
  assert.match(card, /useLocalSearchParams<\{ stripe_connect\?: string \}>/);
  assert.match(card, /void load\(Boolean\(params\.stripe_connect\)\)/);
  const line = settings.split('\n').find((entry) => entry.includes('<StripeConnectCard'));
  assert.ok(line, 'StripeConnectCard is rendered in settings');
  assert.doesNotMatch(line, /mobileMoney|mobile_money|plan|premium|enterprise/i);

  // Départ web : origine web transmise, retour racine qui rouvre Réglages
  // sans perdre le paramètre stripe_connect avant le panneau Paiement.
  const webApi = read('web-app/src/services/api.ts');
  assert.match(webApi, /stripe-connect\/onboarding-link', \{ method: 'POST', body: \{ origin: 'web' \} \}/);
  assert.match(webApi, /stripe-connect\/dashboard-link', \{ method: 'POST', body: \{ origin: 'web' \} \}/);
  const home = read('web-app/src/app/HomeClient.tsx');
  assert.match(home, /has\('stripe_connect'\)\) \{\s+return 'settings';/);
  assert.match(home, /window\.location\.search\}#\$\{currentTab\}/);
  const workspace = read('web-app/src/components/SettingsWorkspace.tsx');
  assert.match(workspace, /has\('stripe_connect'\)/);
  assert.match(workspace, /setEcommerceStep\('payment'\)/);
  const panel = read('web-app/src/components/StripeConnectPanel.tsx');
  assert.match(panel, /open_dashboard_shop', \{ shop: status\.shop_name \}/);
  assert.match(panel, /dashboard_choose_hint/);
  assert.match(panel, /const returned = params\.has\('stripe_connect'\)/);
  assert.match(panel, /void load\(returned, true\)/);
});

test('Orders refund through Stripe with a capped amount and a reused attempt key', () => {
  const orders = read('frontend/app/(tabs)/orders.tsx');
  assert.match(orders, /canRefundStripe\(order\)/);
  assert.match(orders, /canRefundStripe\(selectedWebOrder\)/);
  assert.match(orders, /parseEuroToMinor\(refundAmountInput\)/);
  assert.match(orders, /amountMinor > remaining/);
  assert.match(orders, /shortcut_remaining/);
  assert.match(orders, /shortcut_total/);
  assert.match(orders, /confirm_desc/);
  // La clé de la tentative est conservée et réutilisée au réessai du même montant.
  assert.match(orders, /refundAttemptRef\.current = \{ orderId: refundOrder\.order_id, amountMinor, key \}/);
  assert.match(orders, /attempt\.orderId === refundOrder\.order_id && attempt\.amountMinor === amountMinor/);
  assert.match(orders, /refundOrderWithStripe\(refundOrder\.order_id, \{ amount_minor: amountMinor \}, key\)/);
  // Annulation gardée pour les commandes payées par carte, dans la liste et le détail.
  assert.match(orders, /stripeCancelBlocked\(order\)/);
  assert.equal((orders.match(/requestCancelWebOrder\(/g) || []).length, 2);
});

test('Stripe texts exist in French and English, with the same keys', () => {
  const fr = locale('fr');
  const en = locale('en');
  for (const namespace of ['stripe_connect', 'stripe_refund']) {
    assert.deepEqual(Object.keys(fr[namespace]).sort(), Object.keys(en[namespace]).sort(), namespace);
    for (const value of Object.values(fr[namespace])) assert.ok(String(value).trim(), namespace);
    for (const value of Object.values(en[namespace])) assert.ok(String(value).trim(), namespace);
  }
  const stripeOrderKeys = Object.keys(fr.order_payment).filter((key) => key.includes('stripe'));
  assert.ok(stripeOrderKeys.length >= 10);
  for (const key of stripeOrderKeys) assert.ok(en.order_payment[key]?.trim(), key);
  // Les explications qui comptent : argent direct, 0 %, frais Stripe, responsabilité, déconnexion.
  assert.match(fr.stripe_connect.subtitle, /directement sur votre compte Stripe/);
  assert.match(fr.stripe_connect.subtitle, /0 % de commission/);
  assert.match(fr.stripe_connect.subtitle, /Stripe prélève ses propres frais/);
  assert.match(fr.stripe_connect.responsibility, /remboursements et les litiges/);
  assert.match(fr.stripe_connect.disconnect_desc, /ne ferme pas votre compte Stripe/);
  for (const key of ['methods_title', 'methods_hint', 'method_locked', 'method_platform_disabled', 'method_pending', 'method_warning_sepa_debit', 'method_warning_klarna']) {
    assert.ok(fr.stripe_connect[key]?.trim(), key);
    assert.ok(en.stripe_connect[key]?.trim(), key);
  }
  assert.match(fr.stripe_connect.state_not_eligible_desc, /zone euro/);
  assert.match(fr.stripe_connect.method_warning_sepa_debit, /N’expédiez pas avant la confirmation/);
  assert.match(fr.screen_guide.ecommerce.stripe_description, /zone euro/);
  assert.match(fr.help.faq.q24.a, /choisissez ensuite vos moyens de paiement/);
  // Guide et aide.
  for (const dictionary of [fr, en]) {
    assert.ok(dictionary.screen_guide.ecommerce.stripe_title?.trim());
    assert.ok(dictionary.screen_guide.ecommerce.stripe_description?.trim());
    assert.ok(dictionary.help.faq.q24.q?.trim());
    assert.ok(dictionary.help.faq.q24.a?.trim());
  }
  assert.match(read('frontend/constants/guides.ts'), /stripe_title.*ecommerce_stripe_connect_eligible/);
  assert.match(read('frontend/constants/helpContent.ts'), /stripe_title.*ecommerce_stripe_connect_eligible/);
  assert.match(read('frontend/constants/helpContent.ts'), /help\.faq\.q24\.q/);
  assert.match(read('frontend/utils/ecommerceGuideFeatures.ts'), /ecommerce_stripe_connect_eligible/);
});

test('Payment methods are grouped with clear card and CB labels on mobile and web', () => {
  const card = read('frontend/components/StripeConnectCard.tsx');
  const panel = read('web-app/src/components/StripeConnectPanel.tsx');
  for (const source of [card, panel]) {
    assert.match(source, /methodGroups/);
    assert.match(source, /'essentials', 'deferred', 'bank', 'local', 'other'/);
    assert.match(source, /methods_summary/);
    assert.match(source, /method_label_\$\{method\.id\}/);
    assert.match(source, /method_help_\$\{method\.id\}/);
    assert.match(source, /method_country/);
    assert.doesNotMatch(source, /\(methods \|\| \[\]\)\.map\(\(method\)/);
  }
  assert.match(card, /openMethodGroups/);
  assert.match(panel, /<details key=\{group\}/);
  for (const directory of ['frontend/locales', 'web-app/src/locales', 'web-app/public/locales']) {
    const fr = JSON.parse(read(`${directory}/fr.json`));
    const en = JSON.parse(read(`${directory}/en.json`));
    assert.equal(fr.stripe_connect.method_label_card, 'Carte bancaire (Visa, Mastercard…)', directory);
    assert.equal(fr.stripe_connect.method_label_cartes_bancaires, 'Cartes Bancaires (réseau CB français)', directory);
    assert.match(fr.stripe_connect.method_help_cartes_bancaires, /client choisit le réseau/);
    assert.match(fr.stripe_connect.method_help_cartes_bancaires, /ne promet pas de frais réduits/);
    for (const key of ['methods_summary', 'group_essentials', 'group_deferred', 'group_bank', 'group_local', 'group_other', 'method_label_card', 'method_label_cartes_bancaires', 'method_help_card', 'method_help_cartes_bancaires', 'method_country']) {
      assert.ok(fr.stripe_connect[key]?.trim(), `${directory} fr ${key}`);
      assert.ok(en.stripe_connect[key]?.trim(), `${directory} en ${key}`);
    }
  }
});

test('A method cut by the Stockman platform switch is locked on mobile and web', () => {
  // Le serveur renvoie platform_enabled=false (avec enabled/available/overridable à false) :
  // les deux écrans commerçant affichent « Désactivé par Stockman », avant tout avertissement
  // SEPA/Klarna, avec un interrupteur éteint et désactivé.
  const surfaces = [
    {
      source: read('frontend/components/StripeConnectCard.tsx'),
      disabled: /disabled=\{Boolean\(busy\) \|\| !canEdit \|\| !method\.overridable \|\| platformDisabled\}/,
      off: /value=\{!platformDisabled && Boolean\(method\.enabled\)\}/,
    },
    {
      source: read('web-app/src/components/StripeConnectPanel.tsx'),
      disabled: /disabled=\{busy !== null \|\| !method\.overridable \|\| platformDisabled\}/,
      off: /const methodOn = !platformDisabled && method\.enabled;/,
    },
  ];
  for (const { source, disabled, off } of surfaces) {
    assert.match(source, /const platformDisabled = method\.platform_enabled === false;/);
    assert.match(source, disabled);
    assert.match(source, off);
    const labelAt = source.indexOf("stripe_connect.method_platform_disabled");
    const warningAt = source.indexOf('stripe_connect.method_warning_');
    assert.ok(labelAt !== -1 && warningAt !== -1 && labelAt < warningAt, 'platform label before SEPA/Klarna warning');
    // Le libellé plateforme est la première branche, l'avertissement ne vient qu'ensuite.
    assert.match(source, /\{platformDisabled \? \(/);
  }
  // Types mobile et web : champ optionnel, un ancien serveur sans le champ reste lisible.
  assert.match(read('frontend/services/api.ts'), /platform_enabled\?: boolean;/);
  assert.match(read('web-app/src/services/api.ts'), /platform_enabled\?: boolean;/);
  // Traductions fr/en des trois emplacements, mêmes clés stripe_connect des deux côtés.
  for (const directory of ['frontend/locales', 'web-app/src/locales', 'web-app/public/locales']) {
    const fr = JSON.parse(read(`${directory}/fr.json`));
    const en = JSON.parse(read(`${directory}/en.json`));
    assert.equal(fr.stripe_connect.method_platform_disabled, 'Désactivé par Stockman.', directory);
    assert.equal(en.stripe_connect.method_platform_disabled, 'Disabled by Stockman.', directory);
    assert.deepEqual(
      Object.keys(fr.stripe_connect).sort(),
      Object.keys(en.stripe_connect).sort(),
      directory,
    );
  }
});

test('Test pilot shop can connect in test mode while the platform stays closed', () => {
  const view = loadView();
  const pilot = view(status({
    platform_enabled: false, test_pilot: true, livemode: false, onboarding_available: true,
  }));
  assert.equal(pilot.stateKey, 'not_connected');
  assert.equal(pilot.canConnect, true);
  const pilotNoKey = view(status({
    platform_enabled: false, test_pilot: true, livemode: false,
    reason_code: 'test_pilot_not_configured', onboarding_available: false,
  }));
  assert.equal(pilotNoKey.stateKey, 'test_pilot_not_configured');
  assert.equal(pilotNoKey.canConnect, false);
  // Écrans mobile et web : note pilote visible, connexion débloquée en pilote.
  assert.match(read('frontend/components/StripeConnectCard.tsx'), /status\.test_pilot \? 'stripe_connect\.test_pilot_note'/);
  const panel = read('web-app/src/components/StripeConnectPanel.tsx');
  assert.match(panel, /status\?\.test_pilot && \(/);
  assert.match(panel, /\(status\.platform_enabled \|\| status\.test_pilot\)/);
  assert.match(panel, /test_pilot_not_configured_title/);
  // Carte admin pilote sur la fiche compte, superadmin uniquement côté serveur.
  assert.match(read('web-app/src/components/AdminDashboard.tsx'), /AdminStripePilotCard/);
  assert.match(read('web-app/src/services/api.ts'), /stripe-test-pilot/);
  for (const directory of ['frontend/locales', 'web-app/src/locales', 'web-app/public/locales']) {
    const fr = JSON.parse(read(`${directory}/fr.json`));
    const en = JSON.parse(read(`${directory}/en.json`));
    assert.match(fr.stripe_connect.test_pilot_note, /aucun vrai paiement/, directory);
    assert.match(en.stripe_connect.test_pilot_note, /no real payment/, directory);
    assert.deepEqual(
      Object.keys(fr.stripe_connect).sort(),
      Object.keys(en.stripe_connect).sort(),
      directory,
    );
  }
});
