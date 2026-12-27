const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const LANGS = ['fr', 'en', 'es', 'de', 'it', 'pt', 'pl', 'ro', 'tr', 'ru', 'ar', 'zh', 'hi', 'wo', 'ff'];

function flatten(node, prefix = '', out = {}) {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [key, value] of Object.entries(node)) {
      flatten(value, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out[prefix] = node;
  }
  return out;
}
const read = (dir, lang) => flatten(JSON.parse(fs.readFileSync(path.join(root, dir, `${lang}.json`), 'utf8')));
const placeholders = (value) =>
  typeof value === 'string' ? [...value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]).sort() : [];

for (const dir of ['frontend/locales', 'web-app/src/locales']) {
  test(`${dir} : aucune clé fr manquante ni variable incohérente dans les 15 langues`, () => {
    const fr = read(dir, 'fr');
    for (const lang of LANGS) {
      const dict = read(dir, lang);
      const missing = Object.keys(fr).filter((key) => !(key in dict));
      assert.deepEqual(missing, [], `${lang} clés manquantes`);
      const badVars = Object.keys(fr).filter(
        (key) => JSON.stringify(placeholders(dict[key])) !== JSON.stringify(placeholders(fr[key])),
      );
      assert.deepEqual(badVars, [], `${lang} variables incohérentes`);
    }
  });
}

test('web-app/src/locales et web-app/public/locales sont synchronisés', () => {
  for (const lang of LANGS) {
    assert.deepEqual(read('web-app/public/locales', lang), read('web-app/src/locales', lang), lang);
  }
});
