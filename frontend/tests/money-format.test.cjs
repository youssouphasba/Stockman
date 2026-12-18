const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '');

function load(file, stubs = {}) {
  const exports = {};
  const compiled = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => stubs[name] || {},
  });
  return exports;
}

// Régression du 18 décembre 2026 : commande de 1 200 € + 4,90 € de livraison
// affichée « 1 205 € » au lieu de « 1 204,90 € » (arrondi à l'euro).
test('Order amounts keep their exact cents, mobile and web', () => {
  const mobile = load('frontend/utils/format.ts', {
    './orderPayment': { formatMinorAmount: () => '' },
  });
  assert.equal(mobile.formatCurrency(1204.90, 'EUR'), '1 204,90 €');
  assert.equal(mobile.formatCurrency(4.90, 'EUR'), '4,90 €');
  assert.equal(mobile.formatCurrency(1200, 'EUR'), '1 200 €');
  assert.equal(mobile.formatCurrency(1500, 'XOF'), '1 500 FCFA');
  assert.equal(mobile.formatNumber(1204.90), '1 204,90');

  const web = load('web-app/src/lib/moneyFormat.ts');
  assert.equal(web.formatMoneyExact(1204.90, 'EUR', 'fr-FR'), '1 204,90 €');
  assert.equal(web.formatMoneyExact(4.90, 'EUR', 'fr-FR'), '4,90 €');
  assert.equal(web.formatMoneyExact(1200, 'EUR', 'fr-FR'), '1 200 €');
  assert.match(web.formatMoneyExact(1500, 'XOF', 'fr-FR'), /^1 500/);
  assert.doesNotMatch(web.formatMoneyExact(1500, 'XOF', 'fr-FR'), /,/);
});

test('Order screens format through the exact formatters', () => {
  assert.match(read('web-app/src/hooks/useDateFormatter.ts'), /formatMoneyExact\(amount, currency\)/);
  assert.doesNotMatch(read('web-app/src/hooks/useDateFormatter.ts'), /maximumFractionDigits: 0/);
  assert.doesNotMatch(read('frontend/utils/format.ts').split('getCurrencySymbol')[0], /maximumFractionDigits: 0/);
});
