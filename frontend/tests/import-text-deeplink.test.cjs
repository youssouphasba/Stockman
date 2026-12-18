const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repo = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');

// Extrait le bloc de code compris entre deux marqueurs, pour vérifier le
// câblage du lien direct sans confondre avec les autres ouvertures de la fenêtre.
function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Marqueur de début introuvable : ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Marqueur de fin introuvable : ${endMarker}`);
  return source.slice(start, end + endMarker.length);
}

test('Mobile : action=import_text ouvre directement TextImportModal, action=create reste intact', () => {
  const source = read('frontend/app/(tabs)/products.tsx');
  const effect = sliceBetween(source, "// Lien direct (e-mail d'activation", '}, [actionParam, sourceParam]);');

  assert.match(effect, /action !== 'create' && action !== 'import_text'/);
  assert.match(effect, /if \(action === 'import_text'\) \{\s*setShowTextImportModal\(true\);/);
  assert.match(effect, /else \{\s*setShowAddMenu\(true\);/);
  // Une même action déjà traitée ne rouvre pas la fenêtre après fermeture.
  assert.match(effect, /handledActionRef\.current === actionKey/);
  // La fenêtre ouverte est bien celle de l'import texte.
  assert.match(source, /<TextImportModal\s+visible=\{showTextImportModal\}/);
});

test('Web : ?action=import_text ouvre TextImportModal puis le paramètre est retiré de l’URL', () => {
  const source = read('web-app/src/components/Inventory.tsx');
  const effect = sliceBetween(source, "// Lien direct depuis un e-mail d'activation", '}, []);');

  assert.match(effect, /url\.searchParams\.get\('action'\) !== 'import_text'/);
  assert.match(effect, /url\.searchParams\.delete\('action'\)/);
  // Nettoyage sans perdre le chemin, les autres paramètres ni l'ancre de l'onglet.
  assert.match(effect, /window\.history\.replaceState\(window\.history\.state, '', `\$\{url\.pathname\}\$\{url\.search\}\$\{url\.hash\}`\)/);
  assert.match(effect, /setIsTextImportOpen\(true\)/);
  // La fenêtre ouverte est bien celle de l'import texte.
  assert.match(source, /<TextImportModal\s+isOpen=\{isTextImportOpen\}/);
});

test('Web : le lien action=create existant (sessionStorage) n’est pas modifié', () => {
  const source = read('web-app/src/components/Inventory.tsx');
  assert.match(source, /window\.sessionStorage\.getItem\('stockman_inventory_action'\)/);
  assert.match(source, /if \(action !== 'create'\) return;\s*window\.sessionStorage\.removeItem\('stockman_inventory_action'\);\s*setShowCreateMenu\(true\);/);
});
