const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createHarness } = require('./helpers/settingsHarness.cjs');

function content(harness) {
  const layout = harness.nodes().find((node) => node.type === harness.layout.default);
  assert.ok(layout);
  return { layout, nodes: harness.renderedNodes(harness.layout.default(layout.props)) };
}

const site = { slug: 'store', site_url: 'https://app.stockman.pro/shop/store', store_id: 'store', enabled: false, custom_domain: 'www.stockman-test.example', domain_mode: 'connect' };

test('Native Starter settings show Help after My store and separate Information', () => {
  const h = createHarness();
  const { nodes } = content(h);
  const labels = nodes.filter((node) => node.type === 'Text').map((node) => node.props.children);
  assert.deepEqual(labels, ['Boutique en ligne', 'Ma boutique', 'Aide', 'Mon compte', 'Notifications', 'Mon abonnement', 'Informations']);
  assert.equal(nodes.filter((node) => node.type === 'TouchableOpacity').length, 7);
  assert.equal(h.calls.length, 0);
});

test('Web, demo and Starter staff retain the original settings tree', () => {
  for (const options of [
    { platform: 'web' },
    { platform: 'web', user: { user_id: 'enterprise-web', role: 'shopkeeper', subscription_plan: 'enterprise' } },
    { user: { user_id: 'demo', role: 'shopkeeper', subscription_plan: 'starter', is_demo: true } },
    { user: { user_id: 'staff', role: 'staff', subscription_plan: 'starter' }, auth: { isOrgAdmin: false, isBillingAdmin: false } },
  ]) {
    const h = createHarness(options);
    const { layout } = content(h);
    assert.equal(layout.props.enabled, false);
    assert.equal(h.layout.default(layout.props).props.children, layout.props.children);
  }
});

const enterpriseUser = { user_id: 'enterprise', role: 'shopkeeper', subscription_plan: 'enterprise', effective_plan: 'starter', active_store_id: 'store' };
const proUser = { user_id: 'pro', role: 'shopkeeper', subscription_plan: 'pro', effective_plan: 'starter', active_store_id: 'store' };

test('Pro and Enterprise mobile share the grouped settings structure with Starter', () => {
  for (const user of [proUser, enterpriseUser]) {
    const h = createHarness({ user });
    const { layout, nodes } = content(h);
    assert.equal(layout.props.enabled, true);
    assert.equal(layout.props.managed, true);
    assert.deepEqual(nodes.filter((node) => node.type === 'Text').map((node) => node.props.children), [
      'Boutique en ligne', 'Ma boutique', 'Aide', 'Mon compte', 'Notifications', 'Mon abonnement', 'Informations',
    ]);
    nodes.find((node) => node.type === 'TouchableOpacity').props.onPress();
    assert.equal(h.values.starterSection, 'online');
  }
});

test('Managed mobile settings preserve permission checks for Pro and Enterprise', () => {
  for (const user of [proUser, enterpriseUser]) {
    const h = createHarness({ user, states: { starterSection: 'account', expandedSections: { organization: true } } });
    const { layout } = content(h);
    const accountNodes = h.renderedNodes(h.layout.default({ ...layout.props, activeSection: 'account' }));
    assert.ok(accountNodes.some((node) => node.props.children === 'settings.organization_modules'));
    assert.ok(accountNodes.some((node) => node.props.children === 'settings.modules'));
    assert.ok(!accountNodes.some((node) => node.props.children === 'settings.section_org'));
    const notifications = content(createHarness({ user, states: {
      starterSection: 'notifications', expandedSections: { notifications: true, accountAlerts: true, storeAlerts: true },
    } }));
    for (const key of ['settings.push_severity_label', 'settings.email_severity_label', 'settings.save_account_recipients', 'settings.save_store_recipients']) {
      assert.ok(notifications.nodes.some((node) => node.props.children === key), key);
    }
  }
  const staff = createHarness({
    user: { ...enterpriseUser, role: 'staff' },
    auth: { isOrgAdmin: false, isBillingAdmin: false, hasPermission: () => false },
  });
  const { layout, nodes } = content(staff);
  assert.equal(layout.props.managed, true);
  const labels = nodes.filter((node) => node.type === 'Text').map((node) => node.props.children);
  for (const label of ['Boutique en ligne', 'Ma boutique', 'Organisation', 'Mon abonnement']) assert.ok(!labels.includes(label));
  assert.ok(labels.includes('Mon compte'));
});

