const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const ORDER = [
  'products', 'appearance', 'contact', 'delivery', 'payment', 'domain',
  'collections-policies', 'customer-accounts', 'seo', 'marketing',
];

function stepOrder(source) {
  return [...source.matchAll(/toggleEcommerceStep\('([a-z-]+)'\)/g)].map((match) => match[1]);
}

test('Shop settings keep the familiar order, new sections after the core, mobile and web', () => {
  assert.deepEqual(stepOrder(read('frontend/app/(tabs)/settings.tsx')), ORDER);
  assert.deepEqual(stepOrder(read('web-app/src/components/SettingsWorkspace.tsx')), ORDER);
});

test('Every shop section opens with one discreet line, Marketing with none', () => {
  for (const file of ['frontend/app/(tabs)/settings.tsx', 'web-app/src/components/SettingsWorkspace.tsx']) {
    const source = read(file);
    // Marketing n'a plus de ligne guide : la carte canal se suffit.
    assert.equal((source.match(/guide=\{\{/g) || []).length, ORDER.length - 1, file);
  }
  assert.match(read('frontend/components/EcommerceSettingsStep.tsx'), /Visible :/);
  assert.match(read('web-app/src/components/SettingsWorkspace.tsx'), /Visible :/);
});

test('Closed summaries are short states, SEO empty means Automatique without a 0 counter', () => {
  for (const file of ['frontend/app/(tabs)/settings.tsx', 'web-app/src/components/SettingsWorkspace.tsx']) {
    const source = read(file);
    assert.match(source, /Automatique · rien à faire/, file);
    assert.match(source, /Optionnel · à créer si utile/, file);
    assert.match(source, /Optionnel · vos comptes publicitaires/, file);
    assert.doesNotMatch(source, /Pixels, flux catalogue, paniers abandonnés, conversion/, file);
  }
});

test('Long explanations are folded and save buttons appear only on real changes', () => {
  for (const file of [
    'frontend/components/MarketingSettingsCard.tsx',
    'frontend/components/CustomerAccountsCard.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
    'web-app/src/components/CustomerAccountsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /En savoir plus|Réglages avancés/, file);
    assert.match(source, /Enregistrer les modifications/, file);
  }
  for (const file of [
    'frontend/components/CollectionsPoliciesCard.tsx',
    'web-app/src/components/CollectionsPoliciesPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /Brouillon sans titre/, file);
    assert.match(source, /Vide · à nommer ou supprimer/, file);
    assert.match(source, /À écrire/, file);
    assert.match(source, /Écrire/, file);
    assert.match(source, /Modifier/, file);
    assert.match(source, /Collez ou écrivez votre texte ici/, file);
    assert.match(source, /Aperçu :/, file);
  }
  // A new collection starts hidden and empty, never shown as active.
  for (const file of ['frontend/utils/collectionsPolicies.ts', 'web-app/src/lib/collectionsPolicies.ts']) {
    assert.match(read(file), /enabled: false,\s+template: 'default'/, file);
  }
});
