import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { resolveShop, shopSlugFromHostname } from '../src/index.js';

test('hostname boutique reconnu, noms réservés refusés', () => {
  assert.equal(shopSlugFromHostname('magasin-de-bitik-bi.stockman.pro'), 'magasin-de-bitik-bi');
  for (const reserved of ['app', 'www', 'api', 'admin', 'mail', 'stockman']) {
    assert.equal(shopSlugFromHostname(`${reserved}.stockman.pro`), null, reserved);
  }
  assert.equal(shopSlugFromHostname('stockman.pro'), null);
  assert.equal(shopSlugFromHostname('a.b.stockman.pro'), null);
  assert.equal(shopSlugFromHostname('boutique.example.com'), null);
});

test('adresse de test workers.dev', () => {
  assert.deepEqual(
    resolveShop(new URL('https://stockman-boutiques.compte.workers.dev/__shop/senlab/produit/p1')),
    { slug: 'senlab', path: '/produit/p1' },
  );
  assert.equal(resolveShop(new URL('https://stockman-boutiques.compte.workers.dev/__shop/app/')), null);
  assert.equal(resolveShop(new URL('https://stockman-boutiques.compte.workers.dev/')), null);
});

test('relais vers app.stockman.pro avec adresse d origine conservée', async () => {
  const originalFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, headers: init.headers };
    return new Response('ok', { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request('https://senlab.stockman.pro/produit/p1?x=1'), {});
    assert.equal(response.status, 200);
    assert.equal(seen.url, 'https://app.stockman.pro/produit/p1?x=1');
    assert.equal(seen.headers.get('x-forwarded-host'), 'senlab.stockman.pro');
    assert.equal(seen.headers.get('x-stockman-shop-slug'), 'senlab');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('robots et sitemap : clé de cache propre à chaque boutique', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, cf: init.cf });
    return new Response('ok', { status: 200 });
  };
  try {
    for (const path of ['/robots.txt', '/sitemap.xml']) {
      const response = await worker.fetch(new Request(`https://senlab.stockman.pro${path}`), {});
      assert.equal(response.status, 200, path);
    }
    assert.deepEqual(seen, [
      {
        url: 'https://app.stockman.pro/robots.txt?__stockman_shop=senlab',
        cf: { cacheEverything: false, cacheTtl: 0 },
      },
      {
        url: 'https://app.stockman.pro/sitemap.xml?__stockman_shop=senlab',
        cf: { cacheEverything: false, cacheTtl: 0 },
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('nom réservé : 404 sans relais', async () => {
  const response = await worker.fetch(new Request('https://admin.stockman.pro/'), {});
  assert.equal(response.status, 404);
});

test('adresses existantes : passage sans changement', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (request) => {
    seen.push(request.url);
    return new Response('ok', { status: 200 });
  };
  try {
    for (const host of ['app.stockman.pro', 'www.stockman.pro', 'api.stockman.pro']) {
      const response = await worker.fetch(new Request(`https://${host}/chemin`), {});
      assert.equal(response.status, 200, host);
    }
    assert.deepEqual(seen, [
      'https://app.stockman.pro/chemin',
      'https://www.stockman.pro/chemin',
      'https://api.stockman.pro/chemin',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
