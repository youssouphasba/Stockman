const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const frontend = path.resolve(__dirname, '..');
const LANGUAGES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'pl', 'ro', 'tr', 'ru', 'ar', 'zh', 'hi', 'wo', 'ff'];
const readLocale = (language) => JSON.parse(fs.readFileSync(path.join(frontend, 'locales', language + '.json'), 'utf8'));
const placeholders = (value) => [...String(value).matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

function sourceFiles(directory) {
  return fs.readdirSync(directory, { recursive: true })
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((file) => path.join(directory, file));
}

test('lot 3 mobile: no hardcoded fr-FR locale outside admin', () => {
  const offenders = [];
  for (const file of sourceFiles(frontend)) {
    const relative = path.relative(frontend, file);
    if (relative.startsWith('locales' + path.sep) || relative.startsWith('tests' + path.sep)) continue;
    if (relative.includes('(admin)') || relative.endsWith(path.join('(tabs)', 'admin.tsx'))) continue;
    if (fs.readFileSync(file, 'utf8').includes("'fr-FR'") || fs.readFileSync(file, 'utf8').includes('"fr-FR"')) {
      offenders.push(relative);
    }
  }
  assert.deepEqual(offenders, []);
});

test('lot 3 mobile: active locale follows the chosen language', () => {
  const helper = fs.readFileSync(path.join(frontend, 'utils', 'activeLocale.ts'), 'utf8');
  assert.match(helper, /export function getActiveLocale/);
  assert.match(helper, /export function setActiveLocale/);
  const service = fs.readFileSync(path.join(frontend, 'services', 'i18n.ts'), 'utf8');
  assert.match(service, /i18n\.on\('languageChanged'/);
});

test('lot 3 mobile: supplier_debt keys exist in all 15 languages with matching variables', () => {
  const french = readLocale('fr').supplier_debt;
  assert.ok(french && Object.keys(french).length >= 50);
  for (const language of LANGUAGES) {
    const dictionary = readLocale(language).supplier_debt;
    assert.ok(dictionary, language + ': supplier_debt missing');
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(french).sort(), language);
    for (const [key, value] of Object.entries(french)) {
      assert.deepEqual(placeholders(dictionary[key]), placeholders(value), language + ': ' + key);
    }
  }
});

test('lot 3 mobile: extracted component namespaces have French and English parity', () => {
  const namespaces = [
    'restaurant_service_settings', 'marketing_settings', 'thermal_printer_settings',
    'customer_accounts_card', 'scale_barcode_settings', 'tap_to_pay_modal',
    'accounting_exports', 'restaurant_z_closure', 'dish_options', 'split_bill',
    'ads_campaigns', 'tap_to_pay_settings', 'wave_connection', 'website_import',
    'staff_pin', 'dish_customization', 'email_tags', 'sync_context',
  ];
  const french = readLocale('fr');
  const english = readLocale('en');
  for (const namespace of namespaces) {
    assert.ok(french[namespace], 'fr: ' + namespace);
    assert.ok(english[namespace], 'en: ' + namespace);
    assert.deepEqual(Object.keys(english[namespace]).sort(), Object.keys(french[namespace]).sort(), namespace);
    for (const [key, value] of Object.entries(french[namespace])) {
      assert.deepEqual(placeholders(english[namespace][key]), placeholders(value), namespace + '.' + key);
    }
  }
});

test('lot 3 mobile: Wolof and Pulaar country names are present', () => {
  const source = fs.readFileSync(path.join(frontend, 'constants', 'countryNames.ts'), 'utf8');
  for (const language of ['wo', 'ff']) {
    const block = source.split('    ' + language + ': {')[1]?.split('\n    },')[0] || '';
    const codes = [...block.matchAll(/^        ([A-Z]{2}):/gm)].map((match) => match[1]);
    assert.ok(codes.length >= 234, language + ': ' + codes.length);
    assert.ok(codes.includes('SN') && codes.includes('FR'), language);
  }
});
