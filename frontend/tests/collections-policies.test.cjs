const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

function loadLib(file) {
  const exports = {};
  const compiled = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, { exports, Date, Set, Object, Number, Array });
  return exports;
}

test('The collections/policies library is identical on web and mobile', () => {
  assert.equal(
    read('web-app/src/lib/collectionsPolicies.ts'),
    read('frontend/utils/collectionsPolicies.ts'),
  );
});

test('Collections are normalized, ordered and validated before saving', () => {
  const lib = loadLib('web-app/src/lib/collectionsPolicies.ts');
  const collections = lib.normalizeCollections([
    { id: 'b', title: 'B', slug: 'b', sort_order: 2, template: 'alternate', product_ids: ['p1', 'p1', 'p2'], enabled: false },
    { id: 'a', title: 'A', slug: 'a', sort_order: 1, template: 'inconnu' },
    null,
  ]);
  assert.deepEqual(plain(collections.map((item) => item.id)), ['a', 'b', 'collection_3']);
  assert.equal(collections[0].template, 'default');
  assert.deepEqual(plain(collections[1].product_ids), ['p1', 'p2']);
  assert.equal(collections[1].enabled, false);

  assert.equal(lib.slugifyCollection('Été 2026 !'), 'ete-2026');
  const draft = [lib.newCollection(0), lib.newCollection(1)];
  assert.equal(lib.collectionProblem(draft, 0), 'title');
  draft[0].title = 'Été';
  draft[0].slug = 'ete';
  assert.equal(lib.collectionProblem(draft, 0), null);
  draft[1].title = 'Autre';
  draft[1].slug = 'ete';
  assert.equal(lib.collectionProblem(draft, 1), 'slug_taken');
  draft[1].slug = 'Mauvais Slug';
  assert.equal(lib.collectionProblem(draft, 1), 'slug');
  draft[1].slug = 'autre';
  draft[1].image_url = 'pas-une-url';
  assert.equal(lib.collectionProblem(draft, 1), 'image_url');

  const moved = lib.moveCollection(draft, 1, -1);
  assert.deepEqual(plain(moved.map((item) => [item.slug, item.sort_order])), [['autre', 0], ['ete', 1]]);
  assert.equal(lib.moveCollection(draft, 0, -1), draft);
  assert.deepEqual(plain(lib.toggleId(['a'], 'b')), ['a', 'b']);
  assert.deepEqual(plain(lib.toggleId(['a', 'b'], 'a')), ['b']);
  assert.deepEqual(plain(lib.moveId(['a', 'b', 'c'], 2, -1)), ['a', 'c', 'b']);
  assert.deepEqual(plain(lib.collectionsPayload(moved).map((item) => item.sort_order)), [0, 1]);
});

test('Policies keep the six contract keys and never send updated_at back', () => {
  const lib = loadLib('frontend/utils/collectionsPolicies.ts');
  const policies = lib.normalizePolicies({
    terms: { title: 'CGV', body: 'Texte', enabled: true, updated_at: '2026-12-19T00:00:00Z' },
    inconnu: { title: 'X', body: 'Y', enabled: true },
  });
  assert.deepEqual(plain(Object.keys(policies)), ['terms', 'privacy', 'returns', 'shipping', 'legal', 'contact']);
  assert.equal(policies.terms.enabled, true);
  assert.equal(policies.privacy.enabled, false);
  const payload = lib.policiesPayload(policies);
  assert.deepEqual(plain(payload.terms), { title: 'CGV', body: 'Texte', enabled: true });
  assert.equal('updated_at' in payload.terms, false);
});

test('Settings web and mobile expose collections and policies on the contract endpoints', () => {
  for (const file of ['web-app/src/services/api.ts', 'frontend/services/api.ts']) {
    const api = read(file);
    assert.match(api, /'\/ecommerce\/collections'/, file);
    assert.match(api, /'\/ecommerce\/policies'/, file);
    assert.match(api, /method: 'PUT', body: \{ collections \}/, file);
    assert.match(api, /method: 'PUT', body: \{ policies \}/, file);
  }
  assert.match(read('web-app/src/components/SettingsWorkspace.tsx'), /CollectionsPoliciesPanel/);
  assert.match(read('frontend/app/(tabs)/settings.tsx'), /CollectionsPoliciesCard/);
  // Gabarit produit sélectionnable dans la fiche produit web et mobile.
  assert.match(read('web-app/src/components/Inventory.tsx'), /collections_policies\.product_template/);
  assert.match(read('frontend/app/(tabs)/products.tsx'), /collections_policies\.product_template/);
});

test('Add collection opens a draft editor without creating an empty collection, nested editors stay open', () => {
  for (const file of ['frontend/components/CollectionsPoliciesCard.tsx', 'web-app/src/components/CollectionsPoliciesPanel.tsx']) {
    const src = read(file);
    assert.match(src, /setDraft\(created\)/, file);
    assert.doesNotMatch(src, /setCollections\(\[\.\.\.collections, created\]\)/, file);
    assert.match(src, /Créer la collection/, file);
    assert.match(src, /!draft\.title\.trim\(\)/, file);
  }
  const mobile = read('frontend/components/CollectionsPoliciesCard.tsx');
  // État d'ouverture séparé pour les éditeurs imbriqués (collection, politique) :
  // ouvrir « Écrire » ne referme plus la section parente.
  assert.match(mobile, /openItem/);
  assert.match(mobile, /'Écrire', true/);
  assert.match(mobile, /'Nommer', true/);
  const fr = JSON.parse(read('frontend/locales/fr.json'));
  assert.match(fr.collections_policies.collections_help, /pas une catégorie/);
});

test('Policy starter is guiding questions only, inserted on demand', () => {
  const lib = loadLib('frontend/utils/collectionsPolicies.ts');
  const starter = lib.policyStarter('returns');
  assert.match(starter, /À compléter/);
  assert.match(starter, /périssables/);
  for (const file of ['frontend/components/CollectionsPoliciesCard.tsx', 'web-app/src/components/CollectionsPoliciesPanel.tsx']) {
    assert.match(read(file), /policyStarter\(key\)/, file);
    assert.match(read(file), /policy_starter_help/, file);
  }
});