test('Pro and Enterprise mobile deep links and E-com events select grouped sections', () => {
  for (const [section, group] of Object.entries({ organization: 'account', organizationGroup: 'account', storeAlerts: 'notifications', online: 'online' })) {
    for (const user of [proUser, enterpriseUser]) {
      const h = createHarness({ user, params: { section } });
      h.effects.find((effect) => String(effect).includes('SETTINGS_SECTION_KEYS'))();
      assert.equal(h.values.starterSection, group);
      if (group === 'account') assert.equal(h.values.expandedSections.organization, true);
    }
  }
  for (const user of [proUser, enterpriseUser]) {
    const h = createHarness({ user });
    h.effects.find((effect) => String(effect).includes('settings:open-ecommerce'))();
    h.events.get('settings:open-ecommerce')();
    assert.equal(h.values.starterSection, 'online');
  }
});

test('Restaurant-only modules stay hidden for commerce and are preserved when saving another module', async () => {
  const modules = { stock_management: true, kitchen: true, reservations: false };
  for (const isRestaurant of [false, true]) {
    const h = createHarness({ user: enterpriseUser, auth: { isRestaurant }, states: {
      starterSection: 'account', expandedSections: { organization: true }, settingsData: { modules },
    } });
    const { nodes } = content(h);
    const switches = nodes.filter((node) => node.type === 'Switch' && String(node.props.onValueChange).includes('toggleModule'));
    assert.equal(switches.length, isRestaurant ? 3 : 1);
    if (!isRestaurant) {
      await switches[0].props.onValueChange();
      const call = h.calls.find(([name]) => name === 'settings.update');
      assert.deepEqual(JSON.parse(JSON.stringify(call[1])), { modules: { ...modules, stock_management: false } });
    }
  }
});

test('My subscription embeds the shared offers and keeps billing details below', () => {
  const h = createHarness({ states: { starterSection: 'billing', showBillingOptions: true, expandedSections: { billing: true } } });
  const { nodes } = content(h);
  const offers = nodes.findIndex((node) => node.type === 'SubscriptionPlans' && node.props.embedded);
  const billing = nodes.findIndex((node) => node.props.children === 'settings.billing_details');
  assert.ok(offers >= 0 && billing > offers);
  assert.ok(nodes.some((node) => node.props.children === 'settings.save_billing_contact'));
  assert.ok(!nodes.some((node) => ['Gérer le paiement', "Changer d'offre", 'settings.my_subscription'].includes(node.props.children)));
});

test('Accounts without billing rights do not mount the subscription offers in Settings', () => {
  const h = createHarness({ states: { starterSection: 'billing' }, auth: { isBillingAdmin: false } });
  assert.ok(!h.nodes().some((node) => node.type === 'SubscriptionPlans'));
});

test('Users and permissions is second in My store, after Identity and preserves access for authorized staff', () => {
  const starter = createHarness({ states: { starterSection: 'store' } });
  const { nodes } = content(starter);
  const teamLink = nodes.find((node) => node.props.href === '/(tabs)/users');
  assert.ok(teamLink);
  assert.ok(nodes.some((node) => node.type === 'Text' && node.props.children === 'users.starter_staff_locked'));
  assert.equal(starter.load('utils/starterSettings.ts').getStarterSettingsGroup('team'), 'store');

  const staff = createHarness({
    user: { user_id: 'staff', role: 'staff', subscription_plan: 'pro' },
    auth: { isOrgAdmin: false, isBillingAdmin: false, hasPermission: (module) => module === 'staff' },
  });
  assert.ok(staff.nodes().some((node) => node.props.href === '/(tabs)/users'));
  assert.ok(!staff.nodes().some((node) => node.props.sectionKey === 'storeIdentity'));
});

