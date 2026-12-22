const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const repo = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');
const MOBILE_HELPER = 'frontend/utils/ecommerceAppearance.ts';
const WEB_HELPER = 'web-app/src/lib/ecommerceAppearance.ts';

function loadHelper() {
  const exports = {};
  const compiled = ts.transpileModule(read(MOBILE_HELPER), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, { exports, JSON, Number, String, Date });
  return exports;
}

// Les objets créés dans le contexte vm ont un autre prototype : on compare des copies simples.
const plain = (value) => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

// Forme des réponses du serveur pour Stockman Basic (données de test, jamais utilisées par l'application).
const FIELDS = [
  { id: 'global.brand_color', scope: 'global', key: 'brand_color', type: 'color', label: 'Couleur de marque', nullable: true },
  { id: 'home.storefront.site_name', scope: 'section', page_id: 'home', section_id: 'storefront', key: 'site_name', type: 'text', label: 'Nom du site', max_length: 120, nullable: true },
  { id: 'home.storefront.hero_title', scope: 'section', page_id: 'home', section_id: 'storefront', key: 'hero_title', type: 'text', label: "Titre d'accueil", max_length: 120, nullable: true },
  { id: 'home.storefront.welcome_message', scope: 'section', page_id: 'home', section_id: 'storefront', key: 'welcome_message', type: 'text', label: "Message d'accueil", max_length: 600, multiline: true, nullable: true },
];
const CAPABILITIES = { view: true, guided_edit: true, change_model: true, publish: true, structure_edit: false, custom_pages: false, manage_history: false, preview: true };

function documentWith(settings, globals = {}) {
  return {
    schema_version: 1, model_id: 'legacy-v1', model_version: '1.0.0',
    global_settings: { logo_asset_id: null, ...globals },
    pages: [{ id: 'home', kind: 'home', sections: [{ id: 'storefront', type: 'legacy-storefront', type_version: 1, settings, blocks: [] }] }],
  };
}

function themeState({ lock = 0, published = documentWith({ hero_title: 'Bienvenue' }, { brand_color: '#047857' }), draft = null, enabled = false } = {}) {
  return {
    site_slug: 'boutique-a', site_enabled: enabled, lock_version: lock, capabilities: CAPABILITIES,
    model: { id: 'legacy-v1', name: 'Stockman Basic', version: '1.0.0' }, fields: FIELDS,
    published: { document: published, fingerprint: `fp-${lock}`, revision_id: null, published_at: null, issues: [] },
    draft: draft ? { revision_id: `threv_${lock}`, document: draft, updated_at: '2026-11-08T09:30:00+00:00', updated_by: 'Awa Diop' } : null,
  };
}

function harness(initial = themeState(), overrides = {}) {
  const helper = loadHelper();
  const calls = [];
  const views = [];
  let server = initial;
  const api = {
    getTheme: async () => { calls.push(['get']); return server; },
    saveThemeDraft: async (data) => {
      calls.push(['save', plain(data)]);
      if (overrides.save) return overrides.save(data);
      server = themeState({ lock: data.lock_version + 1, published: server.published.document, draft: data.document, enabled: server.site_enabled });
      return server;
    },
    discardThemeDraft: async (data) => {
      calls.push(['discard', plain(data)]);
      server = themeState({ lock: data.lock_version + 1, published: server.published.document, enabled: server.site_enabled });
      return server;
    },
    publishTheme: async (data) => {
      calls.push(['publish', plain(data)]);
      if (overrides.publish) return overrides.publish(data);
      server = themeState({ lock: data.lock_version + 1, published: server.draft.document, enabled: server.site_enabled });
      return server;
    },
    createThemePreview: async (data) => { calls.push(['preview', plain(data)]); return { preview_url: 'https://app.stockman.pro/preview#jeton', expires_at: '2026-11-08T10:00:00+00:00' }; },
  };
  const controller = helper.createAppearanceController(api, (view) => views.push(plain(view)));
  return { helper, controller, calls, views, last: () => views[views.length - 1], setServer: (next) => { server = next; } };
}

test('Mobile and web helpers stay identical', () => {
  assert.equal(read(WEB_HELPER), read(MOBILE_HELPER));
});

