const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = (file) => JSON.parse(read(file));
const LANGS = ['fr', 'en', 'es', 'de', 'it', 'pt', 'pl', 'ro', 'tr', 'ru', 'ar', 'zh', 'hi', 'wo', 'ff'];
const DECLARED = LANGS.slice(0, 13);

function flatten(node, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(node || {})) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') flatten(value, full, out);
    else out[full] = value;
  }
  return out;
}
const vars = (text) => [...String(text).matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();

function namespaceKeys(folder, lang, namespaces) {
  const dict = readJson(`${folder}/${lang}.json`);
  const picked = {};
  for (const ns of namespaces) {
    assert.ok(dict[ns], `${folder}/${lang}.json missing namespace ${ns}`);
    Object.assign(picked, flatten({ [ns]: dict[ns] }));
  }
  return picked;
}

test('storefront/academy/shared parity across 15 web languages, src and public in sync', () => {
  const frSrc = namespaceKeys('web-app/src/locales', 'fr', ['storefront', 'academy', 'shared']);
  assert.ok(Object.keys(frSrc).length > 800, 'expected the lot 5-7 namespaces to be populated');
  for (const lang of LANGS) {
    const src = namespaceKeys('web-app/src/locales', lang, ['storefront', 'academy', 'shared']);
    const pub = namespaceKeys('web-app/public/locales', lang, ['storefront', 'academy', 'shared']);
    assert.deepEqual(Object.keys(src).sort(), Object.keys(frSrc).sort(), `${lang} src key parity`);
    assert.deepEqual(pub, src, `${lang} public locales must mirror src for lot 5-7 namespaces`);
    for (const [key, value] of Object.entries(src)) {
      assert.equal(typeof value, 'string', `${lang} ${key} must be a string`);
      assert.ok(!value.includes('�'), `${lang} ${key} contains replacement character`);
      assert.deepEqual(vars(value), vars(frSrc[key]), `${lang} ${key} interpolation must match fr`);
    }
  }
  // wo/ff are translated (MT + glossary, native review pending): they must
  // no longer mirror fr, apart from brands/codes kept identical.
  for (const lang of ['wo', 'ff']) {
    const copy = namespaceKeys('web-app/src/locales', lang, ['storefront', 'academy', 'shared']);
    const identical = Object.keys(frSrc).filter((key) => copy[key] === frSrc[key]);
    assert.ok(
      identical.length < Object.keys(frSrc).length * 0.05,
      `${lang} still mirrors fr for ${identical.length} lot 5-7 keys`,
    );
  }
});

test('shared namespace parity across 15 mobile languages', () => {
  const fr = namespaceKeys('frontend/locales', 'fr', ['shared']);
  for (const lang of LANGS) {
    const dict = namespaceKeys('frontend/locales', lang, ['shared']);
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(fr).sort(), `${lang} mobile shared parity`);
    for (const [key, value] of Object.entries(dict)) {
      assert.deepEqual(vars(value), vars(fr[key]), `${lang} ${key} interpolation`);
    }
  }
});