test('Pro and Enterprise show Site e-commerce before other settings and outside the active store', () => {
  for (const plan of ['pro', 'enterprise']) {
    const user = { user_id: plan, role: 'shopkeeper', subscription_plan: plan };
    for (const ecommerceSite of [site, null]) {
      const h = createHarness({ user, states: { ecommerceSite } });
      const { layout } = content(h);
      const siteSection = h.nodes().find((node) => node.props.sectionKey === 'storeEcommerce');
      assert.ok(siteSection);
      assert.equal(siteSection.props.title, 'Site e-commerce');
      assert.equal(siteSection.props.expanded, false);
    }

    const h = createHarness({ user, params: { section: 'storeEcommerce' }, states: {
      ecommerceSite: site, expandedSections: { storeGroup: false, storeEcommerce: false },
    } });
    h.effects.find((effect) => String(effect).includes('SETTINGS_SECTION_KEYS'))();
    assert.equal(h.values.expandedSections.storeEcommerce, true);
    assert.equal(h.values.expandedSections.storeGroup, false);
  }
});

test('Mobile settings do not expose the site to staff without organization access', () => {
  const h = createHarness({
    user: { user_id: 'staff', role: 'staff', subscription_plan: 'pro' },
    auth: { isOrgAdmin: false, isBillingAdmin: false },
    states: { ecommerceSite: site },
  });
  assert.ok(!h.nodes().some((node) => node.props.sectionKey === 'storeEcommerce'));
});