test('Untouched fields keep their original form and edited empty fields become null', () => {
  const helper = loadHelper();
  const original = documentWith({ hero_title: null, site_name: '' });
  const values = helper.readThemeValues(original, FIELDS);
  assert.deepEqual(plain(values), { 'global.brand_color': '', 'home.storefront.site_name': '', 'home.storefront.hero_title': '', 'home.storefront.welcome_message': '' });
  assert.deepEqual(plain(helper.writeThemeValues(original, FIELDS, values)), original);
  const edited = helper.writeThemeValues(original, FIELDS, { ...values, 'home.storefront.welcome_message': '  Livraison à Dakar  ', 'global.brand_color': '#2563eb', 'home.storefront.site_name': '   ' });
  const settings = edited.pages[0].sections[0].settings;
  assert.equal(settings.welcome_message, 'Livraison à Dakar');
  assert.equal(edited.global_settings.brand_color, '#2563EB');
  assert.equal(settings.site_name, '');
  assert.equal('hero_title' in settings && settings.hero_title === null, true);
  assert.equal(original.pages[0].sections[0].settings.welcome_message, undefined);
});

test('Changes are listed in French and local edits survive a reload after a conflict', () => {
  const helper = loadHelper();
  const before = { 'home.storefront.hero_title': 'Bienvenue', 'global.brand_color': '#047857' };
  const after = { 'home.storefront.hero_title': 'Soldes', 'global.brand_color': '#047857', 'home.storefront.site_name': 'Maison Awa' };
  const lines = helper.themeChanges(FIELDS, before, after).map(helper.describeThemeChange);
  assert.deepEqual(lines, ['Nom du site : (vide) → « Maison Awa »', "Titre d'accueil : « Bienvenue » → « Soldes »"]);
  assert.match(helper.describeThemeChange({ field: FIELDS[3], before: '', after: 'x'.repeat(100) }), /…/);
  const rebased = helper.rebaseThemeValues(FIELDS, before, after, { 'home.storefront.hero_title': 'Changé ailleurs', 'global.brand_color': '#DB2777' });
  assert.equal(rebased['home.storefront.hero_title'], 'Soldes');
  assert.equal(rebased['global.brand_color'], '#DB2777');
  assert.equal(rebased['home.storefront.site_name'], 'Maison Awa');
});

test('Image fields store a library identifier and describe changes without exposing it', () => {
  const helper = loadHelper();
  const logo = { id: 'global.logo_asset_id', scope: 'global', key: 'logo_asset_id', type: 'media_id', media_kind: 'logo', label: 'Logo', nullable: true };
  const original = documentWith({}, { logo_asset_id: null });
  const withLogo = helper.writeThemeValues(original, [logo], { 'global.logo_asset_id': 'med_0123456789abcdef01234567' });
  assert.equal(withLogo.global_settings.logo_asset_id, 'med_0123456789abcdef01234567');
  assert.equal(helper.writeThemeValues(withLogo, [logo], { 'global.logo_asset_id': '' }).global_settings.logo_asset_id, null);
  const describe = (before, after) => helper.themeChanges([logo], { 'global.logo_asset_id': before }, { 'global.logo_asset_id': after }).map(helper.describeThemeChange);
  assert.deepEqual(describe('', 'med_a'), ['Logo : nouvelle image']);
  assert.deepEqual(describe('med_a', ''), ['Logo : image retirée']);
  assert.deepEqual(describe('med_a', 'med_b'), ['Logo : image remplacée']);
  assert.deepEqual(describe('med_a', 'med_a'), []);
});

