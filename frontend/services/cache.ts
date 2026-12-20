import AsyncStorage from '@react-native-async-storage/async-storage';

export const KEYS = {
    DASHBOARD: 'dashboard',
    DASHBOARD_SNAPSHOT: 'dashboard_snapshot',
    PRODUCTS: 'products',
    PRODUCTS_SNAPSHOT: 'products_snapshot',
    CATEGORIES: 'categories',
    SUPPLIERS: 'suppliers',
    ORDERS: 'orders',
    CUSTOMERS: 'customers',
    SETTINGS: 'settings',
    STATISTICS: 'statistics',
    ALERTS: 'alerts',
    ALERT_RULES: 'alert_rules',
    EXPENSES: 'expenses',
    ACCOUNTING: 'accounting',
    SYNC_QUEUE: 'sync_queue',
    LAST_SYNC: 'last_sync_time',
    CACHE_TIMESTAMPS: 'cache_timestamps',
    SYNC_SCOPE: 'sync_scope_v2',
    SYNC_DEAD_LETTER: 'sync_dead_letter',
};

export interface SyncScope {
    user_id: string;
    owner_id?: string | null;
    store_id?: string | null;
}

export function syncScopeKey(scope?: SyncScope | null): string {
    if (!scope?.user_id) return 'unscoped';
    return [scope.owner_id || scope.user_id, scope.user_id, scope.store_id || 'default-store']
        .map((part) => encodeURIComponent(String(part))).join(':');
}

export const cache = {
    async get<T>(key: string): Promise<T | null> {
        try {
            const jsonValue = await AsyncStorage.getItem(key);
            return jsonValue != null ? JSON.parse(jsonValue) : null;
        } catch (e) {
            console.error('Cache read error', e);
            return null;
        }
    },

    async set(key: string, value: any): Promise<void> {
        try {
            const jsonValue = JSON.stringify(value);
            // Batch value + timestamp in a single multiSet to halve AsyncStorage writes
            const now = Date.now();
            const tsRaw = await AsyncStorage.getItem(KEYS.CACHE_TIMESTAMPS);
            const timestamps = tsRaw ? JSON.parse(tsRaw) : {};
            timestamps[key] = now;
            await AsyncStorage.multiSet([
                [key, jsonValue],
                [KEYS.CACHE_TIMESTAMPS, JSON.stringify(timestamps)],
            ]);
        } catch (e) {
            console.error('Cache write error', e);
        }
    },

    async remove(key: string): Promise<void> {
        try {
            await AsyncStorage.removeItem(key);
        } catch (e) {
            console.error('Cache remove error', e);
        }
    },

    async setSyncScope(scope: SyncScope | null): Promise<void> {
        if (scope?.user_id) await AsyncStorage.setItem(KEYS.SYNC_SCOPE, JSON.stringify(scope));
        else await AsyncStorage.removeItem(KEYS.SYNC_SCOPE);
    },

    async getSyncScope(): Promise<SyncScope | null> {
        try {
            const raw = await AsyncStorage.getItem(KEYS.SYNC_SCOPE);
            const scope = raw ? JSON.parse(raw) : null;
            return scope?.user_id ? scope : null;
        } catch { return null; }
    },

    async clear(options?: { preserveSyncQueue?: boolean; preserveLastSync?: boolean }): Promise<void> {
        try {
            // Une déconnexion ou un changement de compte ne supprime jamais une vente
            // encaissée hors ligne : chaque file reste cloisonnée par compte et boutique.
            const cacheKeys = Object.values(KEYS).filter((key) => {
                if (key === KEYS.SYNC_QUEUE || key === KEYS.SYNC_DEAD_LETTER || key === KEYS.SYNC_SCOPE) return false;
                if (options?.preserveLastSync && key === KEYS.LAST_SYNC) return false;
                return true;
            });
            await AsyncStorage.multiRemove(cacheKeys);
        } catch (e) {
            console.error('Cache clear error', e);
        }
    },

    async setTimestamp(key: string): Promise<void> {
        try {
            const timestamps = await this.get<Record<string, number>>(KEYS.CACHE_TIMESTAMPS) || {};
            timestamps[key] = Date.now();
            await AsyncStorage.setItem(KEYS.CACHE_TIMESTAMPS, JSON.stringify(timestamps));
        } catch (e) {
            // ignore
        }
    },

    async getTimestamp(key: string): Promise<number | null> {
        try {
            const timestamps = await this.get<Record<string, number>>(KEYS.CACHE_TIMESTAMPS);
            return timestamps?.[key] || null;
        } catch {
            return null;
        }
    },

    /** Returns age in minutes since last cache update, or null if never cached */
    async getAge(key: string): Promise<number | null> {
        const ts = await this.getTimestamp(key);
        if (!ts) return null;
        return Math.floor((Date.now() - ts) / 60000);
    },

    /** Check if cache is stale (older than maxAgeMinutes) */
    async isStale(key: string, maxAgeMinutes: number = 30): Promise<boolean> {
        const age = await this.getAge(key);
        if (age === null) return true;
        return age > maxAgeMinutes;
    },

    async getLastSyncTime(): Promise<number | null> {
        try {
            const val = await AsyncStorage.getItem(KEYS.LAST_SYNC);
            return val ? parseInt(val, 10) : null;
        } catch {
            return null;
        }
    },

    async setLastSyncTime(): Promise<void> {
        try {
            await AsyncStorage.setItem(KEYS.LAST_SYNC, Date.now().toString());
        } catch {
            // ignore
        }
    },
};
