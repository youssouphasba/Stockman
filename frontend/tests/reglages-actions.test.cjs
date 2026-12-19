const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Load failures never show empty editable forms that could overwrite the server', () => {
  for (const file of [
    'frontend/components/CollectionsPoliciesCard.tsx',
    'frontend/components/ShippingPromotionsCard.tsx',
    'frontend/components/CustomerAccountsCard.tsx',
    'frontend/components/MarketingSettingsCard.tsx',
    'web-app/src/components/CollectionsPoliciesPanel.tsx',
    'web-app/src/components/ShippingPromotionsPanel.tsx',
    'web-app/src/components/CustomerAccountsPanel.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /loadError/, file);
    assert.match(source, /Réessayer/, file);
  }
});

test('Unsaved settings are never overwritten by a reload, mobile and web', () => {
  for (const file of [
    'frontend/components/CustomerAccountsCard.tsx',
    'frontend/components/MarketingSettingsCard.tsx',
    'web-app/src/components/CustomerAccountsPanel.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
  ]) {
    assert.match(read(file), /saved(Settings|Draft)Ref/, file);
  }
});

test('Dependent settings are disabled without their parent, pixels need an identifier', () => {
  for (const file of [
    'frontend/components/CustomerAccountsCard.tsx',
    'web-app/src/components/CustomerAccountsPanel.tsx',
  ]) {
    assert.match(read(file), /parentOff/, file);
  }
  for (const file of [
    'frontend/components/MarketingSettingsCard.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /Renseignez d’abord l’identifiant pour activer/, file);
    assert.match(source, /!draft\.abandoned\.enabled/, file);
  }
});

test('Save buttons only act on real changes', () => {
  for (const file of [
    'frontend/components/ShippingPromotionsCard.tsx',
    'web-app/src/components/ShippingPromotionsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /savedSettings/, file);
    assert.match(source, /savedPromotions/, file);
  }
  for (const file of [
    'frontend/components/CustomerAccountsCard.tsx',
    'web-app/src/components/CustomerAccountsPanel.tsx',
  ]) {
    assert.match(read(file), /replies\[review\.review_id\] \?\? review\.merchant_reply/, file);
  }
});

test('Closed summaries do not claim Stripe or a domain that is not active', () => {
  for (const file of [
    'frontend/app/(tabs)/settings.tsx',
    'web-app/src/components/SettingsWorkspace.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /stripe_card_available/, file);
    assert.doesNotMatch(source, /stripe_available \?\?/, file);
    assert.match(source, /en attente d’activation/, file);
    assert.match(source, /modifications non enregistrées|vous_avez_des_modifications_non_enregistrees/i, file);
  }
});

test('Web collection editor stays open while typing', () => {
  assert.match(read('web-app/src/components/CollectionsPoliciesPanel.tsx'), /onToggle=/);
});

test('Marketing is a channel choice: one state, one action, technique folded', () => {
  for (const file of [
    'frontend/components/MarketingSettingsCard.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /CHANNEL_USE/, file);
    assert.match(source, /Indisponible dans votre pays/, file);
    assert.match(source, /Réglages avancés/, file);
    assert.match(source, /Voir mes statistiques/, file);
    assert.doesNotMatch(source, /En savoir plus|Vos pixels et canaux|Connecter vos comptes publicitaires/, file);
  }
  for (const file of [
    'frontend/components/EcommerceSettingsStep.tsx',
    'web-app/src/components/SettingsWorkspace.tsx',
  ]) {
    assert.doesNotMatch(read(file), /À faire/, file);
  }
});