test('Typed fields, groups and contrast warnings follow the server descriptors', () => {
  const helper = loadHelper();
  const scheme = { id: 'global.color_scheme', scope: 'global', key: 'color_scheme', type: 'enum', label: 'Ambiance', group: 'global:style', group_label: 'Style', options: [{ value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }] };
  const search = { id: 'global.show_search', scope: 'global', key: 'show_search', type: 'boolean', label: 'Recherche', group: 'global:header', group_label: 'En-tête' };
  const count = { id: 'home.grid.max_items', scope: 'section', page_id: 'home', section_id: 'grid', key: 'max_items', type: 'integer', min: 4, max: 48, label: 'Nombre de produits', group: 'section:home.grid', group_label: 'Accueil · Produits' };
  const title = { id: 'home.grid.feature-1.title', scope: 'block', page_id: 'home', section_id: 'grid', block_id: 'feature-1', key: 'title', type: 'text', label: 'Point fort 1 · Titre', group: 'section:home.grid', group_label: 'Accueil · Produits' };
  const document = { schema_version: 1, model_id: 'marche', model_version: '1.0.0', global_settings: { color_scheme: 'light', show_search: true }, pages: [{ id: 'home', kind: 'home', sections: [{ id: 'grid', type: 'product-grid', type_version: 1, settings: { max_items: 20 }, blocks: [{ id: 'feature-1', type: 'feature', type_version: 1, settings: { title: 'Livraison' } }] }] }] };
  const fields = [scheme, search, count, title];
  const values = helper.readThemeValues(document, fields);
  assert.deepEqual(plain(values), { 'global.color_scheme': 'light', 'global.show_search': 'true', 'home.grid.max_items': '20', 'home.grid.feature-1.title': 'Livraison' });
  const next = helper.writeThemeValues(document, fields, { ...values, 'global.color_scheme': 'dark', 'global.show_search': 'false', 'home.grid.max_items': '24', 'home.grid.feature-1.title': 'Retrait' });
  assert.equal(next.global_settings.color_scheme, 'dark');
  assert.equal(next.global_settings.show_search, false);
  assert.equal(next.pages[0].sections[0].settings.max_items, 24);
  assert.equal(next.pages[0].sections[0].blocks[0].settings.title, 'Retrait');
  assert.equal(helper.writeThemeValues(document, fields, { ...values, 'global.color_scheme': 'inconnu' }).global_settings.color_scheme, null);
  const lines = helper.themeChanges(fields, values, { ...values, 'global.color_scheme': 'dark', 'global.show_search': 'false' }).map(helper.describeThemeChange);
  assert.deepEqual(lines, ['Ambiance : Clair → Sombre', 'Recherche : désactivé']);
  assert.deepEqual(plain(helper.groupThemeFields(fields).map((group) => [group.label, group.fields.length])), [['Style', 1], ['En-tête', 1], ['Accueil · Produits', 2]]);
  assert.match(helper.brandContrastWarning({ 'global.brand_color': '#111827', 'global.color_scheme': 'dark' }), /se distingue peu/);
  assert.equal(helper.brandContrastWarning({ 'global.brand_color': '#7C3AED', 'global.color_scheme': 'light' }), null);
});

test('Choosing and previewing a model go through dedicated calls', async () => {
  const h = harness();
  const calls = [];
  const api = {
    getTheme: async () => themeState(),
    saveThemeDraft: async () => themeState(),
    discardThemeDraft: async () => themeState(),
    publishTheme: async () => themeState(),
    createThemePreview: async (data) => { calls.push(['preview', plain(data)]); return { preview_url: 'https://app.stockman.pro/preview#jeton', expires_at: '' }; },
    changeThemeModel: async (data) => { calls.push(['model', plain(data)]); return { ...themeState({ lock: 1, draft: documentWith({}) }), models: [{ id: 'atelier', name: 'Atelier', description: '', published: false, draft: true }] }; },
  };
  const views = [];
  const controller = h.helper.createAppearanceController(api, (view) => views.push(plain(view)));
  await controller.load();
  assert.equal(await controller.previewModel('atelier'), 'https://app.stockman.pro/preview#jeton');
  assert.equal(await controller.changeModel('atelier'), true);
  assert.deepEqual(calls, [['preview', { site_slug: 'boutique-a', source: 'model', model_id: 'atelier' }], ['model', { site_slug: 'boutique-a', lock_version: 0, model_id: 'atelier' }]]);
  assert.equal(views[views.length - 1].notice, "Brouillon créé avec le modèle Atelier. Vérifiez-le dans l'aperçu avant de le publier.");
});

