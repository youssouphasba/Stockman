const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const gestion = read('frontend/app/(tabs)/restaurant.tsx');

test('Gestion: aucun raccourci vers les onglets du bas (service)', () => {
  for (const route of ["'/pos'", "'/tables'", "'/reservations'", "'/kitchen'"]) {
    assert.ok(!gestion.includes(route), `Gestion ne doit pas répéter ${route}, déjà dans la barre du bas`);
  }
});

test('Gestion: Carte seulement en mode table, seul mode sans onglet Carte', () => {
  assert.match(gestion, /canStock && serviceMode === 'table'/);
  assert.match(gestion, /'\/products'/);
});

test('Gestion: pilotage, équipe et réglages regroupés', () => {
  for (const label of [
    'Aujourd’hui',
    'Clôture du service (Z)',
    'Clients & Ardoises',
    'Équipe & codes PIN',
    'Établissement',
    'Mode de service',
    'Réglages du service',
    'Paramètres de l’établissement',
    'Abonnement',
  ]) {
    assert.ok(gestion.includes(label), label);
  }
  // Chiffres du jour réels, pas de cartes de navigation déguisées.
  for (const field of ['today_revenue', 'today_covers', 'avg_per_cover', 'food_cost_percent', 'top_dishes']) {
    assert.ok(gestion.includes(field), field);
  }
});

test('Guide Gestion aligné sur le nouvel écran (fr + en)', () => {
  assert.match(read('frontend/locales/fr.json'), /Pilotage sans doublon/);
  assert.match(read('frontend/locales/en.json'), /Steering, no duplicates/);
});