test('every sf/ac/serverText/shared key used in code exists in fr dictionary', () => {
  const fr = namespaceKeys('web-app/src/locales', 'fr', ['storefront', 'academy', 'shared']);
  const used = new Set();
  const scan = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const text = read(path.join(dir, entry));
      for (const m of text.matchAll(/\bsf\('([^']+)'/g)) used.add(`storefront.${m[1]}`);
      for (const m of text.matchAll(/\bac\('([^']+)'/g)) used.add(`academy.${m[1]}`);
      for (const m of text.matchAll(/'((?:storefront|academy|shared)\.[a-z0-9_.]+)'/g)) used.add(m[1]);
      assert.ok(!/defaultValue\s*:/.test(text) || !/(sf|ac)\(/.test(text),
        `${entry} must not rely on a French defaultValue for lot 5-7 keys`);
    }
  };
  scan('web-app/src/storefront');
  scan('web-app/src/components');
  scan('web-app/src/app/shop');
  scan('web-app/src/app/academy');
  scan('web-app/src/app/certificat');
  scan('shared');
  const missing = [...used].filter((key) => !(key in fr) && !(`${key}_one` in fr));
  assert.deepEqual(missing.sort(), []);
});

test('no hard-coded fr-FR/fr_FR left in storefront, academy or shared', () => {
  const offenders = [];
  const scan = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const file = path.join(dir, entry);
      if (file.endsWith('serverI18n.ts')) continue; // OpenGraph locale table, by design
      const text = read(file);
      if (/'fr-FR'|"fr-FR"|'fr_FR'|"fr_FR"/.test(text)) offenders.push(file);
    }
  };
  scan('web-app/src/storefront');
  scan('shared');
  for (const file of [
    'web-app/src/components/AcademyPortal.tsx',
    'web-app/src/components/AcademyLessonPlayer.tsx',
    'web-app/src/app/academy/page.tsx',
    'web-app/src/app/certificat/[code]/page.tsx',
    'web-app/src/app/shop/[slug]/StorefrontClient.tsx',
  ]) {
    if (/'fr-FR'|"fr-FR"|'fr_FR'|"fr_FR"/.test(read(file))) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('serverI18n values stay in sync with the dictionaries', () => {
  const source = read('web-app/src/storefront/serverI18n.ts');
  const entries = [...source.matchAll(/"((?:storefront|academy)\.[a-z0-9_.]+)":\s*"((?:[^"\\]|\\.)*)"/g)];
  assert.ok(entries.length >= 31 * 13, 'server dictionary should cover 13 languages');
  // Group by key in file order: languages appear fr,en,es,de,it,pt,pl,ro,tr,ru,ar,zh,hi per block.
  const byKey = new Map();
  for (const [, key, raw] of entries) {
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(JSON.parse(`"${raw}"`));
  }
  for (const [key, values] of byKey) {
    assert.equal(values.length, 13, `${key} must exist for the 13 server languages`);
    DECLARED.forEach((lang, index) => {
      const dict = namespaceKeys('web-app/src/locales', lang, ['storefront', 'academy']);
      assert.equal(values[index], dict[key], `${lang} ${key} server/dictionary drift`);
    });
  }
});

test('app.json ios.locales covers declared languages only, wo/ff excluded', () => {
  const app = readJson('frontend/app.json').expo;
  assert.deepEqual(Object.keys(app.ios.locales).sort(), [...DECLARED].sort());
  assert.ok(!('wo' in app.ios.locales) && !('ff' in app.ios.locales));
  const permissionKeys = Object.keys(app.ios.locales.fr).sort();
  assert.ok(permissionKeys.includes('NSCameraUsageDescription'));
  for (const lang of DECLARED) {
    assert.deepEqual(Object.keys(app.ios.locales[lang]).sort(), permissionKeys, `${lang} permission keys`);
    for (const value of Object.values(app.ios.locales[lang])) assert.ok(value.length > 20);
  }
});

test('fastlane changelogs exist for declared languages', () => {
  const locales = ['fr-FR', 'en-US', 'es-ES', 'de-DE', 'it-IT', 'pt-PT', 'pl-PL', 'ro', 'tr-TR', 'ru-RU', 'ar', 'zh-CN', 'hi-IN'];
  for (const locale of locales) {
    for (const name of ['default.txt', '28.txt']) {
      const text = read(`frontend/fastlane/metadata/android/${locale}/changelogs/${name}`);
      assert.ok(text.trim().length > 20, `${locale}/${name} changelog too short`);
      assert.ok(!text.includes('�'));
    }
  }
});

test('RTL hooks are wired on mobile and storefront/academy roots', () => {
  assert.match(read('frontend/services/i18n.ts'), /I18nManager/);
  assert.match(read('frontend/services/i18n.ts'), /forceRTL/);
  assert.match(read('web-app/src/storefront/ThemeStorefront.tsx'), /dir=\{isRtlLanguage/);
  assert.match(read('web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /dir=\{isRtlLanguage/);
  assert.match(read('web-app/src/components/AcademyPortal.tsx'), /dir=\{isRtlLanguage/);
  assert.match(read('web-app/src/app/certificat/[code]/page.tsx'), /dir=\{isRtlLanguage/);
});
