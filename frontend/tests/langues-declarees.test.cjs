const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Langues réellement traduites, déclarées au système (iOS et Android).
// wo et ff restent chargées dans l'app mais majoritairement en français :
// elles ne sont pas déclarées tant que leur traduction n'est pas réelle.
const DECLARED = ['fr', 'en', 'es', 'de', 'it', 'pl', 'ro', 'pt', 'tr', 'ar', 'ru', 'zh', 'hi'];
const NOT_DECLARED = ['wo', 'ff'];

test('app.json declares the 13 translated languages to iOS and Android', () => {
  const app = JSON.parse(read('frontend/app.json')).expo;

  const plugin = app.plugins.find(
    (entry) => entry === 'expo-localization' || entry[0] === 'expo-localization',
  );
  assert.ok(Array.isArray(plugin), 'expo-localization plugin must carry supportedLocales');
  assert.deepEqual(plugin[1].supportedLocales, DECLARED);

  assert.deepEqual(app.ios.infoPlist.CFBundleLocalizations, DECLARED);
});

test('declared languages match i18n resources, wolof and peul excluded', () => {
  const i18n = read('frontend/services/i18n.ts');
  const resourcesBlock = i18n.match(/const resources = \{([\s\S]*?)\n\};/);
  assert.ok(resourcesBlock, 'resources block not found in i18n.ts');
  const loaded = [...resourcesBlock[1].matchAll(/^\s+([a-z]{2}): \{ translation:/gm)].map(
    (match) => match[1],
  );

  for (const lang of DECLARED) {
    assert.ok(loaded.includes(lang), `${lang} declared but not loaded by i18n`);
  }
  for (const lang of NOT_DECLARED) {
    assert.ok(loaded.includes(lang), `${lang} should stay loaded in the app`);
    assert.ok(!DECLARED.includes(lang), `${lang} must not be declared yet`);
  }
  assert.deepEqual(
    [...loaded].sort(),
    [...DECLARED, ...NOT_DECLARED].sort(),
    'a language was added or removed in i18n: update the declaration deliberately',
  );
});
