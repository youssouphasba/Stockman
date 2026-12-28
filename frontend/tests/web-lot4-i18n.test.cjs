const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const LANGUAGES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'pl', 'ro', 'tr', 'ru', 'ar', 'zh', 'hi', 'wo', 'ff'];
// Hors périmètre lot 4 : admin, storefront, academy, métadonnées SEO statiques.
const EXCLUDED = [
  'web-app/src/components/AdminDashboard.tsx',
  'web-app/src/components/admin/',
  'web-app/src/storefront/',
  'web-app/src/app/shop/',
  'web-app/src/app/academy/',
  'web-app/src/app/certificat/',
  'web-app/src/components/Academy',
  'web-app/src/app/layout.tsx',
  'web-app/src/app/page.tsx',
  'web-app/src/app/pricing/page.tsx',
  'web-app/src/app/privacy/layout.tsx',
  'web-app/src/app/terms/layout.tsx',
  'web-app/src/app/preview/page.tsx',
  'web-app/src/app/features/page.tsx',
];

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { recursive: true })
    .filter((f) => /\.(tsx?)$/.test(f))
    .map((f) => path.join(dir, f).replace(/\\/g, '/'));
}
const scopeFiles = walk('web-app/src').filter((f) => !EXCLUDED.some((x) => f.startsWith(x)));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lookup = (dict, key) => key.split('.').reduce((node, part) => node?.[part], dict);
const placeholders = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

test('Lot 4 web : aucun fr-FR en dur hors admin/storefront/academy/métadonnées', () => {
  const offenders = [];
  for (const file of scopeFiles) {
    read(file).split('\n').forEach((line, i) => {
      if (/['"]fr-FR['"]/.test(line) && !line.trim().startsWith('//')) offenders.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('Lot 4 web : pages légales dans la langue active', () => {
  assert.match(read('web-app/src/app/privacy/page.tsx'), /legal\.getPrivacy\(lang\)/);
  assert.match(read('web-app/src/app/terms/page.tsx'), /legal\.getCGU\(lang\)/);
  assert.doesNotMatch(read('web-app/src/app/privacy/page.tsx'), /getPrivacy\('fr'\)/);
  assert.doesNotMatch(read('web-app/src/app/terms/page.tsx'), /getCGU\('fr'\)/);
});

test('Lot 4 web : clés trWeb présentes en français (src + public), placeholders cohérents', () => {
  const dictionaries = {};
  for (const base of ['web-app/src/locales', 'web-app/public/locales']) {
    for (const lang of LANGUAGES) {
      dictionaries[`${base}/${lang}`] = {
        ...JSON.parse(read(`${base}/${lang}.json`)),
        ...JSON.parse(read(`${base}/web-text/${lang}.json`)),
        ...JSON.parse(read(`${base}/guide/${lang}.json`)),
      };
    }
  }
  const keys = new Set();
  for (const file of scopeFiles) {
    for (const m of read(file).matchAll(/trWeb\('([a-z0-9_.]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 3000, `clés trWeb trouvées : ${keys.size}`);
  const missing = [];
  const badPlaceholders = [];
  for (const key of keys) {
    const frSrc = lookup(dictionaries['web-app/src/locales/fr'], key);
    const frPub = lookup(dictionaries['web-app/public/locales/fr'], key);
    if (typeof frSrc !== 'string' || typeof frPub !== 'string') missing.push(key);
    for (const lang of LANGUAGES.slice(1)) {
      for (const base of ['web-app/src/locales', 'web-app/public/locales']) {
        const value = lookup(dictionaries[`${base}/${lang}`], key);
        if (typeof value === 'string' && typeof frSrc === 'string' &&
            JSON.stringify(placeholders(value)) !== JSON.stringify(placeholders(frSrc))) {
          badPlaceholders.push(`${base}/${lang}:${key}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(badPlaceholders, []);
});
