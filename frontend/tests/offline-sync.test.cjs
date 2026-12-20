const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

// Le service est exécuté avec un cache en mémoire : seule la logique d'envoi de la file est testée.
function loadSyncService(processAction) {
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'services', 'sync.ts'), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const store = new Map();
  let scope = { user_id: 'user-a', owner_id: 'owner-a', store_id: 'store-a' };
  const cache = {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => { store.set(key, value); },
    remove: async (key) => { store.delete(key); },
    getSyncScope: async () => scope,
    setLastSyncTime: async () => {},
  };
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, console,
    require: (name) => (name === './cache' ? { cache, KEYS: { SYNC_QUEUE: 'queue', SYNC_DEAD_LETTER: 'dead' }, syncScopeKey: (s) => s ? `${s.owner_id || s.user_id}:${s.user_id}:${s.store_id || 'default-store'}` : 'unscoped' } : {}),
  });
  const { syncService, isTransientSyncError } = module.exports;
  syncService.processAction = processAction;
  return { syncService, isTransientSyncError, store, setScope: (next) => { scope = next; } };
}

test('Network and server errors keep queued actions without spending retries', async () => {
  const sent = [];
  const { syncService, store } = loadSyncService(async (action) => {
    if (action.id === 'b') throw Object.assign(new Error('Serveur indisponible'), { status: 503 });
    sent.push(action.id);
  });
  store.set('queue:owner-a:user-a:store-a', [{ id: 'a', retries: 0 }, { id: 'b', retries: 1 }, { id: 'c', retries: 0 }]);
  const result = await syncService.processQueueInternal();
  assert.deepEqual(sent, ['a']);
  assert.equal(result.processed, 1);
  // L'ordre est conservé et aucun essai n'est consommé : « c » attend derrière « b ».
  assert.deepEqual(JSON.parse(JSON.stringify(store.get('queue:owner-a:user-a:store-a'))), [{ id: 'b', retries: 1 }, { id: 'c', retries: 0 }]);
});

test('Rejected data still spends a retry', async () => {
  const { syncService, store, isTransientSyncError } = loadSyncService(async () => {
    throw Object.assign(new Error('Données invalides'), { status: 422 });
  });
  store.set('queue:owner-a:user-a:store-a', [{ id: 'a', retries: 0 }]);
  await syncService.processQueueInternal();
  assert.equal(store.get('queue:owner-a:user-a:store-a')[0].retries, 1);
  assert.equal(isTransientSyncError(new TypeError('Network request failed')), true);
  assert.equal(isTransientSyncError({ status: 429 }), true);
  assert.equal(isTransientSyncError({ status: 404 }), false);
});

test('Queue is isolated by account and store and survives logout scope clearing', async () => {
  const sent = [];
  const { syncService, setScope } = loadSyncService(async (action) => { sent.push(action.id); });
  await syncService.addToQueue({ id: 'sale-a', type: 'create', entity: 'sale', payload: {} });
  setScope({ user_id: 'user-b', owner_id: 'owner-b', store_id: 'store-b' });
  assert.equal(await syncService.getPendingCount(), 0);
  await syncService.processQueueInternal();
  assert.deepEqual(sent, []);
  setScope(null);
  assert.equal(await syncService.getPendingCount(), 0);
  setScope({ user_id: 'user-a', owner_id: 'owner-a', store_id: 'store-a' });
  assert.equal(await syncService.getPendingCount(), 1);
  await syncService.processQueueInternal();
  assert.deepEqual(sent, ['sale-a']);
});