test('Web settings select the first authorized tab and separate the site from stores', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../web-app/src/components/SettingsWorkspace.tsx'), 'utf8');
  assert.match(source, /const TABS[^=]*= \[\s*\{ id: 'service' \},\s*\{ id: 'ecommerce' \}/);
  assert.match(source, /tab\.id === 'ecommerce' \|\| [^\n]+\n\s*return canManageOrgSettings;/);
  assert.match(source, /const activeTab = tabs\.find\(\(tab\) => tab\.id === requestedTab\)\?\.id \?\? tabs\[0\]\.id;/);
  assert.ok(source.indexOf('{tabs.map((tab) =>') < source.indexOf('settings_workspace.summary.store.empty'));
  assert.match(source, /activeTab === 'ecommerce' && canManageOrgSettings \? \([\s\S]*?web_text\.site_e_commerce_d00979[\s\S]*?\{ecommerceSite \? <>/);
  const sitePanel = source.slice(source.indexOf("web_text.site_e_commerce_d00979"), source.indexOf("{activeTab === 'stores'"));
  assert.doesNotMatch(sitePanel, /scope=\{t\('settings_workspace\.scopes\.store'\)\}/);
});

test('Store documents keep advanced values when saving from the simplified form', async () => {
  const saved = { name: 'store-name', address: 'store-address', invoice_label: '', invoice_prefix: '', invoice_footer: 'invoice-footer', invoice_payment_terms: 'payment-terms', receipt_footer: 'receipt-footer', receipt_business_name: 'receipt-name', invoice_business_name: 'invoice-name', invoice_business_address: 'invoice-address' };
  const h = createHarness({ states: {
    starterSection: 'store', expandedSections: { storeDocuments: true }, storeName: saved.name, storeAddress: saved.address,
    invoiceLabel: saved.invoice_label, invoicePrefix: saved.invoice_prefix, invoiceFooter: saved.invoice_footer,
    invoicePaymentTerms: saved.invoice_payment_terms, receiptFooter: saved.receipt_footer,
    receiptName: saved.receipt_business_name, invoiceName: saved.invoice_business_name, invoiceAddress: saved.invoice_business_address,
  } });
  const { nodes } = content(h);
  assert.ok(nodes.some((node) => node.props.placeholder === 'settings.invoice_name_placeholder'));
  assert.ok(!nodes.some((node) => node.props.placeholder === 'settings.invoice_prefix_placeholder'));
  const save = nodes.find((node) => String(node.props.onPress).includes('saveActiveStoreSettings'));
  await save.props.onPress();
  const call = h.calls.find(([name]) => name === 'stores.update');
  assert.equal(call[1], 'store');
  assert.deepEqual(Object.fromEntries(Object.keys(saved).map((key) => [key, JSON.parse(JSON.stringify(call[2]))[key]])), saved);
  assert.equal(h.calls.some(([name]) => name === 'settings.update'), false);
});

test('Document personalization is still available behind More options', () => {
  const h = createHarness({ states: { starterSection: 'store', showDocumentOptions: true, expandedSections: { storeDocuments: true } } });
  const { nodes } = content(h);
  for (const field of ['invoice_prefix', 'invoice_type', 'invoice_payment_terms', 'invoice_footer', 'receipt_footer']) {
    assert.ok(nodes.some((node) => node.props.placeholder === `settings.${field}_placeholder`), field);
  }
});

test('Saving site text does not resend or reset a verified domain', async () => {
  const h = createHarness({ states: { starterSection: 'online', ecommerceSite: site, expandedSections: { storeEcommerce: true } } });
  const helper = h.load('utils/starterSettings.ts');
  const draft = helper.createEcommerceDraft(site);
  assert.deepEqual(JSON.parse(JSON.stringify(helper.buildEcommerceSettingsUpdate(site, draft))), {});
  assert.equal(draft.show_stock_quantity, true);
  assert.deepEqual(JSON.parse(JSON.stringify(helper.buildEcommerceSettingsUpdate(site, { ...draft, show_stock_quantity: false }))), { show_stock_quantity: false });
  assert.deepEqual(JSON.parse(JSON.stringify(helper.buildEcommerceSettingsUpdate(site, { ...draft, delivery_info: 'new-delivery' }))), { delivery_info: 'new-delivery' });
  // L'apparence passe par le brouillon du thème : une ancienne valeur restée dans le formulaire ne doit jamais écraser une publication.
  assert.deepEqual(JSON.parse(JSON.stringify(helper.buildEcommerceSettingsUpdate(site, { ...draft, welcome_message: 'stale', site_name: 'stale', hero_title: 'stale', brand_color: '#000000' }))), {});
  for (const key of ['site_name', 'hero_title', 'welcome_message', 'brand_color']) assert.equal(key in draft, false);
  assert.deepEqual(JSON.parse(JSON.stringify(helper.buildEcommerceSettingsUpdate(site, draft, true))), { enabled: true });
  assert.equal('store_id' in helper.buildEcommerceSettingsUpdate(site, { store_id: '' }), false);
});

test('Site activation uses the existing API and keeps hidden fields unchanged', async () => {
  const base = createHarness().load('utils/starterSettings.ts');
  const h = createHarness({ states: { starterSection: 'online', ecommerceSite: site, ecommerceDraft: base.createEcommerceDraft(site), expandedSections: { storeEcommerce: true } } });
  const { nodes } = content(h);
  assert.ok(!nodes.some((node) => node.props.placeholder === 'www.votredomaine.com'));
  const toggle = nodes.find((node) => node.type === 'Switch');
  await toggle.props.onValueChange(true);
  const call = h.calls.find(([name]) => name === 'ecommerce.updateSite');
  assert.deepEqual(JSON.parse(JSON.stringify(call[1])), { enabled: true });
});

test('The site domain has its own card, inside its own collapsed step, and never travels with the form', () => {
  const shown = content(createHarness({ states: { starterSection: 'online', ecommerceSite: site, expandedSections: { storeEcommerce: true } } }));
  const steps = shown.nodes.filter((node) => node.type === 'EcommerceSettingsStep');
  assert.deepEqual(steps.map((node) => node.props.title), ['Produits affichés', 'Apparence', 'Coordonnées', 'Livraison', 'Promotions', 'Paiement', 'Nom de domaine', 'collections_policies.step_title', 'Comptes clients et avis', 'Référencement Google', 'Marketing & suivi']);
  assert.ok(steps.every((node) => node.props.open === false));
  const domainStep = steps.find((node) => node.props.title === 'Nom de domaine');
  assert.equal(domainStep.props.summary, 'www.stockman-test.example · en attente d’activation');
  const opened = content(createHarness({ states: { starterSection: 'online', ecommerceSite: site, ecommerceStep: 'domain', expandedSections: { storeEcommerce: true } } }));
  assert.equal(opened.nodes.find((node) => node.type === 'EcommerceSettingsStep' && node.props.title === 'Nom de domaine').props.open, true);
  const card = shown.nodes.find((node) => node.type === 'EcommerceDomainCard');
  assert.ok(card);
  assert.equal(card.props.site, site);
  assert.equal(card.props.canEdit, true);
  const draft = createHarness().load('utils/starterSettings.ts').createEcommerceDraft(site);
  for (const key of ['custom_domain', 'domain_mode', 'domain_requested_name', 'domain_request_notes']) assert.equal(key in draft, false, key);
});

test('Online settings remain reachable without a site or without an active store', () => {
  for (const currentStore of [null, { store_id: 'store' }]) {
    const h = createHarness({ states: { starterSection: 'online', currentStore, ecommerceSite: null, expandedSections: { storeEcommerce: true } } });
    const { nodes } = content(h);
    assert.ok(nodes.some((node) => node.type === 'Text' && node.props.children === 'Boutique en ligne'));
    assert.equal(nodes.some((node) => node.type === 'Switch'), false);
    assert.ok(nodes.some((node) => node.type === (currentStore ? 'TouchableOpacity' : 'StoreSelector')));
  }
});

test('Existing E-com orders and preview remain available with a disabled site', async () => {
  const h = createHarness({ states: { starterSection: 'online', ecommerceSite: site, expandedSections: { storeEcommerce: true } } });
  const { nodes } = content(h);
  const orders = nodes.find((node) => node.props.onPress && String(node.props.onPress).includes("source: 'ecommerce'"));
  orders.props.onPress();
  assert.equal(h.calls.find(([name]) => name === 'navigate')[1].params.tab, 'web');
  const preview = nodes.find((node) => node.props.onPress && String(node.props.onPress).includes('openEcommercePreview'));
  await preview.props.onPress();
  await Promise.resolve();
  assert.ok(h.calls.some(([name, url]) => name === 'openURL' && url.endsWith('?preview=1')));
});

test('The notification toggle writes only its existing preference', async () => {
  const h = createHarness({ states: { starterSection: 'notifications', expandedSections: { notifications: true }, showNotificationOptions: true } });
  const { nodes } = content(h);
  const toggles = nodes.filter((node) => node.type === 'Switch');
  assert.equal(toggles.length, 3);
  toggles[1].props.onValueChange(false);
  assert.equal(h.values.notificationPreferences.push, false);
  const save = nodes.find((node) => String(node.props.onPress).includes('saveNotificationPreferences'));
  assert.ok(save);
  await save.props.onPress();
  const call = h.calls.find(([name]) => name === 'settings.update');
  assert.ok('push_notifications' in call[1] && 'notification_preferences' in call[1]);
  assert.equal(nodes.filter((node) => node.type === 'TextInput').length, 0);
});

test('Advanced notification severity values survive simple preference saves', async () => {
  const preferences = { in_app: false, push: true, email: true, minimum_severity_for_push: 'info', minimum_severity_for_email: 'warning' };
  const h = createHarness({ states: { starterSection: 'notifications', showNotificationOptions: true, notificationPreferences: preferences, expandedSections: { notifications: true } } });
  const { nodes } = content(h);
  const save = nodes.find((node) => node.props.onPress?.name === 'saveNotificationPreferences');
  await save.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find(([name]) => name === 'settings.update')[1])), { push_notifications: true, notification_preferences: preferences });
  assert.ok(!nodes.some((node) => node.type === 'TextInput'));
});

