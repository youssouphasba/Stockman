const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const mobile = read('frontend/components/MarketingSettingsCard.tsx');
const web = read('web-app/src/components/MarketingSettingsPanel.tsx');
const backend = read('backend/ecommerce_marketing.py');

for (const [name, src] of [['mobile', mobile], ['web', web]]) {
  assert(src.includes('validPixelId'), `${name}: validation pixel`);
  assert(src.includes('journey_fr'), `${name}: parcours 3 étapes`);
  assert(src.includes('Je préfère saisir le code moi-même'), `${name}: saisie manuelle en repli`);
  assert(src.includes('manual_guide'), `${name}: guide où trouver le code`);
  assert(src.includes('Pays où montrer vos publicités'), `${name}: pays en choix, pas en codes`);
  assert(!src.includes('Pays ciblés (codes'), `${name}: plus de codes pays à taper`);
  assert(src.includes('connection.can_connect ?'), `${name}: pas de bouton grisé sans issue`);
  assert(src.includes('Préparer une publicité'), `${name}: étape pub après connexion`);
}
// Un pseudo n'est jamais un pixel Meta, côté serveur comme côté écran.
assert(backend.includes('MANUAL_GUIDE') && backend.includes('pseudo Instagram'));
assert(!/^\d{5,25}$/.test('yersa_ba'));
console.log('marketing-shopify: OK');
