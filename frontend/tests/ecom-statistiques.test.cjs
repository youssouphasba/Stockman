const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('E-com statistics live in E-com, not in marketing settings, mobile and web', () => {
  for (const file of [
    'frontend/components/MarketingSettingsCard.tsx',
    'web-app/src/components/MarketingSettingsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /Voir mes statistiques/, file);
    assert.doesNotMatch(source, /Suivi de la boutique/, file);
    assert.doesNotMatch(source, /Chiffre des commandes/, file);
  }
  assert.match(read('frontend/components/MarketingSettingsCard.tsx'), /view: 'stats'/);
  assert.match(read('web-app/src/components/MarketingSettingsPanel.tsx'), /ecommerce:open-stats/);
  assert.match(read('web-app/src/components/Sidebar.tsx'), /EcommerceStatsPanel/);
});

test('Statistics are organised in sections with period choice, mobile and web', () => {
  for (const file of [
    'frontend/components/EcommerceOverview.tsx',
    'web-app/src/components/EcommerceStatsPanel.tsx',
  ]) {
    const source = read(file);
    for (const section of ['Vue d’ensemble', 'À traiter', 'Trafic', 'Produits', 'Clients et sources']) {
      assert.match(source, new RegExp(section.replace(/[’]/g, '.')), `${file} ${section}`);
    }
    assert.match(source, /\[7, 30, 90\]/, file);
    assert.match(source, /getStats\(days\)/, file);
    assert.match(source, /getMarketingAnalytics\(days\)/, file);
  }
});

test('Order total and average basket share the same base; delivered revenue is labelled apart', () => {
  for (const file of [
    'frontend/components/EcommerceOverview.tsx',
    'web-app/src/components/EcommerceStatsPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /Chiffre des commandes/, file);
    assert.match(source, /ordered_amount_30d/, file);
    assert.match(source, /Panier moyen/, file);
    assert.match(source, /average_order_30d/, file);
    assert.match(source, /CA livré/, file);
    assert.match(source, /revenue_30d/, file);
    assert.match(source, /hors annulées et refusées/, file);
    assert.doesNotMatch(source, /CA E-com/, file);
  }
  // Backend : même base commandée pour le total et le panier moyen.
  const server = read('backend/server.py');
  assert.match(server, /"ordered_amount_30d": flow\["ordered"\]\["amount"\]/);
  assert.match(server, /"average_order_30d": round\(flow\["ordered"\]\["amount"\] \/ kept_orders_30d/);
});

test('Backend statistics accept the chosen period and expose real funnel fields', () => {
  const server = read('backend/server.py');
  assert.match(server, /async def get_ecommerce_stats\(days: int = Query\(30/);
  assert.match(server, /"period_days": days/);
  for (const field of ['product_views_period', 'checkout_started_period',
    'abandoned_carts_open_period', 'reviews_pending']) {
    assert.match(server, new RegExp(`"${field}":`), field);
  }
  for (const file of ['frontend/services/api.ts', 'web-app/src/services/api.ts']) {
    assert.match(read(file), /getStats: \(days = 30\)/, file);
    assert.match(read(file), /ecommerce\/stats\?days=\$\{days\}/, file);
  }
});

test('Action rows lead to orders or settings, empty states are honest', () => {
  const mobile = read('frontend/components/EcommerceOverview.tsx');
  assert.match(mobile, /Commandes en attente/);
  assert.match(mobile, /onOpenOrders/);
  assert.match(mobile, /Aucun produit commandé sur la période/);
  const web = read('web-app/src/components/EcommerceStatsPanel.tsx');
  assert.match(web, /onOpenOrders/);
  assert.match(web, /onOpenSettings/);
  assert.match(web, /Aucun produit commandé sur la période/);
});