test('Security, language, theme and stored accounts retain their handlers', async () => {
  const h = createHarness({ states: { starterSection: 'account', expandedSections: { profile: true, security: true, data: true } } });
  const { nodes } = content(h);
  nodes.find((node) => String(node.props.onValueChange).includes('handleTogglePin')).props.onValueChange();
  assert.equal(h.calls.find(([name]) => name === 'navigate')[1], '/pin');
  nodes.find((node) => String(node.props.onValueChange).includes('setTheme')).props.onValueChange(true);
  assert.ok(h.calls.some(([name, value]) => name === 'theme' && value === 'dark'));
  assert.ok(nodes.some((node) => String(node.props.onValueChange).includes('handleToggleBiometrics')));
  assert.ok(nodes.some((node) => String(node.props.onPress).includes('setShowLanguageModal(true)')));
  assert.ok(nodes.some((node) => String(node.props.onPress).includes('setShowAccountSwitcher(true)')));
  nodes.find((node) => node.props.onPress?.name === 'handleLogout').props.onPress();
  assert.ok(h.calls.some(([name]) => name === 'alert'));
  assert.ok(!h.calls.some(([name]) => name === 'logout'));
});

test('Help keeps support without sync or account actions', () => {
  const h = createHarness({ states: { starterSection: 'help', expandedSections: { support: true } }, sync: { isOnline: false, pendingCount: 3 } });
  const { nodes } = content(h);
  assert.ok(!nodes.some((node) => node.props.onPress?.name === 'processQueue'));
  assert.ok(nodes.some((node) => String(node.props.onPress).includes('setShowSupportModal(true)')));
  assert.ok(!nodes.some((node) => node.props.onPress?.name === 'handleExportData'));
  assert.ok(!nodes.some((node) => String(node.props.onPress).includes('setShowDeleteModal(true)')));
});