test('Server errors are read from their structured detail', () => {
  const helper = loadHelper();
  const conflict = helper.parseThemeError({ status: 409, message: JSON.stringify({ code: 'published_changed', message: 'Le site publié a été modifié entre-temps.' }) }, 'Erreur');
  assert.deepEqual(plain(conflict), { code: 'published_changed', message: 'Le site publié a été modifié entre-temps.', status: 409 });
  assert.equal(helper.isThemeConflict(conflict), true);
  assert.deepEqual(plain(helper.parseThemeError({ status: 503, message: 'Cette action nécessite une connexion internet active.' }, 'Erreur')), { code: null, message: 'Cette action nécessite une connexion internet active.', status: 503 });
  assert.equal(helper.parseThemeError(null, 'Message par défaut').message, 'Message par défaut');
  assert.equal(helper.isThemeConflict(helper.parseThemeError({ status: 422, message: '{"code":"text_too_long","message":"Texte limité"}' }, '')), false);
});

test('Saving a draft sends only the edited document with the current lock version', async () => {
  const h = harness();
  await h.controller.load();
  assert.equal(h.last().status, 'ready');
  assert.equal(h.helper.describeAppearanceStatus(h.last()), 'Aucune modification en attente : le formulaire affiche la version publiée.');
  h.controller.setValue('home.storefront.hero_title', 'Nouveautés');
  assert.equal(h.helper.describeAppearanceStatus(h.last()), 'Modifications non enregistrées.');
  await h.controller.saveDraft();
  const [, saved] = h.calls.find(([name]) => name === 'save');
  assert.equal(saved.lock_version, 0);
  assert.equal(saved.site_slug, 'boutique-a');
  assert.equal(saved.document.pages[0].sections[0].settings.hero_title, 'Nouveautés');
  assert.equal(saved.document.global_settings.brand_color, '#047857');
  assert.equal(h.last().notice, "Brouillon enregistré. Le site public n'a pas changé.");
  assert.match(h.helper.describeAppearanceStatus(h.last()), /^Brouillon enregistré le \d{2}\/\d{2}\/2026 à \d{2}:\d{2} par Awa Diop\. Il n'est pas encore publié\.$/);
});

test('Preview saves pending edits first, and shows the published version otherwise', async () => {
  const clean = harness();
  await clean.controller.load();
  assert.equal(await clean.controller.preview(), 'https://app.stockman.pro/preview#jeton');
  assert.deepEqual(clean.calls.filter(([name]) => name !== 'get'), [['preview', { site_slug: 'boutique-a', source: 'published' }]]);

  const dirty = harness();
  await dirty.controller.load();
  dirty.controller.setValue('home.storefront.site_name', 'Maison Awa');
  await dirty.controller.preview();
  assert.deepEqual(dirty.calls.filter(([name]) => name !== 'get').map(([name, data]) => [name, data.source || data.lock_version]), [['save', 0], ['preview', 'draft']]);
});

test('Publishing confirms the exact draft, lock version and published fingerprint', async () => {
  const h = harness();
  await h.controller.load();
  h.controller.setValue('home.storefront.hero_title', 'Soldes');
  assert.deepEqual(plain(h.controller.pendingChanges().map(h.helper.describeThemeChange)), ["Titre d'accueil : « Bienvenue » → « Soldes »"]);
  assert.equal(await h.controller.publish(), true);
  const [, published] = h.calls.find(([name]) => name === 'publish');
  assert.deepEqual(published, { site_slug: 'boutique-a', lock_version: 1, revision_id: 'threv_1', published_fingerprint: 'fp-1' });
  assert.equal(h.last().notice, "Apparence publiée. Le site reste désactivé tant que vous ne l'activez pas.");
  assert.equal(h.last().state.draft, null);

  const enabled = harness(themeState({ enabled: true }));
  await enabled.controller.load();
  enabled.controller.setValue('home.storefront.hero_title', 'En ligne');
  await enabled.controller.publish();
  assert.equal(enabled.last().notice, 'Apparence publiée sur votre site.');
});

test('Nothing is published without changes or a draft', async () => {
  const h = harness();
  await h.controller.load();
  assert.equal(await h.controller.publish(), false);
  assert.equal(h.calls.some(([name]) => name === 'publish' || name === 'save'), false);
  assert.equal(h.last().notice, 'Aucune modification à publier.');
});

test('A conflict keeps the local edits and offers a reload on the latest version', async () => {
  const conflict = { status: 409, message: JSON.stringify({ code: 'published_changed', message: 'Le site publié a été modifié entre-temps. Vérifiez les différences avant de publier.' }) };
  const h = harness(themeState(), { publish: async () => { throw conflict; } });
  await h.controller.load();
  h.controller.setValue('home.storefront.hero_title', 'Ma saisie');
  assert.equal(await h.controller.publish(), false);
  assert.equal(h.last().conflict, true);
  assert.equal(h.last().error.message, 'Le site publié a été modifié entre-temps. Vérifiez les différences avant de publier.');
  h.setServer(themeState({ lock: 2, published: documentWith({ hero_title: 'Bienvenue', site_name: 'Changé ailleurs' }), draft: documentWith({ hero_title: 'Brouillon serveur' }) }));
  h.controller.setValue('home.storefront.welcome_message', 'Livraison le jour même');
  await h.controller.reload();
  const view = h.last();
  assert.equal(view.conflict, false);
  assert.equal(view.state.lock_version, 2);
  assert.equal(view.values['home.storefront.welcome_message'], 'Livraison le jour même');
  assert.equal(view.values['home.storefront.hero_title'], 'Brouillon serveur');
});

test('Discarding a draft calls the server; cancelling unsaved edits stays local', async () => {
  const local = harness();
  await local.controller.load();
  local.controller.setValue('home.storefront.hero_title', 'Essai');
  await local.controller.discard();
  assert.equal(local.calls.some(([name]) => name === 'discard'), false);
  assert.equal(local.last().values['home.storefront.hero_title'], 'Bienvenue');
  assert.equal(local.last().notice, 'Modifications annulées.');

  const remote = harness(themeState({ lock: 3, draft: documentWith({ hero_title: 'Brouillon' }) }));
  await remote.controller.load();
  await remote.controller.discard();
  assert.deepEqual(remote.calls.find(([name]) => name === 'discard'), ['discard', { site_slug: 'boutique-a', lock_version: 3 }]);
  assert.equal(remote.last().state.draft, null);
  assert.equal(remote.last().notice, "Brouillon abandonné. Le site public n'a pas changé.");
});

test('A disposed editor ignores late answers', async () => {
  const h = harness();
  const pending = h.controller.load();
  const before = h.views.length;
  h.controller.dispose();
  await pending;
  await flush();
  assert.equal(h.views.length, before);
  assert.equal(h.views.some((view) => view.status === 'ready'), false);
});

test('Appearance and media calls bypass the offline queue and the web cache', () => {
  const mobile = read('frontend/services/api.ts');
  const requestBody = mobile.slice(mobile.indexOf('async function request<T>')).split('\n');
  assert.match(requestBody[3], /startsWith\('\/ecommerce\/site\/theme'\) \|\| endpoint\.startsWith\('\/ecommerce\/site\/media'\)\) return rawRequest/);
  const web = read('web-app/src/services/api.ts');
  assert.match(web, /NON_CACHEABLE_GET_PREFIXES = \[\s*'\/ecommerce\/site\/onboarding',\s*'\/ecommerce\/site\/theme',\s*'\/ecommerce\/site\/media'/);
  assert.match(web, /startsWith\('\/ecommerce\/site\/theme'\) \|\| endpoint\.startsWith\('\/ecommerce\/site\/media'\)\) return performRequest/);
});

