'use client';

const API_URL = '';
const OFFLINE_REQUESTS_KEY = 'stockman_offline_requests';
const LEGACY_OFFLINE_SALES_KEY = 'stockman_offline_sales';
const SYNC_SCOPE_KEY = 'stockman_sync_scope_v2';
const SYNC_LOCK_KEY = 'stockman_sync_lock';
const SYNC_LOCK_TTL_MS = 30_000;
const MAX_RETRIES = 5;

export interface SyncScope { user_id: string; owner_id?: string | null; store_id?: string | null; }
export interface QueuedRequest {
    id: string;
    endpoint: string;
    method: string;
    body?: any;
    timestamp: number;
    retries?: number;
    lastError?: string;
    scope?: SyncScope | null;
}
export interface FailedQueuedRequest extends QueuedRequest { failedAt: number; reason: string; }

function scopeKey(scope?: SyncScope | null) {
    if (!scope?.user_id) return 'unscoped';
    return [scope.owner_id || scope.user_id, scope.user_id, scope.store_id || 'default-store']
        .map((part) => encodeURIComponent(String(part))).join(':');
}
function queueKey(scope?: SyncScope | null) { return `${OFFLINE_REQUESTS_KEY}:${scopeKey(scope)}`; }
function deadKey(scope?: SyncScope | null) { return `${OFFLINE_REQUESTS_KEY}_dead:${scopeKey(scope)}`; }
function readList<T>(key: string): T[] {
    try { const parsed = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(parsed) ? parsed : []; }
    catch { return []; }
}
function acquireSyncLock(): boolean {
    const now = Date.now();
    const existing = localStorage.getItem(SYNC_LOCK_KEY);
    if (existing && now - parseInt(existing, 10) < SYNC_LOCK_TTL_MS) return false;
    localStorage.setItem(SYNC_LOCK_KEY, String(now));
    return true;
}
function releaseSyncLock() { localStorage.removeItem(SYNC_LOCK_KEY); }

class SyncService {
    private isSyncing = false;
    constructor() {
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => this.sync());
            if (navigator.onLine) setTimeout(() => this.sync(), 0);
        }
    }
    setScope(scope: SyncScope | null) {
        if (typeof window === 'undefined') return;
        if (scope?.user_id) {
            localStorage.setItem(SYNC_SCOPE_KEY, JSON.stringify(scope));
            this.migrateLegacy(scope);
        } else localStorage.removeItem(SYNC_SCOPE_KEY);
    }
    getScope(): SyncScope | null {
        if (typeof window === 'undefined') return null;
        try { const scope = JSON.parse(localStorage.getItem(SYNC_SCOPE_KEY) || 'null'); return scope?.user_id ? scope : null; }
        catch { return null; }
    }
    private migrateLegacy(scope: SyncScope) {
        const legacy = readList<QueuedRequest>(OFFLINE_REQUESTS_KEY);
        const legacySales = readList<any>(LEGACY_OFFLINE_SALES_KEY).map((sale) => ({
            id: sale.id || crypto.randomUUID(), endpoint: '/sales', method: 'POST', body: sale.data,
            timestamp: sale.timestamp || Date.now(), scope,
        }));
        const migrated = [...legacy, ...legacySales];
        if (!migrated.length) return;
        const current = readList<QueuedRequest>(queueKey(scope));
        const known = new Set(current.map((r) => r.id));
        localStorage.setItem(queueKey(scope), JSON.stringify([
            ...current, ...migrated.filter((r) => !known.has(r.id)).map((r) => ({ ...r, scope: r.scope || scope })),
        ]));
        localStorage.removeItem(OFFLINE_REQUESTS_KEY);
        localStorage.removeItem(LEGACY_OFFLINE_SALES_KEY);
    }
    queueRequest(request: Omit<QueuedRequest, 'id' | 'timestamp'>) {
        const scope = request.scope || this.getScope();
        if (scope) this.migrateLegacy(scope);
        const queue = readList<QueuedRequest>(queueKey(scope));
        const queued: QueuedRequest = { id: crypto.randomUUID(), timestamp: Date.now(), retries: 0, ...request, scope };
        queue.push(queued);
        localStorage.setItem(queueKey(scope), JSON.stringify(queue));
        return queued.id;
    }
    queueSale(saleData: any) {
        const payload = {
            ...saleData,
            offline_occurred_at: saleData?.offline_occurred_at || new Date().toISOString(),
        };
        return this.queueRequest({ endpoint: '/sales', method: 'POST', body: payload });
    }
    getQueue(): QueuedRequest[] {
        if (typeof window === 'undefined') return [];
        const scope = this.getScope();
        if (!scope) return [];
        this.migrateLegacy(scope);
        return readList<QueuedRequest>(queueKey(scope))
            .filter((r) => !r.scope || scopeKey(r.scope) === scopeKey(scope));
    }
    getFailedQueue(): FailedQueuedRequest[] {
        const scope = this.getScope();
        return scope ? readList<FailedQueuedRequest>(deadKey(scope)) : [];
    }
    private async send(request: QueuedRequest) {
        const hasJsonBody = request.body !== undefined && request.body !== null && !(request.body instanceof FormData);
        const response = await fetch(`${API_URL}/api${request.endpoint}`, {
            method: request.method,
            credentials: 'include',
            headers: {
                ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
                'X-Idempotency-Key': `offline-sync:${scopeKey(request.scope)}:${request.id}`,
            },
            body: request.body !== undefined && request.body !== null
                ? (request.body instanceof FormData ? request.body : JSON.stringify(request.body)) : undefined,
        });
        if (!response.ok) {
            const error = await response.text().catch(() => 'Erreur de synchronisation');
            throw Object.assign(new Error(error || 'Erreur de synchronisation'), { status: response.status });
        }
    }
    async sync() {
        if (this.isSyncing || typeof navigator === 'undefined' || !navigator.onLine) return;
        const scope = this.getScope();
        if (!scope) return;
        const queue = this.getQueue();
        if (!queue.length || !acquireSyncLock()) return;
        this.isSyncing = true;
        const remaining: QueuedRequest[] = [];
        const dead: FailedQueuedRequest[] = [];
        try {
            for (let index = 0; index < queue.length; index++) {
                const request = queue[index];
                try { await this.send(request); }
                catch (err: any) {
                    const status = typeof err?.status === 'number' ? err.status : 0;
                    if (status === 0 || status === 408 || status === 429 || status >= 500) {
                        remaining.push(...queue.slice(index));
                        break;
                    }
                    const retries = (request.retries || 0) + 1;
                    if (retries < MAX_RETRIES) remaining.push({ ...request, retries, lastError: err?.message || String(err) });
                    else dead.push({ ...request, retries, failedAt: Date.now(), reason: err?.message || String(err) });
                }
            }
            localStorage.setItem(queueKey(scope), JSON.stringify(remaining));
            if (dead.length) localStorage.setItem(deadKey(scope), JSON.stringify([...this.getFailedQueue(), ...dead]));
        } finally { this.isSyncing = false; releaseSyncLock(); }
    }
}
export const syncService = new SyncService();