test('Information shows the automatic sync status, with a fallback button only for pending actions', () => {
  const pending = content(createHarness({ states: { starterSection: 'information', expandedSections: { sync: true } }, sync: { isOnline: false, pendingCount: 3 } }));
  assert.ok(pending.nodes.some((node) => String(node.props.onPress).includes('handleManualSyncRefresh') && node.props.disabled));
  assert.ok(!pending.nodes.some((node) => node.props.onPress?.name === 'prefetchData'));
  const idle = content(createHarness({ states: { starterSection: 'information', expandedSections: { sync: true } }, sync: { isOnline: true, pendingCount: 0 } }));
  assert.ok(idle.nodes.some((node) => node.props.children === 'settings.last_sync'));
  assert.ok(!idle.nodes.some((node) => String(node.props.onPress).includes('processQueue')));
});

test('My account preserves export and the existing account deletion modal', async () => {
  const h = createHarness({ states: { starterSection: 'account', expandedSections: { profile: true, security: true, data: true } } });
  const { nodes } = content(h);
  const remove = nodes.find((node) => String(node.props.onPress).includes('setShowDeleteModal(true)'));
  remove.props.onPress();
  assert.equal(h.values.showDeleteModal, true);
  assert.ok(h.nodes().some((node) => node.type === 'DeleteAccountModal'));
  await nodes.find((node) => node.props.onPress?.name === 'handleExportData').props.onPress();
  assert.ok(h.calls.some(([name]) => name === 'exportData'));
});

test('Legacy settings deep links and E-com events select the matching Starter section', () => {
  const groups = { storeDocuments: 'store', tax: 'store', storeEcommerce: 'online', security: 'account', data: 'account', legal: 'information', billing: 'billing', support: 'help', sync: 'information', accountAlerts: 'notifications' };
  for (const [section, group] of Object.entries(groups)) {
    const h = createHarness({ params: { section } });
    h.effects.find((effect) => String(effect).includes('SETTINGS_SECTION_KEYS'))();
    h.effects.find((effect) => String(effect).includes('setShowDocumentOptions(false)'))();
    assert.equal(h.values.starterSection, group);
  }
  const repeated = createHarness({ params: { section: ['storeEcommerce', 'security'] } });
  repeated.effects.find((effect) => String(effect).includes('SETTINGS_SECTION_KEYS'))();
  repeated.effects.find((effect) => String(effect).includes('setShowDocumentOptions(false)'))();
  assert.equal(repeated.values.starterSection, 'online');
  const h = createHarness();
  h.effects.find((effect) => String(effect).includes('settings:open-ecommerce'))();
  h.events.get('settings:open-ecommerce')();
  assert.equal(h.values.starterSection, 'online');
});

test('A settings response that arrives after leaving the account cannot replace the current state', async () => {
  let resolve;
  const h = createHarness({ services: { settings: { get: () => new Promise((done) => { resolve = done; }) } } });
  const cleanup = h.effects.find((effect) => String(effect).includes('pendingSettingsContextRef.current = null'))();
  h.focusEffects.find((effect) => String(effect).includes('loadSettings'))();
  cleanup();
  resolve({ modules: { crm: false } });
  await new Promise(setImmediate);
  assert.deepEqual(h.values.settingsData.modules, {});
});

test('Settings stay available while the online store loads and returning does not restart in-flight requests', async () => {
  let resolveSite;
  let siteRequests = 0;
  const h = createHarness({ states: { loading: true }, services: { ecommerce: {
    getSite: () => {
      siteRequests++;
      return new Promise((resolve) => { resolveSite = resolve; });
    },
  } } });
  h.focusEffects.find((effect) => String(effect).includes('loadSettings'))();
  h.focusEffects.find((effect) => String(effect).includes('loadSettings'))();
  await new Promise(setImmediate);
  assert.equal(h.values.loading, false);
  assert.equal(h.values.ecommerceLoading, true);
  assert.equal(siteRequests, 1);
  assert.equal(h.calls.filter(([name]) => name === 'settings.get').length, 1);
  assert.equal(h.calls.some(([name]) => name === 'features.get'), false);
  resolveSite({ enabled: false, store_id: 'store' });
  await new Promise(setImmediate);
  h.focusEffects.find((effect) => String(effect).includes('loadSettings'))();
  assert.equal(h.values.ecommerceLoading, false);
  assert.equal(h.values.ecommerceSite.enabled, false);
  assert.equal(siteRequests, 1);
});