test('Image pickers open only on demand and keep editing rights server driven', () => {
  for (const file of ['frontend/components/EcommerceAppearanceEditor.tsx', 'web-app/src/components/EcommerceAppearancePanel.tsx']) {
    // Rendu conditionnel : obligatoire pour les fenêtres modales sur iOS, et aucun appel réseau tant qu'elles sont fermées.
    assert.match(read(file), /\{pickerField && state && \(/, file);
    assert.match(read(file), /kind=\{pickerField\.media_kind \|\| 'image'\}/, file);
  }
  const mobilePicker = read('frontend/components/EcommerceMediaPicker.tsx');
  assert.match(mobilePicker, /<Modal visible animationType="slide"/);
  assert.match(mobilePicker, /UIImagePickerPreferredAssetRepresentationMode\.Compatible/);
  for (const file of ['frontend/components/EcommerceMediaPicker.tsx', 'web-app/src/components/EcommerceMediaPicker.tsx']) {
    const source = read(file);
    assert.match(source, /canEdit && \(/, file);
    assert.match(source, /canEdit && !item\.in_use && \(/, file);
  }
  assert.match(read('web-app/src/components/EcommerceMediaPicker.tsx'), /file\.size > MAX_UPLOAD_BYTES/);
});

test('Settings no longer edit appearance fields directly and show actions only when allowed', () => {
  const settings = read('frontend/app/(tabs)/settings.tsx');
  assert.match(settings, /<EcommerceAppearanceEditor/);
  for (const removed of ['placeholder="Nom du site web"', "placeholder=\"Titre d'accueil\"", "placeholder=\"Message d'accueil\"", 'ECOMMERCE_COLOR_SWATCHES']) {
    assert.equal(settings.includes(removed), false, removed);
  }
  const workspace = read('web-app/src/components/SettingsWorkspace.tsx');
  assert.match(workspace, /<EcommerceAppearancePanel/);
  const syncState = workspace.slice(workspace.indexOf('function syncEcommerceState'), workspace.indexOf('if (loading && !settings)'));
  for (const key of ['hero_title', 'site_name', 'welcome_message', 'brand_color']) assert.equal(syncState.includes(key), false, key);
  for (const file of ['frontend/components/EcommerceAppearanceEditor.tsx', 'web-app/src/components/EcommerceAppearancePanel.tsx']) {
    const source = read(file);
    assert.match(source, /capabilities\?\.publish && \(/, file);
    assert.match(source, /capabilities\?\.preview && \(/, file);
    assert.match(source, /groupThemeFields\(state\.fields\)/, file);
    assert.match(source, /capabilities\?\.change_model && state\.models\.length > 1/, file);
    assert.match(source, /canEdit && /, file);
  }
  assert.match(read('web-app/src/components/EcommerceAppearancePanel.tsx'), /capabilities\?\.manage_history && \(/);
  assert.equal(read('frontend/components/EcommerceAppearanceEditor.tsx').includes('listThemeRevisions'), false);
});

test('Ready-made styles change only the global style fields and never the brand colour', async () => {
  const helper = loadHelper();
  const fields = [
    { id: 'global.brand_color', scope: 'global', key: 'brand_color', type: 'color', label: 'Couleur de marque' },
    { id: 'global.color_scheme', scope: 'global', key: 'color_scheme', type: 'enum', label: 'Ambiance', options: [{ value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }] },
    { id: 'global.animation_style', scope: 'global', key: 'animation_style', type: 'enum', label: 'Animations', options: [{ value: 'none', label: 'Aucune' }, { value: 'expressive', label: 'Expressives' }] },
  ];
  const values = { 'global.brand_color': '#047857', 'global.color_scheme': 'light', 'global.animation_style': 'none' };
  const nuit = { id: 'nuit', label: 'Nuit', settings: { color_scheme: 'dark', animation_style: 'expressive', brand_color: '#FFFFFF', font_pairing: 'editorial' } };
  const applied = plain(helper.applyThemePreset(fields, values, nuit));
  assert.deepEqual(applied, { 'global.brand_color': '#047857', 'global.color_scheme': 'dark', 'global.animation_style': 'expressive' });
  assert.equal(helper.activeThemePreset(fields, applied, [nuit]), 'nuit');
  assert.equal(helper.activeThemePreset(fields, values, [nuit]), null);
  assert.deepEqual(plain(helper.applyThemePreset(fields, values, { id: 'x', label: 'X', settings: { color_scheme: 'neon' } })), values);
  assert.equal(helper.normalizeHexColor('0e7490'), '#0E7490');
  assert.equal(helper.normalizeHexColor('#abc'), '#AABBCC');
  assert.equal(helper.normalizeHexColor('#12345'), null);
  assert.equal(helper.normalizeHexColor('rouge'), null);

  const state = { ...themeState(), fields, presets: [nuit], published: { ...themeState().published, document: documentWith({}, { brand_color: '#047857', color_scheme: 'light', animation_style: 'none' }) } };
  const h = harness(state);
  await h.controller.load();
  h.controller.applyPreset('nuit');
  assert.equal(h.last().values['global.color_scheme'], 'dark');
  assert.equal(h.last().values['global.brand_color'], '#047857');
  h.controller.applyPreset('inconnu');
  assert.equal(h.last().values['global.animation_style'], 'expressive');
});

test('Studio catalog puts the merchant trade first and folds the rest', () => {
  const helper = loadHelper();
  const model = (id, tier, category) => ({ id, name: id, description: '', published: false, draft: false, tier, category, category_label: category, visual: { sections: ['hero', 'marquee', 'restaurant-menu', 'contact'] } });
  const models = [
    model('basic-a', 'basic', 'general'),
    model('epicerie-1', 'premium', 'epicerie'),
    model('braise', 'premium', 'restaurant'),
    model('table', 'premium', 'restaurant'),
  ];
  const view = plain(helper.studioCatalog(models, { tab: 'premium', merchantCategory: 'restaurant' }));
  assert.deepEqual(view.recommended.map((item) => item.id), ['braise', 'table']);
  assert.equal(view.categories[0].id, 'restaurant');
  assert.equal(view.basics.length, 0);
  const basics = plain(helper.studioCatalog(models, { tab: 'basic', merchantCategory: 'restaurant' }));
  assert.deepEqual(basics.basics.map((item) => item.id), ['basic-a']);
  const search = plain(helper.studioCatalog(models, { tab: 'premium', query: 'braise', merchantCategory: 'restaurant' }));
  assert.equal(search.total, 1);
  assert.deepEqual(plain(helper.studioHighlights(models[2])), ['Grande couverture', 'Bandeau défilant', 'Carte branchée au stock']);
  // Accordéon exclusif : déplier un métier replie « Pour votre commerce » et les autres.
  let open = helper.STUDIO_RECOMMENDED;
  open = helper.nextOpenStudioCategory(open, 'epicerie');
  assert.equal(open, 'epicerie');
  open = helper.nextOpenStudioCategory(open, 'restaurant');
  assert.equal(open, 'restaurant');
  open = helper.nextOpenStudioCategory(open, 'restaurant');
  assert.equal(open, null);
  open = helper.nextOpenStudioCategory(open, helper.STUDIO_RECOMMENDED);
  assert.equal(open, helper.STUDIO_RECOMMENDED);
});

test('Studio thumbnail descriptor follows the real model layout', () => {
  const helper = loadHelper();
  const para = plain(helper.studioThumbnail({
    id: 'pharmacie-para', name: 'Pharmacie · Para Essentielle', description: '', published: false, draft: false,
    visual: {
      brand_color: '#0369A1', secondary_color: '#10B981', color_scheme: 'light', font_pairing: 'technical',
      corner_style: 'square', header_layout: 'logo-left', button_style: 'solid', section_spacing: 'compact',
      card_image_ratio: 'square', show_search: true, hero_layout: 'text', hero_alignment: 'left',
      sections: ['trust-bar', 'hero', 'category-list', 'catalog'],
      top_sections: [
        { type: 'trust-bar' }, { type: 'hero', layout: 'text' },
        { type: 'category-list', style: 'chips' }, { type: 'catalog', columns: 4 },
      ],
      demo: { sector: 'pharmacie', hero_image: 'https://images.unsplash.com/photo-x', heading: 'Votre santé au quotidien', categories: ['Soin'], products: [] },
    },
  }));
  assert.equal(para.shortName, 'Para Essentielle');
  assert.equal(para.heroLayout, 'text');
  assert.equal(para.topBar, 'trust-bar');
  assert.equal(para.categoryStyle, 'chips');
  assert.equal(para.columns, 4);
  assert.equal(para.compact, true);
  assert.equal(para.radius, 3);
  assert.equal(para.demo.sector, 'pharmacie');
  // Ancien serveur sans contenu de démonstration : repli propre, pas de crash.
  const legacy = plain(helper.studioThumbnail({ id: 'atelier', name: 'Atelier', description: '', published: false, draft: false, visual: {} }));
  assert.equal(legacy.demo, null);
  assert.equal(legacy.heroLayout, 'split');
});
