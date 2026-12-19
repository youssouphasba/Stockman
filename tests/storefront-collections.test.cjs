const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

// Collections et politiques de la vitrine : lecture défensive du payload public, adresses,
// métadonnées serveur et plan du site, importés tels quels depuis le code web.
const root = path.resolve(__dirname, '..');
const storefront = path.join(root, 'web-app/src/storefront');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const load = (name) => import(pathToFileURL(path.join(storefront, name)).href);

// Module serveur chargé sans Next : imports retirés, dépendances injectées.
function loadModule(file, sandbox) {
    const source = read(file)
        .replace(/^import[\s\S]*?;$/gm, '')
        .replace(/^export \{[^}]*\}(?: from '[^']*')?;$/gm, '')
        .replace(/^export (async function|function|const|let)/gm, '$1');
    const js = stripTypeScriptTypes(source);
    const names = [...source.matchAll(/^(?:async function|function|const|let) ([A-Za-z0-9_]+)/gm)].map((match) => match[1]);
    vm.runInNewContext(`${js}\n;Object.assign(exports, { ${names.join(', ')} });`, sandbox);
    return sandbox.exports;
}

async function loadServer() {
    const collections = await load('collections.ts');
    const sandbox = {
        exports: {}, console, URL, Intl, process,
        headers: async () => new Map(),
        shopSlugFromSubdomain: () => null,
        findPolicy: collections.findPolicy,
        isCollectionSlug: collections.isCollectionSlug,
        publicCollections: collections.publicCollections,
        fetch: async () => { throw new Error('no network in test'); },
    };
    return loadModule('web-app/src/storefront/server.ts', sandbox);
}

const site = {
    slug: 'ma-boutique', name: 'Ma Boutique', currency: 'EUR',
    base_url: 'https://www.ma-boutique.fr', logo_url: 'https://www.ma-boutique.fr/logo.png',
    collections: [
        { id: 'c1', title: 'Sacs en cuir', slug: 'sacs-en-cuir', description: 'Nos sacs.', image_url: '/img/sacs.jpg', seo_title: 'Sacs en cuir à Creil', seo_description: 'Sacs en cuir véritable.', product_count: 2, template: 'grid' },
        { id: 'c2', title: 'Doublon', slug: 'sacs-en-cuir' },
        { id: 'c3', title: 'Adresse invalide', slug: 'Pas Valide!' },
        { id: 'c4', slug: 'sans-titre' },
        'pas un objet',
    ],
    policies: [
        { key: 'livraison', title: 'Livraison', body: 'Expédition sous 48 h.\n\n- Point relais\n- Domicile', updated_at: '2026-12-01T10:00:00Z' },
        { key: 'retours', title: 'Retours', body: '   ' },
        { key: 'livraison', title: 'Doublon', body: 'Texte.' },
    ],
};

test('collections et politiques publiques : valides seulement, sans doublon, anciennes boutiques vides', async () => {
    const { publicCollections, publicPolicies, findPolicy } = await load('collections.ts');
    assert.deepEqual(publicCollections(site).map((item) => item.slug), ['sacs-en-cuir']);
    assert.equal(publicCollections(site)[0].product_count, 2);
    assert.deepEqual(publicPolicies(site).map((item) => item.key), ['livraison']);
    assert.equal(findPolicy(site, 'livraison').title, 'Livraison');
    assert.equal(findPolicy(site, 'retours'), null);
    // Ancienne boutique : champs absents ou types inattendus, aucune erreur.
    assert.deepEqual(publicCollections({}), []);
    assert.deepEqual(publicCollections(null), []);
    assert.deepEqual(publicCollections({ collections: 'oui' }), []);
    assert.deepEqual(publicPolicies(undefined), []);
    assert.deepEqual(publicPolicies({ policies: [{ key: 'x', title: 'X' }] }), []);
});