test('Android back returns to the settings section list before leaving Settings', () => {
  const h = createHarness({ states: { starterSection: 'store' } });
  content(h);
  h.focusEffects.at(-1)();
  assert.equal(h.events.get('back')(), true);
  assert.equal(h.values.starterSection, null);
});

test('Pressing the active Settings tab returns to the section list', () => {
  const h = createHarness({ states: { starterSection: 'store' } });
  content(h);
  h.effects.find((effect) => String(effect).includes("'tabPress'"))();
  h.events.get('tabPress')();
  assert.equal(h.values.starterSection, null);
});

test('Loading a store preserves its explicit blank document fields instead of account defaults', async () => {
  const store = { store_id: 'store', invoice_prefix: '', invoice_label: '', receipt_footer: '', invoice_footer: '' };
  const h = createHarness({ services: {
    settings: { get: async () => ({ modules: {}, invoice_prefix: 'ACCOUNT', invoice_label: 'Account label', receipt_footer: 'Account footer' }) },
    stores: { list: async () => [store] },
  } });
  h.focusEffects.find((effect) => String(effect).includes('loadSettings'))();
  await new Promise(setImmediate);
  assert.equal(h.values.invoicePrefix, '');
  assert.equal(h.values.invoiceLabel, '');
  assert.equal(h.values.receiptFooter, '');
  assert.equal(h.values.currentStore.store_id, 'store');
});

test('Opening Starter settings does not change tax values or organization modules', () => {
  const settingsData = { modules: { crm: true, stock_management: false, reservations: true }, tax_enabled: true, tax_rate: 7.5, tax_mode: 'ht' };
  const h = createHarness({ states: { starterSection: 'store', settingsData, expandedSections: { tax: true }, taxRateDraft: '7.5' } });
  const { nodes } = content(h);
  assert.ok(nodes.some((node) => node.type === 'TextInput' && node.props.value === '7.5'));
  assert.equal(h.values.settingsData, settingsData);
  assert.equal(h.calls.length, 0);
});

test('My store rows are closed by default in the requested order, Fiscalité and Connexions IA after', () => {
  for (const user of [undefined, proUser, enterpriseUser]) {
    const h = createHarness({ ...(user ? { user } : {}), states: { starterSection: 'store' } });
    const { nodes } = content(h);
    const texts = nodes.filter((node) => node.type === 'Text').map((node) => node.props.children);
    const order = ['settings.section_store_identity', 'settings.users_permissions', 'Matériel de caisse', 'settings.section_store_docs', 'settings.section_tax', 'Connexions IA'];
    const indices = order.map((label) => texts.indexOf(label));
    assert.ok(indices.every((index) => index >= 0), JSON.stringify(texts));
    assert.deepEqual(indices, [...indices].sort((a, b) => a - b));
    assert.ok(Object.values(h.values.expandedSections).every((value) => value === false));
    assert.ok(!nodes.some((node) => node.props.placeholder === 'settings.store_name_placeholder'));
    assert.ok(!nodes.some((node) => node.type === 'TapToPaySettingsCard'));
  }
});

test('Tap to Pay never appears in online shop payment settings, mobile or web', () => {
  for (const file of ['../../frontend/components/StripeConnectCard.tsx', '../../web-app/src/components/StripeConnectPanel.tsx']) {
    const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
    assert.doesNotMatch(source, /[Tt]ap ?[Tt]o ?[Pp]ay|tapToPay|ttpStatus|onOpenHardwareSettings/);
  }
  const workspace = fs.readFileSync(path.resolve(__dirname, '../../web-app/src/components/SettingsWorkspace.tsx'), 'utf8');
  for (const [id, order] of [['identity', 'order-1'], ['hardware', 'order-3'], ['documents', 'order-4'], ['tax', 'order-7'], ['ai-connections', 'order-8']]) {
    assert.match(workspace, new RegExp(`collapsibleId="${id}"[\\s\\S]{0,180}?className="${order}"`));
  }
  assert.match(workspace, /openStoreSection === 'hardware'/);
});
