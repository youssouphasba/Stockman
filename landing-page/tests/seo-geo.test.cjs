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
assert.deepStrictEqual(types, ['Organization', 'SoftwareApplication', 'WebSite']);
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

console.log('seo-geo: OK');