test('adresses collection et politique : /shop/ sur Stockman, racine sur domaine, rien en aperçu', async () => {
    const { collectionLinks, policyLinks, collectionHref, policyHref } = await load('collections.ts');
    assert.equal(collectionHref('/shop/ma-boutique', 'ma-boutique', 'sacs-en-cuir'), '/shop/ma-boutique/collections/sacs-en-cuir');
    assert.equal(collectionHref('/', 'ma-boutique', 'sacs-en-cuir'), '/collections/sacs-en-cuir');
    assert.equal(policyHref('/shop/ma-boutique/produit/p1', 'ma-boutique', 'livraison'), '/shop/ma-boutique/politiques/livraison');
    assert.equal(policyHref('/', 'ma-boutique', 'livraison'), '/politiques/livraison');
    assert.deepEqual(collectionLinks('/', 'ma-boutique', site), [{ label: 'Sacs en cuir', href: '/collections/sacs-en-cuir' }]);
    assert.deepEqual(policyLinks('/', 'ma-boutique', site, true), []);
    assert.deepEqual(collectionLinks('/', 'ma-boutique', {}, false), []);
});

const collectionPayload = {
    site,
    collection: site.collections[0],
    products: [
        { product_id: 'p1', name: 'Sac bandoulière', selling_price: 49.9, quantity: 3, category: 'Sacs', image: '/img/p1.jpg', available: true },
        { product_id: 'p2', name: 'Sac cabas', selling_price: 79, quantity: 0, category: 'Sacs', image: null, available: false },
    ],
    total: 2, offset: 0, limit: 48,
};

test('métadonnées collection : SEO du commerçant, canonical domaine, OpenGraph, page suivante', async () => {
    const server = await loadServer();
    const payload = server.normalizeCollectionPayload(collectionPayload);
    const meta = server.collectionMetadata(payload, 'https://app.stockman.pro');
    assert.equal(meta.title.absolute, 'Sacs en cuir à Creil');
    assert.equal(meta.description, 'Sacs en cuir véritable.');
    assert.equal(meta.alternates.canonical, 'https://www.ma-boutique.fr/collections/sacs-en-cuir');
    assert.equal(meta.openGraph.url, 'https://www.ma-boutique.fr/collections/sacs-en-cuir');
    assert.equal(meta.openGraph.siteName, 'Ma Boutique');
    assert.equal(meta.openGraph.images[0].url, 'https://app.stockman.pro/img/sacs.jpg');
    assert.equal(meta.robots.googleBot['max-image-preview'], 'large');
    const page2 = server.collectionMetadata(payload, 'https://app.stockman.pro', 2);
    assert.equal(page2.alternates.canonical, 'https://www.ma-boutique.fr/collections/sacs-en-cuir?page=2');
});

test('données structurées collection : CollectionPage et ItemList avec prix et disponibilité', async () => {
    const server = await loadServer();
    const data = JSON.parse(server.collectionJsonLd(server.normalizeCollectionPayload(collectionPayload), 'https://app.stockman.pro'));
    assert.equal(data['@type'], 'CollectionPage');
    assert.equal(data.url, 'https://www.ma-boutique.fr/collections/sacs-en-cuir');
    assert.equal(data.mainEntity['@type'], 'ItemList');
    assert.equal(data.mainEntity.numberOfItems, 2);
    assert.equal(data.mainEntity.itemListElement[0].position, 1);
    assert.equal(data.mainEntity.itemListElement[0].item.url, 'https://www.ma-boutique.fr/produit/p1');
    assert.equal(data.mainEntity.itemListElement[0].item.offers.price, 49.9);
    assert.equal(data.mainEntity.itemListElement[1].item.offers.availability, 'https://schema.org/OutOfStock');
});

test('réponse collection incohérente ou ancienne API : introuvable, compteurs assainis', async () => {
    const server = await loadServer();
    assert.equal(server.normalizeCollectionPayload(null), null);
    assert.equal(server.normalizeCollectionPayload({ site, collection: { slug: 'x' }, products: [] }), null);
    assert.equal(server.normalizeCollectionPayload({ collection: site.collections[0], products: [] }), null);
    const payload = server.normalizeCollectionPayload({ ...collectionPayload, total: 'beaucoup', offset: -3, limit: 0, products: [...collectionPayload.products, { name: 'Sans identifiant' }] });
    assert.equal(payload.products.length, 2);
    assert.equal(payload.total, 2);
    assert.equal(payload.offset, 0);
    assert.equal(payload.limit, 2);
});

