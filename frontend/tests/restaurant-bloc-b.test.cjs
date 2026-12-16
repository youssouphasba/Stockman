const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadShared() {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'restaurant.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(() => ({}), module, module.exports);
  return module.exports;
}
const shared = loadShared();

test('Critère 7 : plat à la commande vendable sans recette ni stock', () => {
  assert.equal(shared.isDishSellableWithoutRecipe({ is_menu_item: true, production_mode: 'on_demand', quantity: 0 }), true);
  assert.equal(shared.isDishSellableWithoutRecipe({ is_menu_item: true, production_mode: 'made_to_order', quantity: 0 }), true);
});

test('Critère 8 : un ingrédient n’est jamais vendable en caisse', () => {
  assert.equal(shared.isDishSellableWithoutRecipe({ is_menu_item: false, production_mode: 'on_demand', quantity: 50 }), false);
});

test('Critère 5 : plat épuisé (86) bloqué et listé, ingrédient épuisé ignoré', () => {
  const dishes = [
    { name: 'Yassa poulet', is_menu_item: true, is_sold_out: true },
    { name: 'Thiéboudienne', is_menu_item: true, is_sold_out: false },
    { name: 'Oignon', is_menu_item: false, is_sold_out: true },
  ];
  assert.deepEqual(shared.soldOutDishes(dishes).map((d) => d.name), ['Yassa poulet']);
  assert.equal(shared.isDishSellableWithoutRecipe(dishes[0]), false);
});

test('Salle : Libérer/Nettoyer interdits avec commande non payée', () => {
  assert.equal(shared.canReleaseTable({ status: 'bill_requested', current_sale_id: 's1', current_amount: 7500 }), false);
  assert.equal(shared.canReleaseTable({ status: 'occupied', current_amount: 7500 }), false);
  assert.equal(shared.canReleaseTable({ status: 'cleaning', current_sale_id: null, current_amount: 0 }), true);
  assert.equal(shared.canReleaseTable({ status: 'free' }), true);
});

test('Critère 2 : addition réelle avec suppléments, remise et frais', () => {
  const bill = shared.computeBillBreakdown({
    covers: 4,
    total_amount: 13500,
    discount_amount: 500,
    service_charge_amount: 1000,
    items: [
      { product_name: 'Yassa poulet', quantity: 2, selling_price: 3500, selected_modifiers: [{ option_name: 'Extra poulet', price_delta: 1000 }] },
      { product_name: 'Jus bissap', quantity: 4, selling_price: 1000 },
      { product_name: 'Plat annulé', quantity: 1, selling_price: 9000, voided: true },
    ],
  });
  assert.equal(bill.subtotal, 11000);
  assert.equal(bill.modifiersTotal, 2000);
  assert.equal(bill.discount, 500);
  assert.equal(bill.serviceCharge, 1000);
  assert.equal(bill.total, 13500);
  assert.equal(bill.covers, 4);
  assert.equal(bill.lines[0].modifiers[0].label, 'Extra poulet');
  assert.equal(bill.lines[2].lineTotal, 0);
});

test('Addition sans total serveur : total recalculé', () => {
  const bill = shared.computeBillBreakdown({
    items: [{ product_name: 'Dibi', quantity: 1, selling_price: 5000 }],
    tip_amount: 500,
  });
  assert.equal(bill.total, 5500);
});
