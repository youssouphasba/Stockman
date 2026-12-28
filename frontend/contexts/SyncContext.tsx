import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { cache, KEYS } from '../services/cache';
import { syncService } from '../services/sync';
import { rawRequest } from '../services/api';
import i18n from '../services/i18n';

type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface SyncContextType {
    isOnline: boolean;
    syncStatus: SyncStatus;
    pendingCount: number;
    lastSyncTime: number | null;
    processQueue: () => Promise<void>;
    prefetchData: () => Promise<void>;
    lastSyncLabel: string;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

const PREFETCH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
// Tant que des actions faites hors ligne restent en attente, l'envoi est retenté chaque minute.
const QUEUE_RETRY_INTERVAL_MS = 60 * 1000;

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isOnline, setIsOnline] = useState<boolean>(true);
    const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
    const [pendingCount, setPendingCount] = useState(0);
    const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
    const wasOffline = useRef(false);
    const prefetchTimer = useRef<ReturnType<typeof setInterval> | null>(null);

    // Network listener
    useEffect(() => {
        const unsubscribe = NetInfo.addEventListener(state => {
            const online = !!state.isConnected && !!state.isInternetReachable;
            setIsOnline(prev => {
                if (!prev && online) wasOffline.current = true;
                return online;
            });
        });

        loadInitialState();
        return () => {
            unsubscribe();
            if (prefetchTimer.current) clearInterval(prefetchTimer.current);
        };
    }, []);

    async function loadInitialState() {
        const count = await syncService.getPendingCount();
        setPendingCount(count);
        const lt = await cache.getLastSyncTime();
        setLastSyncTime(lt);
    }

    // Periodic pending count refresh
    useEffect(() => {
        const interval = setInterval(async () => {
            const count = await syncService.getPendingCount();
            setPendingCount(count);
        }, 60000);
        return () => clearInterval(interval);
    }, []);

    // Periodic prefetch when online
    useEffect(() => {
        if (isOnline) {
            prefetchTimer.current = setInterval(() => {
                prefetchData();
            }, PREFETCH_INTERVAL_MS);
        } else if (prefetchTimer.current) {
            clearInterval(prefetchTimer.current);
            prefetchTimer.current = null;
        }
        return () => {
            if (prefetchTimer.current) clearInterval(prefetchTimer.current);
        };
    }, [isOnline]);

    // « silent » : envoi automatique, sans bandeau « Synchronisation… » à chaque essai. Le bandeau ne s'affiche
    // que si des actions ont réellement été envoyées.
    const runQueue = useCallback(async (silent: boolean) => {
        const count = await syncService.getPendingCount();
        setPendingCount(count);
        if (count === 0) return;

        if (!silent) setSyncStatus('syncing');
        try {
            const result = await syncService.processQueue();
            const remaining = await syncService.getPendingCount();
            setPendingCount(remaining);

            if (result.processed > 0) {
                const lt = await cache.getLastSyncTime();
                setLastSyncTime(lt);
            }

            if (silent && result.processed === 0) return;
            setSyncStatus(remaining === 0 ? 'synced' : 'error');
            // Reset status after 3 seconds
            setTimeout(() => setSyncStatus('idle'), 3000);
        } catch {
            if (silent) return;
            setSyncStatus('error');
            setTimeout(() => setSyncStatus('idle'), 3000);
        }
    }, []);

    const processQueue = useCallback(() => runQueue(false), [runQueue]);
    const processQueueSilently = useCallback(() => runQueue(true), [runQueue]);

    const prefetchData = useCallback(async () => {
        if (!isOnline) return;

        try {
            // Prefetch critical data in parallel, but don't fail if any one fails
            const fetches = [
                safeFetch('/dashboard', KEYS.DASHBOARD),
                safeFetch('/products?skip=0&limit=200', KEYS.PRODUCTS),
                safeFetch('/categories', KEYS.CATEGORIES),
                safeFetch('/settings', KEYS.SETTINGS),
                safeFetch('/customers?skip=0&limit=200', KEYS.CUSTOMERS),
                safeFetch('/suppliers?skip=0&limit=100', KEYS.SUPPLIERS),
                safeFetch('/alerts?skip=0&limit=50', KEYS.ALERTS),
                safeFetch('/alert-rules', KEYS.ALERT_RULES),
            ];

            await Promise.allSettled(fetches);
            await cache.setLastSyncTime();
            const lt = await cache.getLastSyncTime();
            setLastSyncTime(lt);
        } catch {
            // Prefetch is best-effort
        }
    }, [isOnline]);

    // Process queue when coming back online
    useEffect(() => {
        if (isOnline && wasOffline.current) {
            wasOffline.current = false;
            void processQueue();
            void prefetchData();
        }
    }, [isOnline, processQueue, prefetchData]);

    // Envoi automatique des actions en attente : à l'ouverture de l'application, au retour dans l'application
    // et chaque minute tant qu'il en reste. Le bouton « Synchroniser maintenant » n'est plus nécessaire.
    useEffect(() => {
        if (!isOnline) return;
        void processQueueSilently();
        const appState = AppState.addEventListener('change', (state) => {
            if (state === 'active') void processQueueSilently();
        });
        return () => appState.remove();
    }, [isOnline, processQueueSilently]);

    useEffect(() => {
        if (!isOnline || pendingCount === 0) return;
        const timer = setInterval(() => { void processQueueSilently(); }, QUEUE_RETRY_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [isOnline, pendingCount, processQueueSilently]);

    async function safeFetch(endpoint: string, cacheKey: string) {
        try {
            const stale = await cache.isStale(cacheKey, 5);
            if (!stale) return; // Skip if fresh (< 5 min old)

            const data = await rawRequest(endpoint);
            await cache.set(cacheKey, data);
        } catch {
            // Individual fetch failures are fine
        }
    }

    function getLastSyncLabel(): string {
        if (!lastSyncTime) return i18n.t('sync_context.jamais_synchronise', { defaultValue: "Jamais synchronisé" });
        const diffMs = Date.now() - lastSyncTime;
        const diffMins = Math.floor(diffMs / 60000);
        if (diffMins < 1) return i18n.t('sync_context.synchro_a_l_instant', { defaultValue: "Synchro à l'instant" });
        if (diffMins < 60) return i18n.t('sync_context.synchro_il_y_a_minutes', { count: diffMins, defaultValue: "Synchro il y a {{count}}min" });
        const diffHours = Math.floor(diffMins / 60);
        if (diffHours < 24) return i18n.t('sync_context.synchro_il_y_a_heures', { count: diffHours, defaultValue: "Synchro il y a {{count}}h" });
        return i18n.t('sync_context.synchro_il_y_a_jours', { count: Math.floor(diffHours / 24), defaultValue: "Synchro il y a {{count}}j" });
    }

    return (
        <SyncContext.Provider value={{
            isOnline,
            syncStatus,
            pendingCount,
            lastSyncTime,
            processQueue,
            prefetchData,
            lastSyncLabel: getLastSyncLabel(),
        }}>
            {children}
        </SyncContext.Provider>
    );
};

export const useSync = () => {
    const context = useContext(SyncContext);
    if (context === undefined) {
        throw new Error('useSync must be used within a SyncProvider');
    }
    return context;
};