test('métadonnées politique : titre, description du texte, canonical et date de mise à jour', async () => {
    const server = await loadServer();
    const policy = { key: 'livraison', title: 'Livraison', body: '## Délais\n\nExpédition sous 48 h ouvrées.', updated_at: '2026-12-01T10:00:00Z' };
    const meta = server.policyMetadata({ site }, policy, 'https://app.stockman.pro');
    assert.equal(meta.title.absolute, 'Livraison · Ma Boutique');
    assert.match(meta.description, /Expédition sous 48 h/);
    assert.equal(meta.alternates.canonical, 'https://www.ma-boutique.fr/politiques/livraison');
    assert.equal(meta.openGraph.url, 'https://www.ma-boutique.fr/politiques/livraison');
    const data = JSON.parse(server.policyJsonLd({ site }, policy, 'https://app.stockman.pro'));
    assert.equal(data['@type'], 'WebPage');
    assert.equal(data.dateModified, '2026-12-01T10:00:00Z');
});

test('plan du site : collections et politiques incluses, repli sur le payload public, ancienne boutique inchangée', async () => {
    const collections = await load('collections.ts');
    const makeSitemap = (responses) => loadModule('web-app/src/storefront/sitemap.ts', {
        exports: {}, console, URL, URLSearchParams, Response,
        publicCollections: collections.publicCollections,
        publicPolicies: collections.publicPolicies,
        isCollectionSlug: collections.isCollectionSlug,
        API_BASE_URL: 'https://api.example.test',
        shopSubdomainUrl: (slug) => `https://${slug}.stockman.pro`,
        shopSubdomainsEnabled: () => false,
        fetch: async (url) => {
            const body = responses.find(([match]) => String(url).includes(match))?.[1];
            return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
        },
    });
    // Le plan ne porte pas encore collections/politiques : le payload public les fournit.
    const sitemap = makeSitemap([
        ['_sitemap', { site: { slug: 'ma-boutique', base_url: 'https://www.ma-boutique.fr', updated_at: '2026-12-01T10:00:00Z' }, products: [{ product_id: 'p1', updated_at: null }] }],
        ['/api/public/ecommerce/ma-boutique', { site }],
    ]);
    const xml = await (await sitemap.shopSitemapResponse('slug=ma-boutique', 'https://app.stockman.pro/shop/ma-boutique')).text();
    assert.match(xml, /https:\/\/www\.ma-boutique\.fr\/collections\/sacs-en-cuir/);
    assert.match(xml, /https:\/\/www\.ma-boutique\.fr\/politiques\/livraison<\/loc><lastmod>2026-12-01T10:00:00Z<\/lastmod>/);
    assert.match(xml, /https:\/\/www\.ma-boutique\.fr\/produit\/p1/);
    assert.doesNotMatch(xml, /retours/);
    // Ancienne boutique : ni collections ni politiques, le plan reste celui d'avant.
    const legacy = makeSitemap([
        ['_sitemap', { site: { slug: 'ancienne', base_url: 'https://app.stockman.pro/shop/ancienne' }, products: [] }],
        ['/api/public/ecommerce/ancienne', { site: { slug: 'ancienne', name: 'Ancienne' } }],
    ]);
    const legacyXml = await (await legacy.shopSitemapResponse('slug=ancienne', 'https://app.stockman.pro/shop/ancienne')).text();
    assert.match(legacyXml, /https:\/\/app\.stockman\.pro\/shop\/ancienne<\/loc>/);
    assert.doesNotMatch(legacyXml, /collections|politiques/);
});

