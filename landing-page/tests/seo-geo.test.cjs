const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const llms = fs.readFileSync(path.join(root, 'public', 'llms.txt'), 'utf8');
const sitemap = fs.readFileSync(path.join(root, 'public', 'sitemap.xml'), 'utf8');

// Données structurées présentes dans le HTML initial, sans attendre le JavaScript.
const ld = index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
assert.ok(ld, 'JSON-LD absent du HTML initial');
const graph = JSON.parse(ld[1])['@graph'];
const types = graph.map((item) => item['@type']);
assert.deepStrictEqual(types, ['Organization', 'SoftwareApplication', 'FAQPage', 'WebSite']);
const app = graph.find((item) => item['@type'] === 'SoftwareApplication');
assert.ok(app.downloadUrl.some((url) => url.includes('id6760587628')), 'lien App Store absent');
assert.ok(app.downloadUrl.some((url) => url.includes('com.youssouphasba.stockman')), 'lien Play Store absent');
assert.ok(!('aggregateRating' in app), 'aucune note inventée');
assert.ok(!('review' in app), 'aucun avis inventé');

// Bannières stores et repli sans JavaScript.
assert.ok(index.includes('apple-itunes-app'), 'bannière App Store absente');
assert.ok(index.includes('google-play-app'), 'bannière Google Play absente');
assert.ok(index.includes('<noscript>'), 'repli sans JavaScript absent');

// llms.txt : faits vérifiables, frontière public/gestion, aucun canal promis à tort.
assert.ok(llms.startsWith('# Stockman Pro'));
assert.ok(llms.includes('Essai gratuit sans carte bancaire'));
assert.ok(llms.includes('ne sont pas publics'));
assert.ok(llms.includes('Google Shopping n\'est pas disponible'));
assert.ok(!/avis client|témoignage|utilisateurs satisfaits/i.test(llms), 'aucun avis inventé');

// Sitemap à jour, pages publiques seulement.
assert.ok(!sitemap.includes('2026-04-17'), 'lastmod périmé');
assert.ok(!sitemap.includes('/admin-leads'), 'page admin dans le sitemap');
assert.ok(!sitemap.includes('/invite/'), 'invitation dans le sitemap');

const fr = fs.readFileSync(path.join(root, 'public', 'locales', 'fr.json'), 'utf8');
assert.ok(!fr.includes('Stockman SAS'), 'mention SAS interdite');
assert.ok(fr.includes('entreprise individuelle Youssoupha Saer Ba'), 'entreprise individuelle absente des mentions');
assert.ok(llms.includes('entreprise individuelle Youssoupha Saer Ba'), 'entreprise individuelle absente du llms.txt');
const org = graph.find((item) => item['@type'] === 'Organization');
assert.strictEqual(org.legalName, 'Youssoupha Saer Ba');
assert.strictEqual(org.taxID, '102 141 876');

// Titre d'accueil : « vente » plutôt que « caisse » en texte visible.
assert.ok(index.includes('<title>Stockman - Maîtrisez votre commerce, stock, ventes et boutique</title>'));
assert.ok(!index.includes('caisse POS'), 'caisse POS encore dans le HTML initial');

// FAQPage = questions réellement visibles sur l'accueil (faq.q1/q2).
const faq = graph.find((item) => item['@type'] === 'FAQPage');
assert.strictEqual(faq.mainEntity.length, 2);
assert.ok(index.includes('Est-ce que ça marche sans internet ?'));

// Prérendu : chaque URL du sitemap a sa page statique et sa rewrite Vercel,
// les routes privées sont en noindex et hors sitemap.
const prerender = fs.readFileSync(path.join(root, 'scripts', 'prerender-seo.mjs'), 'utf8');
const vercel = fs.readFileSync(path.join(root, 'vercel.json'), 'utf8');
const sitemapPaths = [...sitemap.matchAll(/<loc>https:\/\/stockman\.pro([^<]*)<\/loc>/g)]
  .map((match) => match[1] || '/');
assert.strictEqual(sitemapPaths.length, 25);
for (const routePath of sitemapPaths) {
  if (routePath === '/') continue;
  assert.ok(
    prerender.includes(`path: '${routePath}'`) ||
      prerender.includes(`'${routePath.slice(1)}'`) ||
      prerender.includes(routePath.split('/').pop()),
    `route ${routePath} absente du prérendu`,
  );
  assert.ok(vercel.includes(`"source": "${routePath}"`), `rewrite ${routePath} absente`);
  assert.ok(vercel.includes(`"destination": "${routePath}/index.html"`), `destination ${routePath} absente`);
}
for (const privatePath of ['/admin-leads', '/invite/supplier', '/delete-account']) {
  assert.ok(prerender.includes(`path: '${privatePath}'`), `${privatePath} sans shell noindex`);
  assert.ok(!sitemap.includes(privatePath), `${privatePath} dans le sitemap`);
}
assert.ok(prerender.includes("robots: 'noindex, nofollow'"), 'noindex privé absent du prérendu');

// Page Sénégal : indexable, dans le sitemap, lien réservé au Sénégal.
assert.ok(sitemap.includes('/logiciel-de-caisse-senegal'), 'page Sénégal absente du sitemap');
assert.ok(llms.includes('/logiciel-de-caisse-senegal'), 'page Sénégal absente du llms.txt');
assert.ok(prerender.includes("path: '/logiciel-de-caisse-senegal'"), 'page Sénégal absente du prérendu');
const chrome = fs.readFileSync(path.join(root, 'src', 'components', 'SiteChrome.tsx'), 'utf8');
assert.ok(chrome.includes("=== 'SN'"), 'lien Sénégal non réservé au Sénégal');
assert.ok(chrome.includes('detectBrowserCountryCode'), 'détection pays existante non réutilisée');

console.log('seo-geo: OK');