test('routes collection et politique : boutique, domaine et sous-domaine, vraie page introuvable', () => {
    for (const file of [
        'web-app/src/app/shop/[slug]/collections/[collection]/page.tsx',
        'web-app/src/app/shop/[slug]/politiques/[policy]/page.tsx',
        'web-app/src/app/collections/[collection]/page.tsx',
        'web-app/src/app/politiques/[policy]/page.tsx',
    ]) {
        assert.match(read(file), /generateMetadata/, file);
    }
    assert.match(read('web-app/src/app/collections/[collection]/page.tsx'), /domainShopTarget/);
    assert.match(read('web-app/src/app/politiques/[policy]/page.tsx'), /domainShopTarget/);
    const routes = read('web-app/src/storefront/collectionPolicyRoutes.tsx');
    assert.match(routes, /notFound\(\)/);
    assert.match(routes, /shopSlugFromSubdomain/);
    assert.match(routes, /isCustomStorefrontHost/);
    const server = read('web-app/src/storefront/server.ts');
    assert.match(server, /\/collections\/\$\{encodeURIComponent\(collectionSlug\)\}/);
    assert.match(server, /_by-domain\/collections\//);
});

test('navigation Basic et thèmes : collections en navigation, politiques en pied de page', () => {
    const basic = read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
    assert.match(basic, /collectionLinks\(pathname, slug, payload, isPreview\)/);
    assert.match(basic, /policyLinks\(pathname, slug, payload, isPreview\)/);
    assert.match(basic, /aria-label="Collections"/);
    assert.match(basic, /aria-label="Informations"/);
    const theme = read('web-app/src/storefront/ThemeStorefront.tsx');
    assert.match(theme, /collections=\{collections\}/);
    assert.match(theme, /policies=\{policies\}/);
    const layout = read('web-app/src/storefront/layout.tsx');
    assert.match(layout, /collections\.slice\(0, 6\)/);
    assert.match(layout, /aria-label="Informations"/);
    // Les produits d'une collection mènent à leur fiche.
    assert.match(read('web-app/src/storefront/CollectionPolicyViews.tsx'), /\/produit\/\$\{encodeURIComponent\(product\.product_id\)\}/);
});

test('formes backend réelles : premier niveau, politiques en objet par clé, désactivées exclues', async () => {
    const { publicCollections, publicPolicies, findPolicy, collectionLinks, policyLinks } = await load('collections.ts');
    const payload = {
        site: { slug: 'ma-boutique', name: 'Ma Boutique' },
        collections: [
            { id: 'c1', title: 'Sacs', slug: 'sacs', product_count: 3, enabled: true },
            { id: 'c2', title: 'Masquée', slug: 'masquee', product_count: 1, enabled: false },
        ],
        policies: {
            terms: { title: 'Conditions générales de vente', body: 'Texte des conditions.', enabled: true, updated_at: '2026-12-01T10:00:00Z', slug: 'conditions-generales' },
            shipping: { title: 'Livraison', body: 'Expédition sous 48 h.', enabled: true, updated_at: null },
            returns: { title: 'Retours', body: 'Texte.', enabled: false, updated_at: null },
        },
    };
    assert.deepEqual(publicCollections(payload).map((item) => item.slug), ['sacs']);
    assert.equal(publicCollections(payload)[0].product_count, 3);
    assert.deepEqual(publicPolicies(payload).map((item) => item.slug), ['conditions-generales', 'shipping']);
    // La page se retrouve par son slug comme par sa clé.
    assert.equal(findPolicy(payload, 'conditions-generales').key, 'terms');
    assert.equal(findPolicy(payload, 'terms').slug, 'conditions-generales');
    assert.equal(findPolicy(payload, 'returns'), null);
    assert.deepEqual(collectionLinks('/shop/ma-boutique', 'ma-boutique', payload),
        [{ label: 'Sacs', href: '/shop/ma-boutique/collections/sacs' }]);
    assert.deepEqual(policyLinks('/', 'ma-boutique', payload).map((link) => link.href),
        ['/politiques/conditions-generales', '/politiques/shipping']);
    // Forme site.* toujours lue (robustesse).
    assert.deepEqual(publicCollections({ site: { collections: payload.collections } }).length, 1);
    assert.deepEqual(publicPolicies({ site: { policies: payload.policies } }).length, 2);
});

test('plan du site backend : collections et politiques en slug seul au premier niveau', async () => {
    const collections = await load('collections.ts');
    const sitemap = loadModule('web-app/src/storefront/sitemap.ts', {
        exports: {}, console, URL, URLSearchParams, Response,
        publicCollections: collections.publicCollections,
        publicPolicies: collections.publicPolicies,
        isCollectionSlug: collections.isCollectionSlug,
        API_BASE_URL: 'https://api.example.test',
        shopSubdomainUrl: (slug) => `https://${slug}.stockman.pro`,
        shopSubdomainsEnabled: () => false,
        fetch: async (url) => String(url).includes('_sitemap')
            ? { ok: true, json: async () => ({
                site: { slug: 'ma-boutique', base_url: 'https://www.ma-boutique.fr', updated_at: null },
                products: [],
                collections: [{ slug: 'sacs', updated_at: '2026-12-02T10:00:00Z' }, { slug: 'sacs', updated_at: null }, { slug: 'Pas Valide', updated_at: null }],
                policies: [{ key: 'terms', slug: 'conditions-generales', updated_at: '2026-12-01T10:00:00Z' }, { key: 'shipping', slug: 'shipping', updated_at: null }],
            }) }
            : { ok: false, json: async () => ({}) },
    });
    const xml = await (await sitemap.shopSitemapResponse('slug=ma-boutique', 'https://app.stockman.pro/shop/ma-boutique')).text();
    assert.match(xml, /https:\/\/www\.ma-boutique\.fr\/collections\/sacs<\/loc><lastmod>2026-12-02T10:00:00Z<\/lastmod>/);
    assert.equal((xml.match(/collections\/sacs/g) || []).length, 1);
    assert.match(xml, /https:\/\/www\.ma-boutique\.fr\/politiques\/conditions-generales<\/loc><lastmod>2026-12-01T10:00:00Z<\/lastmod>/);
    assert.match(xml, /politiques\/shipping/);
    assert.doesNotMatch(xml, /Pas Valide/);
});

test('has_more de la réponse collection conservé, sinon déduit des compteurs', async () => {
    const server = await loadServer();
    assert.equal(server.normalizeCollectionPayload({ ...collectionPayload, total: 100, has_more: true }).has_more, true);
    assert.equal(server.normalizeCollectionPayload({ ...collectionPayload, total: 100 }).has_more, true);
    assert.equal(server.normalizeCollectionPayload(collectionPayload).has_more, false);
});

test('gabarits produit et collection : choix alternate, repli default, absent sans page', async () => {
    const { normalizeTemplateName, templatePage, templateSections, hasCatalogSection } = await load('templates.ts');
    const document = { pages: [
        { id: 'home', kind: 'home', sections: [] },
        { id: 'prod-default', kind: 'product', template: 'default', sections: [{ id: 's1', type: 'rich-text', settings: {}, blocks: [] }, { id: 's2', type: 'faq', hidden: true, settings: {}, blocks: [] }] },
        { id: 'prod-alt', kind: 'product', template: 'alternate', sections: [] },
        { id: 'coll-default', kind: 'collection', sections: [{ id: 's3', type: 'catalog', settings: {}, blocks: [] }] },
    ] };
    assert.equal(normalizeTemplateName('alternate'), 'alternate');
    assert.equal(normalizeTemplateName('grid'), 'default');
    assert.equal(normalizeTemplateName(undefined), 'default');
    assert.equal(templatePage(document, 'product', 'alternate').id, 'prod-alt');
    assert.equal(templatePage(document, 'product', null).id, 'prod-default');
    // Alternate collection absent : repli sur le gabarit default, pas de page vide.
    assert.equal(templatePage(document, 'collection', 'alternate').id, 'coll-default');
    assert.equal(templatePage({ pages: [] }, 'product', 'alternate'), null);
    assert.equal(templatePage(null, 'collection', 'default'), null);
    assert.deepEqual(templateSections(templatePage(document, 'product', 'default')).map((section) => section.id), ['s1']);
    assert.equal(hasCatalogSection(templateSections(templatePage(document, 'collection', 'default'))), true);
    assert.equal(hasCatalogSection([{ id: 'x', type: 'product-grid', settings: {}, blocks: [] }]), false);
});

test('gabarits dans la vitrine : sections produit et collection, catalogue garanti, panier inchangé', () => {
    const theme = read('web-app/src/storefront/ThemeStorefront.tsx');
    assert.match(theme, /templatePage\(themeDocument, 'product', product\.template\)/);
    assert.match(theme, /templatePage\(themeDocument, 'collection', collectionTemplate\.template\)/);
    assert.match(theme, /products: collectionTemplate \? collectionTemplate\.products : payload\.products/);
    assert.match(theme, /hasCatalogSection\(sections\) \? collectionTemplate\.headerContent : collectionTemplate\.content/);
    assert.match(theme, /<CartDrawer commerce=\{commerce\}/);
    const route = read('web-app/src/storefront/collectionPolicyRoutes.tsx');
    assert.match(route, /templatePage\(shopPayload\.theme\.document, 'collection', current\.collection\.template\)/);
    assert.match(route, /fallback=\{plain\}/);
    assert.match(read('web-app/src/storefront/commerce-ui.tsx'), /templateSections/);
    assert.match(read('web-app/src/storefront/ProductPageView.tsx'), /template: payload\.product\.template/);
});
