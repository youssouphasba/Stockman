import * as SecureStore from 'expo-secure-store';
import { DeviceEventEmitter, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cache, KEYS } from './cache';
import NetInfo from '@react-native-community/netinfo';
import { SyncAction, syncService } from './sync';
import {
  applyOfflineKitchenItemReady,
  applyOfflineKitchenServeOrPickup,
  applyOfflineOrderCreated,
  applyOfflineReservationCreate,
  applyOfflineReservationUpdate,
  applyOfflineTableAction,
  applyOfflineTableCreate,
  applyOfflineTableMerge,
  applyOfflineTableTransfer,
  applyOfflineTableUpdate,
} from './restaurantOffline';
import { getActiveStoredAccountId, updateStoredAccountTokens } from './accountSessions';
import type { RestaurantPaymentOptions, RestaurantServiceMode, RestaurantServiceSettings } from '../../shared/restaurant';
import type {
  BoxtalContentCategory as BoxtalCategory,
  BoxtalEnvironment as BoxtalEnv,
  BoxtalParcelDimensions as BoxtalDims,
  BoxtalSettingsPayload as BoxtalSettings,
  BoxtalStatus as BoxtalState,
} from '../utils/boxtalShipping';

import Constants from 'expo-constants';
import { getLocales } from 'expo-localization';

const getApiUrl = () => {
  // 1. If explicitly set in environment, always use it (prod builds via eas.json)
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }

  // 2. Extra config (from app.json)
  if (Constants.expoConfig?.extra?.apiUrl) {
    return Constants.expoConfig.extra.apiUrl;
  }

  // 3. In development, use the host URI from Expo Go / Dev Client
  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const ip = hostUri.split(':')[0];
      const url = `http://${ip}:8000`;
      return url;
    }
  }

  // 4. Absolute fallback
  if (__DEV__) {
    console.warn('⚠️ Aucun EXPO_PUBLIC_API_URL défini et impossible de détecter l\'IP locale. Fallback sur localhost.');
    return 'http://localhost:8000';
  }

  console.error('❌ ERREUR: EXPO_PUBLIC_API_URL ou Constants.expoConfig.extra.apiUrl n\'est pas défini pour le build de production !');
  return '';
};

export const API_URL = getApiUrl();
console.log('API URL configured:', API_URL);

type ApiPerfSample = {
  method: string;
  endpoint: string;
  status: number;
  duration_ms: number;
  ts: string;
};

function isApiPerfEnabled() {
  return process.env.EXPO_PUBLIC_STOCKMAN_PERF === '1';
}

function recordApiPerf(sample: ApiPerfSample) {
  if (!isApiPerfEnabled()) return;
  const host = globalThis as unknown as { __stockmanApiPerf?: ApiPerfSample[] };
  if (!host.__stockmanApiPerf) host.__stockmanApiPerf = [];
  host.__stockmanApiPerf.push(sample);
  if (host.__stockmanApiPerf.length > 800) {
    host.__stockmanApiPerf = host.__stockmanApiPerf.slice(-800);
  }
  console.log(`[API PERF][MOBILE] ${sample.method} ${sample.endpoint} -> ${sample.status} in ${sample.duration_ms.toFixed(1)}ms`);
}

const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'refresh_token';
const TOKEN_BACKUP_KEY = 'auth_token_backup_v1';
const REFRESH_TOKEN_BACKUP_KEY = 'refresh_token_backup_v1';
const TOKEN_STORE_OPTIONS = Platform.OS === 'ios'
  ? { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
  : undefined;

function getTokenBackupKey(key: string): string {
  return key === REFRESH_TOKEN_KEY ? REFRESH_TOKEN_BACKUP_KEY : TOKEN_BACKUP_KEY;
}

async function getSecureAuthItem(key: string): Promise<string | null> {
  const value = await SecureStore.getItemAsync(key, TOKEN_STORE_OPTIONS);
  if (value || !TOKEN_STORE_OPTIONS) return value;
  const legacyValue = await SecureStore.getItemAsync(key);
  if (legacyValue) {
    await SecureStore.setItemAsync(key, legacyValue, TOKEN_STORE_OPTIONS);
    await AsyncStorage.setItem(getTokenBackupKey(key), legacyValue);
    return legacyValue;
  }
  const backupValue = await AsyncStorage.getItem(getTokenBackupKey(key));
  if (backupValue) {
    await SecureStore.setItemAsync(key, backupValue, TOKEN_STORE_OPTIONS);
  }
  return backupValue;
}

async function setSecureAuthItem(key: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(key, value, TOKEN_STORE_OPTIONS);
  if (TOKEN_STORE_OPTIONS) {
    await AsyncStorage.setItem(getTokenBackupKey(key), value);
  }
}

async function deleteSecureAuthItem(key: string): Promise<void> {
  await SecureStore.deleteItemAsync(key, TOKEN_STORE_OPTIONS).catch(() => { });
  if (TOKEN_STORE_OPTIONS) {
    await SecureStore.deleteItemAsync(key).catch(() => { });
    await AsyncStorage.removeItem(getTokenBackupKey(key)).catch(() => { });
  }
}

// Idempotency key generator for critical mutations (sales, payments)
const generateIdempotencyKey = () =>
  Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

const IDEMPOTENT_MUTATION_PREFIXES = ['/sales', '/payments', '/stock/movement', '/stock/transfer', '/orders'];

// Cached network state — updated by event listener, avoids async NetInfo.fetch() on every request
let _cachedOnline = true;
let _onlineStateKnown = false;
NetInfo.addEventListener(state => {
  _onlineStateKnown = true;
  _cachedOnline = !!state.isConnected && !!state.isInternetReachable;
});
// Initialize once
NetInfo.fetch().then(state => {
  _onlineStateKnown = true;
  _cachedOnline = !!state.isConnected && !!state.isInternetReachable;
});

function isOnline(): boolean {
  if (!_onlineStateKnown) return true;
  return _cachedOnline;
}

// For web, use localStorage; for native, use SecureStore
async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return localStorage.getItem(TOKEN_KEY);
  }
  return await getSecureAuthItem(TOKEN_KEY);
}

async function setToken(token: string): Promise<void> {
  refreshBlockedUntil = 0;
  lastRefreshFailureStatus = null;
  if (Platform.OS === 'web') {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    await setSecureAuthItem(TOKEN_KEY, token);
  }
}

async function removeToken(): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } else {
    await deleteSecureAuthItem(TOKEN_KEY);
    await deleteSecureAuthItem(REFRESH_TOKEN_KEY);
  }
}

async function removeAccessToken(): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(TOKEN_KEY);
  } else {
    await deleteSecureAuthItem(TOKEN_KEY);
  }
}

async function removeRefreshToken(): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } else {
    await deleteSecureAuthItem(REFRESH_TOKEN_KEY);
  }
}

async function getRefreshToken(): Promise<string | null> {
  if (Platform.OS === 'web') return localStorage.getItem(REFRESH_TOKEN_KEY);
  return await getSecureAuthItem(REFRESH_TOKEN_KEY);
}

async function setRefreshToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
  } else {
    await setSecureAuthItem(REFRESH_TOKEN_KEY, token);
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  // Délai maximal de la requête (30 s par défaut).
  timeoutMs?: number;
};

const ONLINE_ONLY_MUTATION_PREFIXES = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/verify',
  '/auth/resend',
  '/billing',
  '/subscription/sync',
  '/demo/session',
  '/ai-connector',
  '/ai/',
  '/ecommerce/site/domain',
  '/ecommerce/denkma',
  '/orange-money',
  '/wave',
  '/pos/wave',
];

function isOnlineOnlyMutation(endpoint: string) {
  return ONLINE_ONLY_MUTATION_PREFIXES.some((prefix) => endpoint.startsWith(prefix));
}

function detectSyncEntity(endpoint: string): SyncAction['entity'] {
  if (endpoint.includes('/products')) return 'product';
  if (endpoint.includes('/suppliers')) return 'supplier';
  if (endpoint.includes('/orders')) return 'order';
  if (endpoint.includes('/settings') || endpoint.includes('/stores')) return 'settings';
  if (endpoint.includes('/sales') || endpoint.includes('/invoices')) return 'sale';
  if (endpoint.includes('/tables')) return 'table';
  if (endpoint.includes('/kitchen') || endpoint.includes('/send-kitchen') || endpoint.includes('/serve') || endpoint.includes('/pickup')) return 'kitchen';
  if (endpoint.includes('/reservations')) return 'reservation';
  if (endpoint.includes('/stock/movement')) return 'stock';
  if (endpoint.includes('/customers')) return 'customer';
  if (endpoint.includes('/expenses')) return 'expense';
  if (endpoint.includes('/alert-rules')) return 'alert_rule';
  if (endpoint.includes('/notifications')) return 'notification';
  return 'product';
}

function buildOfflineMutationResponse<T>(endpoint: string, method: string, body: unknown): T {
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    return {
      ...(body as Record<string, unknown>),
      status: 'pending',
      sync: true,
      offline_pending: true,
      offline_endpoint: endpoint,
      offline_method: method,
    } as T;
  }
  return {
    status: 'pending',
    sync: true,
    offline_pending: true,
    offline_endpoint: endpoint,
    offline_method: method,
  } as T;
}

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  if (endpoint.startsWith('/ecommerce/site/onboarding')) return rawRequest<T>(endpoint, options);
  // Argent Stripe : jamais de cache ni de file hors ligne. Un état périmé ou un remboursement
  // rejoué plus tard serait dangereux ; sans connexion, l'action échoue et le commerçant réessaie.
  if (endpoint.startsWith('/ecommerce/stripe-connect') || endpoint.includes('/stripe-refund')) return rawRequest<T>(endpoint, options);
  // Boxtal : clés API du commerçant, étiquettes et suivi toujours frais, jamais de cache ni de
  // file hors ligne (une étiquette rejouée plus tard serait facturée deux fois sur son compte).
  if (endpoint.startsWith('/ecommerce/boxtal') || endpoint.includes('/boxtal/')) return rawRequest<T>(endpoint, options);
  // Apparence du site : jamais de cache ni de file hors ligne pour un brouillon ou une publication.
  if (endpoint.startsWith('/ecommerce/site/theme') || endpoint.startsWith('/ecommerce/site/media')) return rawRequest<T>(endpoint, options);
  // Connexions IA : état, journal et révocation toujours frais, jamais rejoués hors ligne.
  if (endpoint.startsWith('/ai-connector')) return rawRequest<T>(endpoint, options);
  const { method = 'GET', body, headers = {} } = options;
  const online = isOnline();

  // 1. Handle GET requests (Caching)
  if (method === 'GET') {
    if (!online) {
      const cached = await cache.get<T>(endpoint);
      if (cached) return cached;
      throw new ApiError('Mode hors ligne : Données non disponibles en cache', 503);
    }

    try {
      const data = await rawRequest<T>(endpoint, options);
      // Cache the successful response
      await cache.set(endpoint, data);
      return data;
    } catch (error) {
      // Never fallback to cache for authentication errors
      if (error instanceof ApiError && (error.status === 401 || error.status === 429)) {
        throw error;
      }
      // Fallback to cache if server error or network error
      const cached = await cache.get<T>(endpoint);
      if (cached) return cached;
      throw error;
    }
  }

  // 2. Handle Mutations (Proactive attempt, then queuing if failed)
  try {
    return await rawRequest<T>(endpoint, options);
  } catch (error) {
    const offlineNow = !isOnline();
    if (offlineNow) {
      // Don't queue logouts or account deletion for sync - must be live operations
      if (endpoint === '/auth/logout') {
        return { message: 'Déconnexion locale' } as any;
      }
      if (endpoint === '/profile') {
        throw new ApiError('Connexion requise pour supprimer le compte', 503);
      }
      if (body instanceof FormData) {
        throw new ApiError('Cette action nécessite une connexion pour envoyer un fichier.', 503);
      }
      if (isOnlineOnlyMutation(endpoint)) {
        throw new ApiError('Cette action nécessite une connexion internet active.', 503);
      }

      const entity = detectSyncEntity(endpoint);

      let type: SyncAction['type'] = 'update';
      if (method === 'POST') type = 'create';
      else if (method === 'DELETE') type = 'delete';

      await syncService.addToQueue({
        type,
        entity,
        endpoint,
        method,
        payload: body || { id: endpoint.split('/').pop() }
      });

      return buildOfflineMutationResponse<T>(endpoint, method, body);
    }
    throw error;
  }
}

// Émis quand le serveur refuse définitivement la session (renouvellement refusé) :
// AuthContext déconnecte alors l'appareil au lieu de laisser des écrans en erreur.
export const SESSION_EXPIRED_EVENT = 'auth:session-expired';

let refreshPromise: Promise<string | null> | null = null;
let refreshBlockedUntil = 0;
let lastRefreshFailureStatus: number | null = null;

async function doRefresh(): Promise<string | null> {
  try {
    if (Date.now() < refreshBlockedUntil) {
      return null;
    }

    const storedRefresh = await getRefreshToken();
    if (!storedRefresh) {
      lastRefreshFailureStatus = 401;
      return null;
    }

    const refreshRes = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: storedRefresh }),
      credentials: 'include',
    });
    if (refreshRes.ok) {
      const refreshData = await refreshRes.json();
      const newToken = refreshData.access_token;
      await setToken(newToken);
      if (refreshData.refresh_token) await setRefreshToken(refreshData.refresh_token);
      // Le compte mémorisé garde les jetons à jour : un retour sur ce compte ne réutilise pas
      // un jeton de renouvellement déjà consommé, que le serveur refuserait.
      const activeAccountId = await getActiveStoredAccountId().catch(() => null);
      if (activeAccountId) {
        await updateStoredAccountTokens(activeAccountId, newToken, refreshData.refresh_token || storedRefresh).catch(() => undefined);
      }
      return newToken;
    }

    lastRefreshFailureStatus = refreshRes.status;
    if (refreshRes.status === 401 || refreshRes.status === 403) {
      refreshBlockedUntil = Date.now() + 10000;
      // Un changement de compte a pu remplacer la session entre-temps : on n'efface que celle refusée.
      if ((await getRefreshToken()) === storedRefresh) await removeToken();
      return null;
    }
    if (refreshRes.status === 429) {
      refreshBlockedUntil = Date.now() + 60000;
      return null;
    }
    refreshBlockedUntil = Date.now() + 10000;
  } catch (refreshErr) {
    lastRefreshFailureStatus = 0;
    refreshBlockedUntil = Date.now() + 10000;
    console.warn('Auto-refresh failed:', refreshErr);
  }
  return null;
}

async function refreshWithMutex(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = doRefresh().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

// Appel avec la session d'un compte mémorisé, sans toucher à la session active ni la renouveler.
async function fetchWithAccessToken(endpoint: string, accessToken: string, init: { method?: string; body?: any } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);
  try {
    return await fetch(`${API_URL}/api${endpoint}`, {
      method: init.method || 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    } as any);
  } finally {
    clearTimeout(timeoutId);
  }
}

export type AccountSessionCheck =
  | { status: 'valid'; user: User; access_token: string; refresh_token: string | null }
  | { status: 'expired' }
  | { status: 'unreachable' };

// Vérifie la session d'un compte mémorisé avant d'y basculer : renouvelée si besoin,
// « expired » si le serveur la refuse, « unreachable » sans réseau.
export async function checkAccountSession(accessToken: string, refreshToken?: string | null): Promise<AccountSessionCheck> {
  try {
    let response = await fetchWithAccessToken('/auth/me', accessToken);
    if (response.ok) {
      return { status: 'valid', user: await response.json(), access_token: accessToken, refresh_token: refreshToken ?? null };
    }
    if (response.status !== 401) return { status: 'unreachable' };
    if (!refreshToken) return { status: 'expired' };
    const refreshRes = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (refreshRes.status === 401 || refreshRes.status === 403) return { status: 'expired' };
    if (!refreshRes.ok) return { status: 'unreachable' };
    const refreshed = await refreshRes.json();
    const nextAccess = refreshed.access_token as string;
    const nextRefresh = (refreshed.refresh_token as string | undefined) || refreshToken;
    response = await fetchWithAccessToken('/auth/me', nextAccess);
    if (response.status === 401) return { status: 'expired' };
    if (!response.ok) return { status: 'unreachable' };
    return { status: 'valid', user: await response.json(), access_token: nextAccess, refresh_token: nextRefresh };
  } catch {
    return { status: 'unreachable' };
  }
}

// Low-level request that doesn't intercept for sync (used by syncService)
export async function rawRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const token = await getToken();
  const { method = 'GET', body, headers = {} } = options;
  const reqStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let finalStatus = 0;

  // Attach idempotency key on critical mutations to prevent duplicates on retry
  const extraHeaders: Record<string, string> = {};
  if (method !== 'GET' && IDEMPOTENT_MUTATION_PREFIXES.some((p) => endpoint.startsWith(p))) {
    extraHeaders['X-Idempotency-Key'] = generateIdempotencyKey();
  }

  const config: RequestInit = {
    method,
    headers: {
      ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
      ...headers,
    },
  };

  if (body) {
    config.body = body instanceof FormData ? (body as any) : JSON.stringify(body);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs || 30000); // 30s timeout par défaut

  const resolveApiErrorMessage = async (response: Response): Promise<string> => {
    const fallback =
      response.status === 403
        ? 'Accès refusé. Contactez votre manager.'
        : response.status === 429
          ? 'Trop de tentatives. Veuillez réessayer plus tard.'
          : 'Erreur serveur';

    const error = await response.json().catch(() => null as any);
    if (!error) return fallback;

    if (typeof error === 'string') return error;

    if (error.detail) {
      if (typeof error.detail === 'string') {
        return error.detail;
      }
      if (Array.isArray(error.detail)) {
        return error.detail
          .map((d: any) => `${d.loc ? `${d.loc.join('.')}: ` : ''}${d.msg || JSON.stringify(d)}`)
          .join('\n');
      }
      if (typeof error.detail === 'object') {
        return JSON.stringify(error.detail);
      }
    }

    if (typeof error.message === 'string' && error.message.trim()) {
      return error.message;
    }

    return fallback;
  };

  try {
    const response = await fetch(`${API_URL}/api${endpoint}`, {
      ...config,
      signal: controller.signal,
    } as any);
    clearTimeout(timeoutId);
    finalStatus = response.status;

    if (response.status === 401) {
      if (endpoint !== '/auth/login' && endpoint !== '/auth/refresh') {
        const newToken = await refreshWithMutex();
        if (newToken) {
          const retryController = new AbortController();
          const retryTimeout = setTimeout(() => retryController.abort(), 30000);
          try {
            const retryHeaders = { ...config.headers, Authorization: `Bearer ${newToken}` };
            const retryRes = await fetch(`${API_URL}/api${endpoint}`, {
              ...config,
              headers: retryHeaders,
              signal: retryController.signal,
            } as any);
            finalStatus = retryRes.status;

            if (retryRes.ok) {
              const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
              recordApiPerf({
                method,
                endpoint,
                status: retryRes.status,
                duration_ms: elapsed,
                ts: new Date().toISOString(),
              });
              return retryRes.json();
            }
          } finally {
            clearTimeout(retryTimeout);
          }
        }

        if (lastRefreshFailureStatus === 429) {
          throw new ApiError('Trop de tentatives. Veuillez réessayer dans une minute.', 429);
        }
        // Requête partie avec la session d'un autre compte (changement de compte entre-temps) :
        // la session active n'est pas en cause, on ne la ferme pas.
        const currentToken = await getToken();
        if (currentToken && currentToken !== token) {
          throw new AuthError('Session expirée. Veuillez vous reconnecter.');
        }
        if (lastRefreshFailureStatus === 401 || lastRefreshFailureStatus === 403) {
          await removeToken();
          DeviceEventEmitter.emit(SESSION_EXPIRED_EVENT);
          throw new AuthError('Session expirée. Veuillez vous reconnecter.');
        }
        await removeAccessToken();
        throw new AuthError('Session expirée. Veuillez vous reconnecter.');
      }
    }


    if (!response.ok) {
      const message = await resolveApiErrorMessage(response);

      console.log('Throwing ApiError:', endpoint, message, response.status);
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
      recordApiPerf({ method, endpoint, status: response.status, duration_ms: elapsed, ts: new Date().toISOString() });
      throw new ApiError(message, response.status);
    }

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
    recordApiPerf({
      method,
      endpoint,
      status: finalStatus || 200,
      duration_ms: elapsed,
      ts: new Date().toISOString(),
    });
    return response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof Error && err.name === 'AbortError') {
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
      recordApiPerf({ method, endpoint, status: 408, duration_ms: elapsed, ts: new Date().toISOString() });
      console.warn(`TIMEOUT contacting ${API_URL}/api${endpoint}`);
      throw new ApiError(`Le serveur met trop de temps à répondre (Timeout 30s) sur ${API_URL}`, 408);
    }
    throw err;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class AuthError extends ApiError {
  constructor(message: string) {
    super(message, 401);
  }
}

export type AppVersionSettings = {
  enabled?: boolean;
  android_min_version?: string | null;
  ios_min_version?: string | null;
  force_update: boolean;
  message: string;
  android_update_url?: string | null;
  ios_update_url?: string | null;
  // Version annoncée depuis l'administration : une installation plus ancienne propose la mise à jour.
  android_latest_version?: string | null;
  ios_latest_version?: string | null;
};

// Durée de l'essai gratuit offert à l'inscription, réglée par l'admin Stockman.
export const publicSettings = {
  getTrial: () => rawRequest<{ months: number; days: number }>('/settings/trial'),
};

export const appVersion = {
  get: () => rawRequest<AppVersionSettings>('/settings/app-version'),
  reportInstalled: (data: { platform: 'android' | 'ios'; version: string }) =>
    request<{ message: string; reported_at: string }>('/app-version/report', { method: 'POST', body: data }),
};

// Auth
export const auth = {
  getSupplierRegistration: () => rawRequest<{ enabled: boolean }>('/auth/supplier-registration'),
  getRestaurantRegistration: () => rawRequest<{ enabled: boolean }>('/auth/restaurant-registration'),
  startWebLogin: () => rawRequest<{ code: string }>('/auth/web-login/start', { method: 'POST' }),
  login: (email: string, password: string) =>
    request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    }),
  register: (
    email: string,
    password: string,
    name: string,
    role: string = 'shopkeeper',
    phone: string = '',
    currency?: string,
    business_type?: string,
    how_did_you_hear?: string,
    country_code?: string,
    plan?: string,
    signup_surface?: 'mobile' | 'web',
    website?: string,
    form_started_at?: number,
    store_name?: string,
    language?: string,
    options?: { has_existing_website?: boolean; existing_website_url?: string }
  ) =>
    request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: {
        email,
        password,
        name,
        role,
        phone: phone || undefined,
        currency,
        business_type,
        how_did_you_hear,
        country_code,
        plan,
        signup_surface,
        website,
        form_started_at,
        store_name: store_name?.trim() || undefined,
        language: language?.trim() || undefined,
        has_existing_website: options?.has_existing_website,
        existing_website_url: options?.existing_website_url?.trim() || undefined,
      },
    }),
  verifyPhone: (firebaseIdToken: string) =>
    request<{ message: string; user: User }>('/auth/verify-phone', {
      method: 'POST',
      body: { firebase_id_token: firebaseIdToken },
    }),
  verifyEmail: (otp: string) =>
    request<{ message: string; user: User }>('/auth/verify-email', {
      method: 'POST',
      body: { otp },
    }),
  verificationStatus: () =>
    request<VerificationStatus>('/auth/verification-status'),
  requestPasswordReset: (email: string) =>
    request<{ message: string }>('/auth/password-reset/request', { method: 'POST', body: { email } }),
  confirmPasswordReset: (token: string, newPassword: string) =>
    request<{ message: string }>('/auth/password-reset/confirm', { method: 'POST', body: { token, new_password: newPassword } }),
  me: () => request<User>('/auth/me'),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
  changePassword: (oldPassword: string, newPassword: string) =>
    request<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: { old_password: oldPassword, new_password: newPassword }
    }),
  setPassword: (newPassword: string) =>
    request<{ message: string }>('/auth/set-password', {
      method: 'POST',
      body: { new_password: newPassword }
    }),
  resendPhoneOtp: () =>
    request<{ message: string; client_side?: boolean }>('/auth/resend-phone-otp', {
      method: 'POST',
    }),
  resendEmailOtp: () =>
    request<{ message: string; otp_fallback?: string }>('/auth/resend-email-otp', {
      method: 'POST',
    }),
  resendOtp: () =>
    request<{ message: string; client_side?: boolean }>('/auth/resend-otp', {
      method: 'POST',
    }),
  setVerificationChannel: (channel: 'email' | 'phone') =>
    request<{ message: string; user: User }>('/auth/verification-channel', {
      method: 'POST',
      body: { channel },
    }),
  socialLogin: (firebaseIdToken: string, signupSurface: 'mobile' | 'web' = 'mobile') =>
    request<AuthResponse>('/auth/verify-social', {
      method: 'POST',
      body: { firebase_id_token: firebaseIdToken, signup_surface: signupSurface },
    }),
  completeSocialProfile: (data: {
    name?: string;
    country_code: string;
    phone: string;
    business_type: string;
    how_did_you_hear?: string;
    has_existing_website?: boolean;
    existing_website_url?: string;
  }) =>
    request<{ message: string; user: User }>('/auth/complete-social-profile', {
      method: 'PUT',
      body: data,
    }),
};

export type ActivityLog = {
  log_id: string;
  user_id: string;
  user_name: string;
  owner_id: string;
  store_id?: string;
  action: string;
  module: string;
  description: string;
  details: any;
  created_at: string;
};

// Chat / Messaging
export type ChatMessage = {
  message_id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: 'shopkeeper' | 'supplier';
  content: string;
  read: boolean;
  created_at: string;
};

export type Conversation = {
  conversation_id: string;
  shopkeeper_id: string;
  shopkeeper_name: string;
  supplier_id: string;
  supplier_name: string;
  last_message?: string;
  last_message_at?: string;
  unread_shopkeeper: number;
  unread_supplier: number;
  created_at: string;
};

export const chat = {
  listConversations: () =>
    request<Conversation[]>('/conversations'),
  createConversation: (partnerId: string, partnerName: string) =>
    request<Conversation>(`/conversations?partner_id=${partnerId}&partner_name=${encodeURIComponent(partnerName)}`, { method: 'POST' }),
  getMessages: (conversationId: string, skip = 0, limit = 50) =>
    request<{ items: ChatMessage[]; total: number }>(`/conversations/${conversationId}/messages?skip=${skip}&limit=${limit}`),
  sendMessage: (conversationId: string, content: string) =>
    request<ChatMessage>(`/conversations/${conversationId}/messages`, { method: 'POST', body: { content } }),
  getUnreadCount: () =>
    request<{ unread: number }>('/conversations/unread-count'),
};

// Products
// Image upload
export const uploads = {
  image: (base64Data: string, folder = 'products') =>
    request<{ url: string; filename: string }>('/upload/image', {
      method: 'POST',
      body: { image: base64Data, folder },
    }),
  getFullUrl: (path: string) => {
    if (!path) return undefined;
    if (path.startsWith('http') || path.startsWith('data:')) return path;
    return `${API_URL}${path}`;
  },
};

export type ProductImportJob = {
  job_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  file_name?: string | null;
  total_rows: number;
  processed_rows: number;
  inserted_count: number;
  error_count: number;
  errors: Array<{ row: number; error: string }>;
  last_error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  progress_pct: number;
  can_resume: boolean;
};

export type ProductDeleteJob = {
  job_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  requested_count: number;
  total_products: number;
  processed_products: number;
  deleted_count: number;
  error_count: number;
  errors: Array<{ product_id: string; message: string }>;
  last_error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  progress_pct: number;
};

export type ProductListOptions = {
  sort_by?: string;
  product_status?: string;
};

export const products = {
  list: (categoryId?: string, skip = 0, limit = 50, isMenuItem?: boolean, search?: string, options?: ProductListOptions) => {
    const qs = new URLSearchParams();
    if (categoryId) qs.set('category_id', categoryId);
    if (typeof isMenuItem === 'boolean') qs.set('is_menu_item', String(isMenuItem));
    if (search) qs.set('search', search);
    if (options?.sort_by) qs.set('sort_by', options.sort_by);
    if (options?.product_status) qs.set('product_status', options.product_status);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<Product>>(`/products?${qs.toString()}`);
  },
  listTrash: (skip = 0, limit = 100) => {
    const qs = new URLSearchParams();
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<ProductTrashItem>>(`/products/trash?${qs.toString()}`);
  },
  get: (id: string) => request<Product>(`/products/${id}`),
  create: (data: ProductCreate) =>
    request<Product>('/products', { method: 'POST', body: data }),
  update: (id: string, data: Partial<ProductCreate>) =>
    request<Product>(`/products/${id}`, { method: 'PUT', body: data }),
  bulkUpdatePrices: (updates: BulkProductPriceUpdateItem[]) =>
    request<BulkProductPriceUpdateResponse>('/products/bulk-update-prices', {
      method: 'POST',
      body: { updates },
    }),
  delete: (id: string) =>
    request<{ message: string }>(`/products/${id}`, { method: 'DELETE' }),
  createDeleteJob: (productIds: string[]) =>
    request<ProductDeleteJob>('/products/delete-jobs', {
      method: 'POST',
      body: { product_ids: productIds },
    }),
  getActiveDeleteJob: () =>
    request<{ job: ProductDeleteJob | null }>('/products/delete-jobs/active'),
  getDeleteJob: (jobId: string) =>
    request<ProductDeleteJob>(`/products/delete-jobs/${jobId}`),
  deletePermanent: (id: string) =>
    request<{ message: string }>(`/products/${id}/permanent`, { method: 'DELETE' }),
  restore: (id: string) =>
    request<Product>(`/products/${id}/restore`, { method: 'POST' }),
  getPriceHistory: (id: string) =>
    request<PriceHistory[]>(`/products/${id}/price-history`),
  transferLocation: (productId: string, data: { to_location_id?: string | null; note?: string }) =>
    request<Product>(`/products/${productId}/transfer-location`, { method: 'POST', body: data }),
  adjustStock: (productId: string, actualQuantity: number, reason?: string) =>
    request<Product>(`/products/${productId}/adjust`, { method: 'POST', body: { actual_quantity: actualQuantity, reason } }),
  addVariant: (productId: string, variant: Omit<ProductVariant, 'variant_id' | 'is_active'>) =>
    request<{ message: string; variant: ProductVariant; total_quantity: number }>(`/products/${productId}/variants`, { method: 'POST', body: variant }),
  updateVariant: (productId: string, variantId: string, variant: Omit<ProductVariant, 'variant_id' | 'is_active'>) =>
    request<{ message: string; total_quantity: number }>(`/products/${productId}/variants/${variantId}`, { method: 'PUT', body: variant }),
  deleteVariant: (productId: string, variantId: string) =>
    request<{ message: string; total_quantity: number }>(`/products/${productId}/variants/${variantId}`, { method: 'DELETE' }),
  batchStockUpdate: (codes: string[], increment: number = 1) =>
    request<{ message: string; updated_count: number; not_found_count?: number; not_found?: string[] }>('/products/batch-stock-update', { method: 'POST', body: { codes, increment } }),

  parseImport: (formData: FormData) =>
    request<any>('/products/import/parse', {
      method: 'POST',
      body: formData,
    }),
  confirmImport: (data: any) =>
    request<ProductImportJob>('/products/import/confirm', {
      method: 'POST',
      body: data,
    }),
  getActiveImportJob: () =>
    request<{ job: ProductImportJob | null }>('/products/import/jobs/active'),
  getImportJob: (jobId: string) =>
    request<ProductImportJob>(`/products/import/jobs/${jobId}`),
  resumeImportJob: (jobId: string) =>
    request<ProductImportJob>(`/products/import/jobs/${jobId}/resume`, {
      method: 'POST',
    }),
  importText: (text: string, autoCreate: boolean = false) =>
    request<{ products: any[]; count?: number; created?: number; auto_created: boolean }>('/products/import/text', {
      method: 'POST',
      body: { text, auto_create: autoCreate },
    }),
};

export const productsApi = products;

export type DomainPurchaseQuote = { domain: string; extension: string; currency: string; registrar_cost: number; service_fee: number; total: number; renewal_total: number | null; validation_required: boolean };
export type DomainPurchaseResult = { domain: string; extension: string; available: boolean; validation_required: boolean; quote?: DomainPurchaseQuote };
export type DomainOwnerContact = { firstName: string; lastName: string; bodyName?: string; email: string; phone: string; address1: string; zipCode: string; city: string; country?: string };
export type DomainPurchaseStatus = { enabled: boolean; extensions: string[]; country: string; message: string | null; default_contact?: DomainOwnerContact };
export type DomainPurchaseOrder = { status: string; order_id: string; domain?: string; quote?: DomainPurchaseQuote; checkout_url?: string; message?: string; cgv_clause?: string; expires_at?: string | null; reminders_due?: number[]; invoice?: { number: string | null; lines: Array<{ label: string; amount: number | null }>; total: number | null; renewal_total: number | null } };
export type DomainConnectAuto = { domain: string; apex?: string; registered?: boolean; domain_state?: string | null; domain_connect_detected: boolean; automatic: boolean; connect_url: string | null; fallback_reason?: string | null; template_supported?: boolean; domain_connect_provider_id?: string | null; detected_provider_key?: string | null; detected_provider_label?: string | null; message: string };
export type EcommerceSite = {
  model_id?: string;
  model_name?: string;
  theme_schema_version?: number;
  slug: string;
  slug_prefix?: string | null;
  slug_change_available_at?: string | null;
  previous_slug_redirect_until?: string | null;
  site_url: string;
  stockman_site_url?: string | null;
  custom_domain_url?: string | null;
  enabled: boolean;
  currency?: string | null;
  store_id?: string | null;
  store_name?: string | null;
  custom_domain?: string | null;
  domain_mode?: 'stockman' | 'connect' | 'help';
  domain_requested_name?: string | null;
  domain_request_notes?: string | null;
  domain_status?: string | null;
  domain_verified_at?: string | null;
  domain_verification_target?: string | null;
  domain_record_type?: string | null;
  domain_record_name?: string | null;
  domain_record_value?: string | null;
  domain_dns_mode?: string | null;
  domain_connection_steps?: string[];
  domain_connection_warning?: string | null;
  domain_state?: string | null;
  domain_records?: Array<{ type: string; name: string; host?: string; value: string; purpose: string }>;
  domain_redirect_from?: string | null;
  domain_redirect_ready?: boolean | null;
  domain_checked_at?: string | null;
  domain_automatic?: boolean;
  hero_title?: string | null;
  site_name?: string | null;
  welcome_message?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  brand_color?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  contact_address?: string | null;
  delivery_info?: string | null;
  whatsapp_phone?: string | null;
  payment_instructions?: string | null;
  // Comptes de paiement mobile du commerçant, affichés au client ; Stockman ne reçoit pas l'argent.
  wave_phone?: string | null;
  wave_name?: string | null;
  wave_link?: string | null;
  orange_money_phone?: string | null;
  orange_money_name?: string | null;
  orange_money_merchant_code?: string | null;
  pay_on_delivery?: boolean;
  reservation_enabled?: boolean;
  unpaid_expiry_hours?: number;
  // Faux hors du Sénégal : Wave et Orange Money ne sont pas proposés à cette boutique.
  mobile_money_available?: boolean;
    wave_platform_enabled?: boolean;
    orange_money_platform_enabled?: boolean;
  stripe_connect_eligible?: boolean;
  stripe_available?: boolean;
  stripe_card_available?: boolean;
  // Livraison Boxtal proposée aux clients (compte du commerçant connecté, réglages complets, activée).
  boxtal_delivery?: boolean;
  show_out_of_stock_products?: boolean;
  show_stock_quantity?: boolean;
  readiness?: {
    ready: boolean; done_count: number; total_count: number; missing: string[];
    items: Array<{ key: string; label: string; done: boolean; detail: string; step: string }>;
  } | null;
  stripe_fees?: {
    country: string; source_url: string; checked_at: string; note: string;
    lines: Array<{ label: string; fee: string }>;
  } | null;
  last_imported_website_url?: string | null;
  website_products_imported?: boolean;
  embed_domains?: string[];
};

export type DenkmaConnection = {
  connected: boolean;
  key_hint?: string | null;
  connected_at?: string | null;
  weight_kg: number | null;
  parcel_category: 'small' | 'large';
  transport_open?: boolean | null;
  problem?: string | null;
  // Compte créé depuis Stockman, que Denkma n'a pas encore validé.
  validation_pending?: boolean;
  // Création du compte Denkma Pro possible directement depuis Stockman.
  signup_available?: boolean;
  // Faux hors du Sénégal : Denkma n'est pas proposé à ce commerce.
  available?: boolean;
};

export type DenkmaSignup = {
  subtype: 'merchant' | 'enterprise';
  business_name: string;
  owner_name: string;
  phone: string;
  phone_proof: string;
  pin: string;
  accepted_legal: true;
  pickup_location: {
    label: string;
    city: string;
    district?: string | null;
    geopin: { lat: number; lng: number; accuracy?: number | null; source: 'gps' | 'manual' };
  };
};

// Livraison Boxtal : le commerçant connecte son propre compte Boxtal avec ses clés API v3.
// Les frais de transport sont prélevés sur son compte Boxtal ; Stockman ne supporte rien.
export type {
  BoxtalContentCategory,
  BoxtalEnvironment,
  BoxtalParcelDimensions,
  BoxtalSettingsPayload,
  BoxtalStatus,
} from '../utils/boxtalShipping';

// Paiement en ligne Stripe Connect (compte Express du commerçant). L'argent va directement
// sur son compte Stripe : Stockman prend 0 % de commission, Stripe prélève ses propres frais.
// Aucun SDK Stripe dans l'application : l'inscription et le tableau de bord s'ouvrent par des
// liens générés par le serveur au moment du clic.
export type StripeConnectStatus = {
  eligible: boolean;
  reason_code: string;
  platform_enabled: boolean;
  // Pilote test : interrupteur fermé, boutique autorisée depuis l'admin, mode test uniquement.
  test_pilot?: boolean;
  platform_configured?: boolean;
  configured?: boolean;
  livemode?: boolean | null;
  country_code?: string;
  country?: string;
  shop_name?: string | null;
  currency: string;
  commission_percent: number;
  fees_collector?: string | null;
  losses_collector?: string | null;
  connected: boolean;
  enabled: boolean;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  card_payments_status: string;
  onboarding_status: string;
  requirements_summary?: Record<string, any>;
  requirements?: Record<string, any>;
  requirements_action_required?: boolean;
  dashboard_available: boolean;
  onboarding_available: boolean;
  card_available: boolean;
  stripe_available?: boolean;
  payment_methods_available?: boolean;
  last_synced_at?: string | null;
  sync_error?: string | null;
};

export type StripePaymentMethod = {
  id: string;
  label: string;
  available: boolean;
  enabled: boolean;
  overridable: boolean;
  // Interrupteur plateforme Stockman : false = moyen coupé par Stockman, verrouillé ici.
  platform_enabled?: boolean;
  preference?: string | null;
  warning?: string | null;
  warning_code?: string | null;
  // Regroupement commerçant calculé par le serveur selon le pays de la boutique.
  group?: string;
  country?: string | null;
};

export type StripePaymentMethods = {
  configuration_id?: string | null;
  is_default?: boolean;
  methods: StripePaymentMethod[];
};

export type StripeConnectLink = {
  url: string;
  expires_at?: string | number | null;
  status?: StripeConnectStatus;
};

export type StripeRefundResult = {
  refund: {
    refund_record_id?: string;
    status?: string;
    amount_minor?: number;
    currency?: string;
    [key: string]: any;
  };
  order: any;
  idempotent?: boolean;
};

export type EcommerceSiteUpdate = Partial<Pick<EcommerceSite,
  'slug_prefix' | 'enabled' | 'store_id' | 'custom_domain' | 'domain_mode' | 'domain_requested_name' | 'domain_request_notes' | 'hero_title' | 'site_name' | 'welcome_message' | 'seo_title' | 'seo_description' | 'brand_color' | 'contact_email' | 'contact_phone' | 'contact_address' | 'delivery_info' | 'whatsapp_phone' | 'payment_instructions' | 'wave_phone' | 'wave_name' | 'wave_link' | 'orange_money_phone' | 'orange_money_name' | 'orange_money_merchant_code' | 'pay_on_delivery' | 'reservation_enabled' | 'unpaid_expiry_hours' | 'show_out_of_stock_products' | 'show_stock_quantity'
>>;

export type EcommerceStats = {
  site: EcommerceSite;
  period_days: number;
  visits_total: number;
  visits_30d: number;
  visits_today: number;
  unique_visitors_30d: number;
  add_to_cart_30d: number;
  products_in_cart_30d: number;
  orders_total: number;
  orders_30d: number;
  pending_orders: number;
  confirmed_orders: number;
  cancelled_orders: number;
  revenue_30d: number;
  ordered_amount_30d?: number;
  collected_30d?: number;
  to_collect_amount?: number;
  to_collect_orders?: number;
  kept_orders_30d?: number;
  cancelled_orders_30d?: number;
  product_views_period?: number;
  checkout_started_period?: number;
  abandoned_carts_open_period?: number | null;
  reviews_pending?: number | null;
  average_order_30d: number | null;
  conversion_rate_30d: number | null;
  cart_to_order_rate_30d: number | null;
  catalog_products: number;
  visible_products: number;
  out_of_stock_products: number;
  top_cart_products: Array<{ product_id: string; name: string; quantity: number; events: number }>;
  top_ordered_products: Array<{ product_id: string; name: string; quantity: number; amount: number }>;
};

// Connexions IA du commerçant : adresse MCP, droits accordés, journal et révocation.
export const aiConnections = {
  getStatus: () => request<any>('/ai-connector/status'),
  list: () => request<{ connections: any[] }>('/ai-connector/connections'),
  activity: (limit = 30) => request<{ activity: any[] }>(`/ai-connector/activity?limit=${limit}`),
  revoke: (connectionId: string) =>
    request<{ revoked: boolean }>(`/ai-connector/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' }),
};

export const ecommerce = {
  getSetup: () => request<import('../utils/ecommerceSetup').SetupStatus>('/ecommerce/site/onboarding'),
  claimSetup: (data: import('../utils/ecommerceSetup').SetupToken) => request<import('../utils/ecommerceSetup').SetupClaim>('/ecommerce/site/onboarding/claim', { method: 'POST', body: data }),
  respondSetup: (data: import('../utils/ecommerceSetup').SetupToken & { decision: 'configure' | 'later' }) => request('/ecommerce/site/onboarding/respond', { method: 'POST', body: data }),
  releaseSetup: (data: import('../utils/ecommerceSetup').SetupToken) => request('/ecommerce/site/onboarding/release', { method: 'POST', body: data }),
  getTheme: () => request<import('../utils/ecommerceAppearance').ThemeState>('/ecommerce/site/theme'),
  saveThemeDraft: (data: { site_slug: string; lock_version: number; document: import('../utils/ecommerceAppearance').ThemeDocument }) =>
    request<import('../utils/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/draft', { method: 'PUT', body: data }),
  discardThemeDraft: (data: { site_slug: string; lock_version: number }) =>
    request<import('../utils/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/draft/discard', { method: 'POST', body: data }),
  changeThemeModel: (data: { site_slug: string; lock_version: number; model_id: string }) =>
    request<import('../utils/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/model', { method: 'POST', body: data }),
  publishTheme: (data: { site_slug: string; lock_version: number; revision_id: string; published_fingerprint: string }) =>
    request<import('../utils/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/publish', { method: 'POST', body: data }),
  createThemePreview: (data: { site_slug: string; source: 'draft' | 'published' | 'model'; model_id?: string }) =>
    request<import('../utils/ecommerceAppearance').ThemePreview>('/ecommerce/site/theme/preview', { method: 'POST', body: data }),
  listMedia: (kind?: 'logo' | 'image') => request<{ media: import('../utils/ecommerceAppearance').ThemeMediaItem[]; total: number; limit: number }>(`/ecommerce/site/media${kind ? `?kind=${kind}` : ''}`),
  uploadMedia: (data: { site_slug: string; kind: 'logo' | 'image'; data: string; alt?: string }) =>
    request<import('../utils/ecommerceAppearance').ThemeMediaItem>('/ecommerce/site/media', { method: 'POST', body: data }),
  updateMediaAlt: (mediaId: string, data: { site_slug: string; alt: string }) =>
    request<import('../utils/ecommerceAppearance').ThemeMediaItem>(`/ecommerce/site/media/${encodeURIComponent(mediaId)}/alt`, { method: 'POST', body: data }),
  deleteMedia: (mediaId: string, data: { site_slug: string }) =>
    request<{ deleted: boolean }>(`/ecommerce/site/media/${encodeURIComponent(mediaId)}/delete`, { method: 'POST', body: data }),
  getSite: () =>
    request<EcommerceSite>('/ecommerce/site'),
  updateSite: (data: EcommerceSiteUpdate) =>
    request<EcommerceSite>('/ecommerce/site', { method: 'PUT', body: data }),
  // Domaine du site : connexion, vérification et retrait passent par des opérations dédiées.
  connectDomain: (domain: string) =>
    request<EcommerceSite>('/ecommerce/site/domain', { method: 'POST', body: { domain } }),
  checkDomain: () =>
    request<EcommerceSite>('/ecommerce/site/domain/check', { method: 'POST' }),
  disconnectDomain: () =>
    request<EcommerceSite>('/ecommerce/site/domain', { method: 'DELETE' }),
  addEmbedDomain: (domain: string) =>
    request<EcommerceSite>('/ecommerce/site/embed-domains', { method: 'POST', body: { domain } }),
  removeEmbedDomain: (domain: string) =>
    request<EcommerceSite>(`/ecommerce/site/embed-domains?domain=${encodeURIComponent(domain)}`, { method: 'DELETE' }),
  domainPurchaseStatus: () =>
    request<DomainPurchaseStatus>('/ecommerce/site/domain/purchase'),
  searchDomainPurchase: (name: string) =>
    request<{ results: DomainPurchaseResult[] }>('/ecommerce/site/domain/purchase/search', { method: 'POST', body: { name } }),
  purchaseDomain: (domain: string, contact?: DomainOwnerContact) =>
    request<DomainPurchaseOrder>('/ecommerce/site/domain/purchase', { method: 'POST', body: contact ? { domain, contact } : { domain } }),
  domainPurchaseOrders: () =>
    request<{ orders: DomainPurchaseOrder[]; cgv_clause: string }>('/ecommerce/site/domain/purchase/orders'),
  connectDomainAuto: (domain: string) =>
    request<DomainConnectAuto>('/ecommerce/site/domain/connect-auto', { method: 'POST', body: { domain } }),
  // Livraison Denkma Pro : connexion de la boutique, puis expédition des commandes en un geste.
  getDenkma: () =>
    request<DenkmaConnection>('/ecommerce/denkma'),
  connectDenkma: () =>
    request<{ url: string }>('/ecommerce/denkma/connect', { method: 'POST' }),
  signupDenkma: (data: DenkmaSignup) =>
    request<DenkmaConnection>('/ecommerce/denkma/signup', { method: 'POST', body: data }),
  updateDenkmaSettings: (data: { weight_kg: number; parcel_category: 'small' | 'large' }) =>
    request<DenkmaConnection>('/ecommerce/denkma/settings', { method: 'PUT', body: data }),
  disconnectDenkma: () =>
    request<{ connected: boolean }>('/ecommerce/denkma', { method: 'DELETE' }),
  shipWithDenkma: (orderId: string, data: FormData) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/denkma/ship`, { method: 'POST', body: data }),
  refreshDenkma: (orderId: string) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/denkma/refresh`, { method: 'POST' }),
  // Livraison Boxtal : état de la connexion, connexion par clés API, réglages, déconnexion,
  // catégories de contenu, puis étiquette, suivi, annulation et retour par commande.
  // Livraison générique (zones, tarifs, retrait, local) et promotions du commerçant.
  getShippingSettings: () =>
      request<{ settings: any }>('/ecommerce/shipping/settings'),
  updateShippingSettings: (settings: any) =>
      request<{ settings: any }>('/ecommerce/shipping/settings', { method: 'PUT', body: { settings } }),
  getPromotions: () =>
      request<{ promotions: any[] }>('/ecommerce/promotions'),
  updatePromotions: (promotions: any[]) =>
      request<{ promotions: any[] }>('/ecommerce/promotions', { method: 'PUT', body: { promotions } }),
  getPromotionStats: () =>
      request<any>('/ecommerce/promotions/stats'),
  // Collections de produits et pages de politiques de la boutique.
  getCollections: () =>
      request<{ collections: import('../utils/collectionsPolicies').ShopCollection[] }>('/ecommerce/collections'),
  updateCollections: (collections: import('../utils/collectionsPolicies').ShopCollection[]) =>
      request<{ collections: import('../utils/collectionsPolicies').ShopCollection[] }>('/ecommerce/collections', { method: 'PUT', body: { collections } }),
  getPolicies: () =>
      request<{ policies: import('../utils/collectionsPolicies').ShopPolicies }>('/ecommerce/policies'),
  updatePolicies: (policies: Record<string, { title: string; body: string; enabled: boolean }>) =>
      request<{ policies: import('../utils/collectionsPolicies').ShopPolicies }>('/ecommerce/policies', { method: 'PUT', body: { policies } }),
  getBoxtalStatus: () =>
    request<BoxtalState>('/ecommerce/boxtal/status'),
  connectBoxtal: (data: { access_key: string; secret_key: string; environment: BoxtalEnv }) =>
    request<BoxtalState>('/ecommerce/boxtal/connect', { method: 'POST', body: data }),
  updateBoxtalSettings: (data: BoxtalSettings) =>
    request<BoxtalState>('/ecommerce/boxtal/settings', { method: 'PUT', body: data }),
  disconnectBoxtal: () =>
    request<BoxtalState>('/ecommerce/boxtal', { method: 'DELETE' }),
  getBoxtalContentCategories: () =>
    request<{ categories: BoxtalCategory[] }>('/ecommerce/boxtal/content-categories'),
  shipWithBoxtal: (orderId: string, data: BoxtalDims) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/boxtal/ship`, { method: 'POST', body: data }),
  getBoxtalLabel: (orderId: string) =>
    request<{ label_url: string }>(`/ecommerce/orders/${encodeURIComponent(orderId)}/boxtal/label`),
  refreshBoxtal: (orderId: string) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/boxtal/refresh`, { method: 'POST' }),
  cancelBoxtal: (orderId: string) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/boxtal/cancel`, { method: 'POST' }),
  returnWithBoxtal: (orderId: string, data: BoxtalDims) =>
    request<any>(`/ecommerce/orders/${encodeURIComponent(orderId)}/boxtal/return`, { method: 'POST', body: data }),
  // Marketing & suivi : pixels du commerçant, flux catalogue, paniers abandonnés.
  getMarketing: () => request<any>('/ecommerce/marketing'),
  updateMarketing: (data: any) => request<any>('/ecommerce/marketing', { method: 'PUT', body: data }),
  getMarketingAnalytics: (days = 30) => request<any>(`/ecommerce/marketing/analytics?days=${days}`),
  getCustomerAccounts: (status?: string) => request<any>(`/ecommerce/customer-accounts${status ? `?status=${status}` : ''}`),
  updateCustomerAccountsSettings: (data: any) => request<any>('/ecommerce/customer-accounts/settings', { method: 'PUT', body: data }),
  moderateReview: (reviewId: string, data: any) => request<any>(`/ecommerce/reviews/${reviewId}`, { method: 'PUT', body: data }),
  regenerateMarketingFeed: () => request<any>('/ecommerce/marketing/feed/regenerate', { method: 'POST' }),
  dispatchAbandonedCarts: () => request<any>('/ecommerce/marketing/abandoned/dispatch', { method: 'POST' }),
  markAbandonedWhatsappSent: (cartId: string) =>
    request<any>(`/ecommerce/marketing/abandoned/${encodeURIComponent(cartId)}/whatsapp-sent`, { method: 'POST' }),
  startAdsConnection: (provider: string, returnTo: 'web' | 'mobile') =>
      request<any>(`/ecommerce/marketing/connections/${encodeURIComponent(provider)}/start`, { method: 'POST', body: { return_to: returnTo } }),
  selectAdsConnectionAssets: (provider: string, selected: Record<string, string>) =>
      request<any>(`/ecommerce/marketing/connections/${encodeURIComponent(provider)}/selection`, { method: 'PUT', body: { selected } }),
  disconnectAdsConnection: (provider: string) =>
      request<any>(`/ecommerce/marketing/connections/${encodeURIComponent(provider)}`, { method: 'DELETE' }),
  syncMetaCatalog: () =>
      request<{ synced: boolean; meta_feed_id?: string | null; catalog_synced_at?: string }>('/ecommerce/marketing/connections/meta/sync-catalog', { method: 'POST' }),
  getAdsCampaigns: (q = '') => request<any>(`/ecommerce/marketing/campaigns${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createAdsCampaignDraft: (data: any) => request<any>('/ecommerce/marketing/campaigns', { method: 'POST', body: data }),
  exportAdsCampaignDraft: (draftId: string, format: string) => request<any>(`/ecommerce/marketing/campaigns/${encodeURIComponent(draftId)}/export?format=${format}`),
  generateAdsCopy: (data: { product_id: string; provider?: string; objective?: string }) => request<{ headline: string; primary_text: string; source: string }>('/ecommerce/marketing/campaigns/ai-copy', { method: 'POST', body: data }),
  publishMetaCampaign: (draftId: string, activateNow = false) => request<any>(`/ecommerce/marketing/campaigns/${encodeURIComponent(draftId)}/publish-meta`, { method: 'POST', body: { activate_now: activateNow } }),
  setMetaCampaignStatus: (draftId: string, status: 'ACTIVE' | 'PAUSED') => request<any>(`/ecommerce/marketing/campaigns/${encodeURIComponent(draftId)}/meta-status`, { method: 'POST', body: { status } }),
  syncMetaCampaignInsights: () => request<{ synced: number; drafts: any[] }>('/ecommerce/marketing/campaigns/sync-meta-insights', { method: 'POST' }),
  deleteAdsCampaignDraft: (draftId: string) => request<{ deleted: boolean }>(`/ecommerce/marketing/campaigns/${encodeURIComponent(draftId)}`, { method: 'DELETE' }),
  getStats: (days = 30) =>
    request<EcommerceStats>(`/ecommerce/stats?days=${days}`),
  listOrders: (status?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (status && status !== 'all') qs.set('status', status);
    qs.set('skip', String(skip));
    qs.set('limit', String(limit));
    return request<{ items: any[]; total: number }>(`/ecommerce/orders?${qs.toString()}`);
  },
  getOrder: (orderId: string) => request<any>(`/ecommerce/orders/${orderId}`),
  // Nombre de commandes qui attendent un geste du commerçant (pastille de l'onglet E-com).
  getActionCount: () => request<{ count: number }>('/ecommerce/orders/action-count'),
  updateOrderStatus: (orderId: string, status: string, paid?: boolean) =>
    request<{ message: string; order: any }>(`/ecommerce/orders/${orderId}/status`, { method: 'PUT', body: paid === undefined ? { status } : { status, paid } }),
  // « Paiement reçu » : le commerçant confirme que le client l'a payé (paid: false corrige une erreur).
  updateOrderPayment: (orderId: string, paid: boolean) =>
    request<{ order: any; changed: boolean }>(`/ecommerce/orders/${encodeURIComponent(orderId)}/payment`, { method: 'PUT', body: { paid } }),
  // Stripe Connect : état, création ou reprise du compte Express, liens d'inscription et de
  // tableau de bord (générés au clic, jamais conservés), activation, déconnexion.
  getStripeConnectStatus: (refresh = false) =>
    request<StripeConnectStatus>(`/ecommerce/stripe-connect/status?refresh=${refresh ? 'true' : 'false'}`),
  createStripeConnectAccount: () =>
    request<StripeConnectStatus>('/ecommerce/stripe-connect/account', { method: 'POST' }),
  createStripeOnboardingLink: () =>
    request<StripeConnectLink>('/ecommerce/stripe-connect/onboarding-link', { method: 'POST', body: { origin: 'mobile' } }),
  createStripeDashboardLink: () =>
    request<StripeConnectLink>('/ecommerce/stripe-connect/dashboard-link', { method: 'POST', body: { origin: 'mobile' } }),
  setStripeConnectEnabled: (enabled: boolean) =>
    request<StripeConnectStatus>('/ecommerce/stripe-connect/enabled', { method: 'PUT', body: { enabled } }),
  disconnectStripeConnect: () =>
    request<StripeConnectStatus>('/ecommerce/stripe-connect', { method: 'DELETE' }),
  // Moyens de paiement du commerçant : il choisit ceux qu'il propose, dans les limites
  // réglées par la plateforme. Le serveur parle à Stripe, aucun SDK ici.
  getStripePaymentMethods: () =>
    request<StripePaymentMethods>('/ecommerce/stripe-connect/payment-methods'),
  setStripePaymentMethod: (method: string, enabled: boolean) =>
    request<StripePaymentMethods>(`/ecommerce/stripe-connect/payment-methods/${encodeURIComponent(method)}`, {
      method: 'PUT',
      body: { enabled },
    }),
  // Remboursement Stripe, partiel ou total. La clé d'idempotence identifie une tentative :
  // la réutiliser au réessai évite tout double remboursement.
  refundOrderWithStripe: (orderId: string, data: { amount_minor?: number; reason?: string }, idempotencyKey: string) =>
    request<StripeRefundResult>(`/ecommerce/orders/${encodeURIComponent(orderId)}/stripe-refund`, {
      method: 'POST',
      body: data,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
};

type ProjectAllocatePayload = {
  product_id: string;
  quantity: number;
  corps_metier?: string;
};

type ProjectLaborPayload = {
  name: string;
  role?: string;
  days: number;
  daily_rate: number;
  corps_metier?: string;
};

type ProjectSituationPayload = {
  label: string;
  percent: number;
  amount: number;
  notes?: string;
};

type ProjectDevisPayload = {
  designation: string;
  lot?: string;
  unite?: string;
  quantity: number;
  unit_price: number;
};

type ProjectJournalPayload = {
  date: string;
  weather?: string;
  workers_count?: number;
  work_done?: string;
  materials_received?: string;
  incidents?: string;
  notes?: string;
};

type ProjectSubcontractorPayload = {
  name: string;
  corps_metier?: string;
  contact?: string;
  contract_amount?: number;
  notes?: string;
};

type ProjectSubcontractorPaymentPayload = {
  amount: number;
};

type ProjectPhasePayload = {
  name: string;
  corps_metier?: string;
  start_date?: string;
  end_date?: string;
  status?: string;
};

// Global Catalog
export const catalog = {
  getSectors: () => request<{ key: string; label: string; product_count: number }[]>('/catalog/sectors'),
  browse: (sector: string, country?: string, search?: string, skip = 0, limit = 100) => {
    const qs = new URLSearchParams();
    qs.set('sector', sector);
    if (country) qs.set('country', country);
    if (search) qs.set('search', search);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<{ products: any[]; total: number }>(`/catalog/browse?${qs.toString()}`);
  },
  import: (catalogIds: string[]) =>
    request<{ message: string; imported: number }>('/catalog/import', {
      method: 'POST',
      body: { catalog_ids: catalogIds },
    }),
  importAll: (sector: string, countryCode?: string) =>
    request<{ message: string; imported: number }>('/catalog/import-all', {
      method: 'POST',
      body: { sector, country_code: countryCode },
    }),
  lookupBarcode: (barcode: string) =>
    request<any>(`/catalog/barcode/${barcode}`),
  downloadTemplate: (sector?: string, country?: string) => {
    const qs = new URLSearchParams();
    if (sector) qs.set('sector', sector);
    if (country) qs.set('country', country);
    return `${API_URL}/api/products/template/csv?${qs.toString()}`;
  }
};

export type { RestaurantServiceMode, RestaurantServiceSettings };

export type ProductModifierOption = {
  id: string;
  name: string;
  price_delta: number;
  linked_product_id?: string | null;
  linked_quantity?: number | null;
};

export type ProductModifierGroup = {
  id: string;
  name: string;
  required?: boolean;
  multi_select?: boolean;
  options: ProductModifierOption[];
};

export type ProductComboComponent = {
  id: string;
  label: string;
  required?: boolean;
  product_ids: string[];
};

// User Features (production/restaurant mode detection)
export const userFeatures = {
  get: () => request<{
    has_production: boolean;
    is_restaurant: boolean;
    sector: string;
    sector_label: string;
    food_profile?: string | null;
    restaurant_service_mode?: RestaurantServiceMode | null;
    kitchen_urgency_minutes?: number | null;
    restaurant_settings?: RestaurantServiceSettings | null;
    uses_tables?: boolean;
    uses_reservations?: boolean;
    uses_kitchen?: boolean;
    shows_stock_alerts?: boolean;
    shows_crm?: boolean;
    shows_stock_inventory?: boolean;
    has_staff_operators?: boolean;
    staff_count?: number;
    staff_limit?: number;
    effective_plan?: string;
    web_consultation_only?: boolean;
    mobile_money?: { available: boolean; wave: boolean; wave_qr?: boolean; orange_money: boolean; orange_qr: boolean };
  }>('/user/features'),
  updateRestaurantSettings: (data: Partial<RestaurantServiceSettings>) => request<{
    has_production: boolean;
    is_restaurant: boolean;
    sector: string;
    sector_label: string;
    food_profile?: string | null;
    restaurant_service_mode?: RestaurantServiceMode | null;
    kitchen_urgency_minutes?: number | null;
    restaurant_settings?: RestaurantServiceSettings | null;
  }>('/user/restaurant-settings', { method: 'PUT', body: data }),
};

// Recipes (Production Module)
export type RecipeIngredient = {
  product_id: string;
  name?: string;
  quantity: number;
  unit: string;
};

export type Recipe = {
  recipe_id: string;
  store_id: string;
  name: string;
  category?: string;
  recipe_type?: 'prep' | 'service';
  menu_product_id?: string;
  output_product_id?: string;
  output_quantity: number;
  output_unit: string;
  ingredients: RecipeIngredient[];
  prep_time_min: number;
  instructions?: string;
  waste_percent: number;
  labor_cost: number;
  energy_cost: number;
  computed_cost: number;
  total_cost: number;
  margin_percent: number;
  image_url?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type RecipeCreate = {
  name: string;
  category?: string;
  recipe_type?: 'prep' | 'service';
  menu_product_id?: string;
  output_product_id?: string;
  output_quantity?: number;
  output_unit?: string;
  ingredients: RecipeIngredient[];
  prep_time_min?: number;
  instructions?: string;
  waste_percent?: number;
  labor_cost?: number;
  energy_cost?: number;
  image_url?: string;
};

export type FeasibilityResult = {
  max_batches: number;
  limiting_ingredient: string | null;
  details: { product_id: string; name: string; available: number; needed_per_batch: number; unit: string; max_batches: number }[];
};

export const recipes = {
  list: () => request<Recipe[]>('/recipes'),
  get: (id: string) => request<Recipe>(`/recipes/${id}`),
  create: (data: RecipeCreate) => request<Recipe>('/recipes', { method: 'POST', body: data }),
  update: (id: string, data: Partial<RecipeCreate>) => request<Recipe>(`/recipes/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/recipes/${id}`, { method: 'DELETE' }),
  feasibility: (id: string) => request<FeasibilityResult>(`/recipes/${id}/feasibility`),
};

// Production Orders
export type ProductionOrder = {
  order_id: string;
  store_id: string;
  recipe_id: string;
  recipe_name: string;
  batch_multiplier: number;
  planned_output: number;
  actual_output?: number;
  output_product_id?: string;
  output_unit: string;
  status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  planned_date: string;
  started_at?: string;
  completed_at?: string;
  ingredients_consumed: {
    product_id: string;
    name: string;
    planned_qty: number;
    actual_qty?: number;
    unit: string;
    unit_cost: number;
  }[];
  total_material_cost: number;
  waste_quantity: number;
  notes?: string;
  created_by: string;
  created_at: string;
};

export type ProductionDashboard = {
  today_productions: number;
  month_productions: number;
  month_cost: number;
  month_produced: number;
  waste_percent: number;
  active_recipes: number;
  in_progress: number;
};

export const production = {
  listOrders: (status?: string, limit = 50) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    qs.set('limit', limit.toString());
    return request<ProductionOrder[]>(`/production/orders?${qs.toString()}`);
  },
  createOrder: (recipeId: string, batchMultiplier = 1, notes?: string) =>
    request<ProductionOrder>('/production/orders', {
      method: 'POST',
      body: { recipe_id: recipeId, batch_multiplier: batchMultiplier, notes },
    }),
  startOrder: (orderId: string) =>
    request<ProductionOrder>(`/production/orders/${orderId}/start`, { method: 'PUT' }),
  completeOrder: (orderId: string, actualOutput: number, wasteQuantity = 0) =>
    request<ProductionOrder>(`/production/orders/${orderId}/complete`, {
      method: 'PUT',
      body: { actual_output: actualOutput, waste_quantity: wasteQuantity },
    }),
  cancelOrder: (orderId: string) =>
    request<ProductionOrder>(`/production/orders/${orderId}/cancel`, { method: 'PUT' }),
  dashboard: () => request<ProductionDashboard>('/production/dashboard'),
};

// Stores
export const stores = {
  list: () => request<Store[]>('/stores'),
  create: (data: StoreCreate) => request<Store>('/stores', { method: 'POST', body: data }),
  update: (id: string, data: {
    name?: string;
    address?: string;
    currency?: string;
    store_notification_contacts?: {
      default: string[];
      stock: string[];
      procurement: string[];
      finance: string[];
      crm: string[];
      operations: string[];
      billing: string[];
    };
    receipt_business_name?: string;
    receipt_footer?: string;
    invoice_business_name?: string;
    invoice_business_address?: string;
    invoice_label?: string;
    invoice_prefix?: string;
    invoice_footer?: string;
    invoice_payment_terms?: string;
    invoice_country_code?: string | null;
    invoice_legal_form?: string | null;
    invoice_capital?: string | null;
    invoice_siren?: string | null;
    invoice_siret?: string | null;
    invoice_vat_number?: string | null;
    invoice_ninea?: string | null;
    invoice_rccm_number?: string | null;
    invoice_rccm_place?: string | null;
    invoice_entreprenant_declaration?: string | null;
    invoice_entreprenant_exempt?: boolean | null;
    invoice_registry_label?: string | null;
    invoice_registry_id?: string | null;
    invoice_tax_regime?: string | null;
    invoice_vat_franchise?: boolean | null;
    invoice_vat_on_debits?: boolean | null;
    invoice_operation_nature?: string | null;
    invoice_late_penalty_terms?: string | null;
    invoice_early_discount_terms?: string | null;
    invoice_payment_due_days?: number | null;
    invoice_exemption_reference?: string | null;
    invoice_specific_tax_mention?: string | null;
    terminals?: string[];
  }) => request<Store>(`/stores/${id}`, { method: 'PUT', body: data }),
  setActive: (storeId: string) => request<User>('/auth/active-store', { method: 'PUT', body: { store_id: storeId } }),
};

// Categories
export const categories = {
  list: () => request<Category[]>('/categories'),
  create: (data: { name: string; color?: string; icon?: string }) =>
    request<Category>('/categories', { method: 'POST', body: data }),
  update: (id: string, data: { name: string; color?: string; icon?: string }) =>
    request<Category>(`/categories/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) =>
    request<{ message: string }>(`/categories/${id}`, { method: 'DELETE' }),
};

export const projects = {
  list: () => request<Project[]>('/projects'),
  dashboard: () => request<ProjectDashboard>('/projects/dashboard'),
  create: (data: ProjectCreate) =>
    request<Project>('/projects', { method: 'POST', body: data }),
  update: (id: string, data: Partial<ProjectCreate>) =>
    request<Project>(`/projects/${id}`, { method: 'PUT', body: data }),
  complete: (id: string) =>
    request<Project>(`/projects/${id}/complete`, { method: 'POST' }),
  allocateMaterial: (projectId: string, dataOrProductId: ProjectAllocatePayload | string, quantity?: number, corps_metier?: string) => {
    const body: ProjectAllocatePayload = typeof dataOrProductId === 'string'
      ? { product_id: dataOrProductId, quantity: quantity ?? 0, corps_metier }
      : dataOrProductId;
    return request<Project>(`/projects/${projectId}/materials`, { method: 'POST', body });
  },
  addLabor: (projectId: string, dataOrName: ProjectLaborPayload | string, role?: string, days?: number, daily_rate?: number, corps_metier?: string) => {
    const body: ProjectLaborPayload = typeof dataOrName === 'string'
      ? {
          name: dataOrName,
          role,
          days: days ?? 0,
          daily_rate: daily_rate ?? 0,
          corps_metier,
        }
      : dataOrName;
    return request<Project>(`/projects/${projectId}/labor`, { method: 'POST', body });
  },
  addSituation: (projectId: string, dataOrLabel: ProjectSituationPayload | string, percent?: number, amount?: number, notes?: string) => {
    const body: ProjectSituationPayload = typeof dataOrLabel === 'string'
      ? {
          label: dataOrLabel,
          percent: percent ?? 0,
          amount: amount ?? 0,
          notes,
        }
      : dataOrLabel;
    return request<Project>(`/projects/${projectId}/situations`, { method: 'POST', body });
  },
  addDevisItem: (projectId: string, data: ProjectDevisPayload) =>
    request<Project>(`/projects/${projectId}/devis`, { method: 'POST', body: data }),
  addJournalEntry: (projectId: string, data: ProjectJournalPayload) =>
    request<Project>(`/projects/${projectId}/journal`, { method: 'POST', body: data }),
  addSubcontractor: (projectId: string, data: ProjectSubcontractorPayload) =>
    request<Project>(`/projects/${projectId}/subcontractors`, { method: 'POST', body: data }),
  paySubcontractor: (projectId: string, subId: string, data: ProjectSubcontractorPaymentPayload) =>
    request<Project>(`/projects/${projectId}/subcontractors/${subId}/payments`, { method: 'POST', body: data }),
  addPhase: (projectId: string, data: ProjectPhasePayload) =>
    request<Project>(`/projects/${projectId}/phases`, { method: 'POST', body: data }),
  updatePhase: (projectId: string, phaseId: string, data: Partial<ProjectPhasePayload>) =>
    request<Project>(`/projects/${projectId}/phases/${phaseId}`, { method: 'PUT', body: data }),
};

// Stock
export const stock = {
  createMovement: (data: StockMovementCreate) =>
    request<StockMovement>('/stock/movement', { method: 'POST', body: data }),
  reverseMovement: (movementId: string) =>
    request<StockMovement>(`/stock/movement/${movementId}/reverse`, { method: 'POST' }),
  transfer: (data: { product_id: string; from_store_id: string; to_store_id: string; quantity: number; note?: string }) =>
    request<{ message: string }>('/stock/transfer', { method: 'POST', body: data }),
  reverseTransfer: (data: { product_id: string; from_store_id: string; to_store_id: string; quantity: number; note?: string }) =>
    request<{ message: string }>('/stock/transfer/reverse', { method: 'POST', body: data }),
  getTransfers: (skip = 0, limit = 50) =>
    request<{ items: any[]; total: number }>(`/stock/transfers?skip=${skip}&limit=${limit}`),
  getMovements: (productId?: string, days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (productId) qs.set('product_id', productId);
    if (days) qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<StockMovement>>(`/stock/movements?${qs.toString()}`);
  },
};

// Alerts
export const alerts = {
  list: (skip = 0, limit = 50) =>
    request<PaginatedResponse<Alert> & { unread: number }>(`/alerts?skip=${skip}&limit=${limit}`),
  markRead: (id: string) =>
    request<{ message: string }>(`/alerts/${id}/read`, { method: 'PUT' }),
  dismiss: (id: string) =>
    request<{ message: string }>(`/alerts/${id}/dismiss`, { method: 'PUT' }),
  clearDismissed: () =>
    request<{ message: string }>('/alerts/dismissed', { method: 'DELETE' }),
};

// Alert Rules
export const alertRules = {
  list: () => request<AlertRule[]>('/alert-rules'),
  create: (data: AlertRuleCreate) => request<AlertRule>('/alert-rules', { method: 'POST', body: data }),
  update: (id: string, data: AlertRuleCreate) => request<AlertRule>(`/alert-rules/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/alert-rules/${id}`, { method: 'DELETE' }),
};

// Dashboard
export const dashboard = {
  get: () => request<DashboardData>('/dashboard'),
};

// Statistics
export const statistics = {
  get: () => request<StatisticsData>('/statistics'),
};

export const analytics = {
  getStoreComparison: (params?: {
    days?: number;
    store_id?: string;
    category_id?: string;
    supplier_id?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.days) qs.set('days', String(params.days));
    if (params?.store_id) qs.set('store_id', params.store_id);
    if (params?.category_id) qs.set('category_id', params.category_id);
    if (params?.supplier_id) qs.set('supplier_id', params.supplier_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AnalyticsStoreComparison>(`/analytics/stores/compare${suffix}`);
  },
};

// Settings
export const settings = {
  get: () => request<UserSettings>('/settings'),
  update: (data: Partial<UserSettings>) =>
    request<UserSettings>('/settings', { method: 'PUT', body: data }),
};

// Suppliers
export const suppliers = {
  list: (skip = 0, limit = 50, search?: string) => {
    const qs = new URLSearchParams();
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    if (search) qs.set('search', search);
    return request<PaginatedResponse<Supplier>>(`/suppliers?${qs.toString()}`);
  },
  get: (id: string) => request<Supplier>(`/suppliers/${id}`),
  create: (data: SupplierCreate) =>
    request<Supplier>('/suppliers', { method: 'POST', body: data }),
  update: (id: string, data: SupplierCreate) =>
    request<Supplier>(`/suppliers/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) =>
    request<{ message: string }>(`/suppliers/${id}`, { method: 'DELETE' }),
  getProducts: (supplierId: string) =>
    request<SupplierProductLink[]>(`/suppliers/${supplierId}/products`),
  getStats: (id: string) => request<SupplierStats>(`/suppliers/${id}/stats`),
  getPriceHistory: (id: string) => request<any[]>(`/suppliers/${id}/price-history`),
  getInvoices: (id: string) => request<SupplierInvoice[]>(`/suppliers/${id}/invoices`),
  createInvoice: (id: string, data: Partial<SupplierInvoice>) =>
    request<SupplierInvoice>(`/suppliers/${id}/invoices`, { method: 'POST', body: data }),
  getLogs: (id: string) => request<SupplierCommunicationLog[]>(`/suppliers/${id}/logs`),
  createLog: (id: string, data: SupplierLogCreate) =>
    request<SupplierCommunicationLog>(`/suppliers/${id}/logs`, { method: 'POST', body: data }),
  getInvitationLink: (id: string) =>
    request<SupplierInvitationState>(`/suppliers/${id}/invitation-link`),
  resendInvitation: (id: string) =>
    request<SupplierInvitationState & { message: string }>(`/suppliers/${id}/resend-invitation`, { method: 'POST' }),
  // Doublons : alerte motivée, puis fusion dans une seule fiche.
  duplicates: () =>
    request<{ items: SupplierDuplicate[] }>('/suppliers/duplicates'),
  merge: (id: string, duplicateId: string) =>
    request<{ message: string; supplier: Supplier }>(`/suppliers/${id}/merge`, {
      method: 'POST', body: { duplicate_id: duplicateId },
    }),
};

// Supplier-Product links
export const supplierProducts = {
  list: (productId?: string) => {
    const qs = new URLSearchParams();
    if (productId) qs.set('product_id', productId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<SupplierProduct[]>(`/supplier-products${suffix}`);
  },
  link: (data: SupplierProductCreate) =>
    request<SupplierProduct>('/supplier-products', { method: 'POST', body: data }),
  update: (linkId: string, data: SupplierProductUpdate) =>
    request<SupplierProduct>(`/supplier-products/${linkId}`, { method: 'PUT', body: data }),
  unlink: (linkId: string) =>
    request<{ message: string }>(`/supplier-products/${linkId}`, { method: 'DELETE' }),
};

// Orders
export const orders = {
  list: (status?: string, supplierId?: string, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (supplierId) qs.set('supplier_id', supplierId);
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<OrderWithDetails>>(`/orders?${qs.toString()}`);
  },
  get: (id: string) => request<OrderFull>(`/orders/${id}`),
  create: (data: OrderCreate) =>
    request<{ message: string; order_id: string }>('/orders', { method: 'POST', body: data }),
  updateStatus: (id: string, status: string) =>
    request<{ message: string }>(`/orders/${id}/status`, { method: 'PUT', body: { status } }),
  delete: (id: string) =>
    request<{ message: string }>(`/orders/${id}`, { method: 'DELETE' }),
  receivePartial: (orderId: string, items: PartialDeliveryItemInput[], notes?: string) =>
    request<{ message: string; status: string; received_items: Record<string, number> }>(
      `/orders/${orderId}/receive-partial`,
      {
        method: 'PUT',
        body: { items, notes },
        headers: { 'X-Idempotency-Key': generateIdempotencyKey() }
      }
    ),
  getFilterSuppliers: () => request<any[]>('/orders/filter-suppliers'),
  // Bon de commande prêt à envoyer depuis l'écran de la commande.
  purchaseOrder: (orderId: string) =>
    request<{ order_id: string; text: string; delivery: SupplierDeliveryDetail }>(
      `/orders/${orderId}/purchase-order`),
  suggestMatches: (orderId: string) =>
    request<{ suggestions: MatchSuggestion[] }>(`/orders/${orderId}/suggest-matches`, { method: 'POST' }),
  confirmDelivery: (orderId: string, mappings: DeliveryMappingItem[]) =>
    request<{ message: string; results: any[] }>(`/orders/${orderId}/confirm-delivery`, { method: 'POST', body: { mappings } }),
  mapProduct: (catalogId: string, productId: string) =>
    request<{ message: string }>('/orders/map-product', { method: 'POST', body: { catalog_id: catalogId, product_id: productId } }),
  // Dette partagée (bloc 3) : montant toujours explicite, jamais pré-rempli.
  getDebt: (orderId: string) => request<SupplierDebt>(`/orders/${orderId}/debt`),
  recordPayment: (orderId: string, data: { amount: number; method: string; note?: string }) =>
    request<{ message: string; debt: SupplierDebt }>(`/orders/${orderId}/payments`, {
      method: 'POST', body: data,
      headers: { 'X-Idempotency-Key': generateIdempotencyKey() },
    }),
  markPaid: (orderId: string, data: { amount: number; method: string; note?: string }) =>
    request<{ message: string; debt: SupplierDebt }>(`/orders/${orderId}/mark-paid`, {
      method: 'POST', body: data,
      headers: { 'X-Idempotency-Key': generateIdempotencyKey() },
    }),
  getCreditNotes: (orderId: string) =>
    request<{ items: (CreditNote & { available_amount: number })[] }>(`/orders/${orderId}/credit-notes`),
  applyCreditNote: (orderId: string, creditNoteId: string, amount: number) =>
    request<{ message: string; debt: SupplierDebt }>(
      `/orders/${orderId}/credit-notes/${creditNoteId}/apply`, {
        method: 'POST', body: { amount },
        headers: { 'X-Idempotency-Key': generateIdempotencyKey() },
      }),
  proposePrice: (orderId: string, itemId: string, newUnitPrice: number, note?: string) =>
    request<SupplierPriceChange>(`/orders/${orderId}/items/${itemId}/price-proposals`, {
      method: 'POST', body: { new_unit_price: newUnitPrice, note },
    }),
  decidePrice: (orderId: string, changeId: string, accept: boolean) =>
    request<SupplierPriceChange & { debt: SupplierDebt }>(
      `/orders/${orderId}/price-proposals/${changeId}/decision`,
      { method: 'POST', body: { accept } }),
};

// Returns & Credit Notes
export const returns = {
  create: (data: ReturnCreate) =>
    request<ReturnData>('/returns', { method: 'POST', body: data }),
  list: (type?: string, status?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (type) qs.set('type', type);
    if (status) qs.set('status', status);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<ReturnData>>(`/returns?${qs.toString()}`);
  },
  get: (id: string) => request<ReturnData>(`/returns/${id}`),
  complete: (id: string) =>
    request<{ message: string; credit_note: CreditNote }>(`/returns/${id}/complete`, { method: 'PUT' }),
};

export const creditNotes = {
  list: (status?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<CreditNote>>(`/credit-notes?${qs.toString()}`);
  },
};

// Supplier Profile (CAS 1)
export const supplierProfile = {
  get: () => request<SupplierProfileData>('/supplier/profile'),
  create: (data: SupplierProfileCreate) => request<SupplierProfileData>('/supplier/profile', { method: 'POST', body: data }),
  update: (data: SupplierProfileCreate) => request<SupplierProfileData>('/supplier/profile', { method: 'PUT', body: data }),
};

// Supplier Catalog (CAS 1)
export const supplierCatalog = {
  list: () => request<CatalogProductData[]>('/supplier/catalog'),
  create: (data: CatalogProductCreate) => request<CatalogProductData>('/supplier/catalog', { method: 'POST', body: data }),
  bulkCreate: (items: CatalogProductCreate[]) =>
    request<{ count: number; errors?: { index: number; error: string }[] }>('/supplier/catalog/bulk-create', {
      method: 'POST',
      body: { items },
    }),
  update: (id: string, data: CatalogProductCreate) => request<CatalogProductData>(`/supplier/catalog/${id}`, { method: 'PUT', body: data }),
  bulkUpdate: (items: { catalog_id: string; name?: string; price?: number; stock_available?: number; available?: boolean }[]) =>
    request<{ updated: number; errors?: { catalog_id: string; error: string }[] }>('/supplier/catalog/bulk-update', {
      method: 'PUT',
      body: { items },
    }),
  duplicate: (id: string) => request<CatalogProductData>(`/supplier/catalog/${id}/duplicate`, { method: 'POST' }),
  delete: (id: string) => request<{ message: string }>(`/supplier/catalog/${id}`, { method: 'DELETE' }),
  bulkDelete: (catalogIds: string[]) =>
    request<{ deleted: number }>('/supplier/catalog/bulk-delete', {
      method: 'POST',
      body: { catalog_ids: catalogIds },
    }),
  parseImport: (formData: FormData) =>
      request<any>('/supplier/catalog/import/parse', {
        method: 'POST',
      body: formData,
    }),
  confirmImport: (data: { importData: any[]; mapping: Record<string, string>; fileName?: string; publicationStatus?: string }) =>
    request<{ message: string; count: number; errors?: any[] }>('/supplier/catalog/import/confirm', {
      method: 'POST',
      body: data,
    }),
};

// Supplier Dashboard (CAS 1)
export const supplierDashboard = {
  get: () => request<SupplierDashboardData>('/supplier/dashboard'),
  getRatings: () => request<any[]>('/supplier/ratings'),
  onboarding: () => request<SupplierOnboarding>('/supplier/onboarding'),
};

// Relation fournisseur (bloc 2) : rattachement après vérification et
// consentement, notifications des deux côtés.
export type SupplierInvitationState = {
  invitation_state: 'none' | 'sent' | 'pending_verification' | 'accepted' | 'expired';
  linked?: boolean;
  link?: string;
  invitation_sent_at?: string | null;
  invitation_expires_at?: string | null;
  invitation_accepted_at?: string | null;
  email_sent?: boolean;
};

export type SupplierLinkRequest = {
  supplier_id: string;
  fiche_name?: string;
  merchant_name: string;
  store_name?: string | null;
  invitation_state: string;
  created_at?: string;
};

export type SupplierNotification = {
  notification_id: string;
  event: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  is_read: boolean;
  created_at: string;
};

export const supplierRelation = {
  linkRequests: () =>
    request<{ items: SupplierLinkRequest[]; total: number }>('/supplier/link-requests'),
  acceptLinkRequest: (supplierId: string) =>
    request<{ message: string; invitation_state: string }>(
      `/supplier/link-requests/${supplierId}/accept`,
      { method: 'POST', body: { consent: true } }),
  declineLinkRequest: (supplierId: string) =>
    request<{ message: string }>(`/supplier/link-requests/${supplierId}/decline`, { method: 'POST' }),
  acceptInvitation: (token: string) =>
    request<{ message: string; invitation_state: string }>('/supplier/invitations/accept', {
      method: 'POST', body: { token, consent: true },
    }),
  notifications: (unreadOnly = false) =>
    request<{ items: SupplierNotification[]; unread: number }>(
      `/supplier-notifications${unreadOnly ? '?unread_only=true' : ''}`),
  markNotificationRead: (notificationId: string) =>
    request<{ message: string }>(`/supplier-notifications/${notificationId}/read`, { method: 'POST' }),
};

// Supplier Orders received (CAS 1)
export const supplierOrders = {
  list: (status?: string, shopkeeperUserId?: string, startDate?: string, endDate?: string) =>
    request<SupplierOrderData[]>(`/supplier/orders?${status ? `status=${status}&` : ''}${shopkeeperUserId ? `shopkeeper_user_id=${shopkeeperUserId}&` : ''}${startDate ? `start_date=${startDate}&` : ''}${endDate ? `end_date=${endDate}` : ''}`),
  getClients: () => request<any[]>('/supplier/clients'),
  updateStatus: (orderId: string, status: string) =>
    request<any>(`/supplier/orders/${orderId}/status`, {
      method: 'PUT',
      body: { status },
    }),
  getDebt: (orderId: string) => request<SupplierDebt>(`/supplier/orders/${orderId}/debt`),
  recordPayment: (orderId: string, data: { amount: number; method: string; note?: string }) =>
    request<{ message: string; debt: SupplierDebt }>(`/supplier/orders/${orderId}/payments`, {
      method: 'POST', body: data,
      headers: { 'X-Idempotency-Key': generateIdempotencyKey() },
    }),
  markPaid: (orderId: string, data: { amount: number; method: string; note?: string }) =>
    request<{ message: string; debt: SupplierDebt }>(`/supplier/orders/${orderId}/mark-paid`, {
      method: 'POST', body: data,
      headers: { 'X-Idempotency-Key': generateIdempotencyKey() },
    }),
  proposePrice: (orderId: string, itemId: string, newUnitPrice: number, note?: string) =>
    request<SupplierPriceChange>(`/supplier/orders/${orderId}/items/${itemId}/price-proposals`, {
      method: 'POST', body: { new_unit_price: newUnitPrice, note },
    }),
  decidePrice: (orderId: string, changeId: string, accept: boolean) =>
    request<SupplierPriceChange & { debt: SupplierDebt }>(
      `/supplier/orders/${orderId}/price-proposals/${changeId}/decision`,
      { method: 'POST', body: { accept } }),
};

// Supplier Invoices (CAS 1)
export type SupplierInvoiceData = {
  invoice_id: string;
  supplier_user_id: string;
  order_id?: string | null;
  shopkeeper_user_id?: string | null;
  shopkeeper_name: string;
  client_name?: string | null;
  invoice_number: string;
  items: { name: string; description?: string; quantity: number; unit_price: number; total: number }[];
  total_amount: number;
  status: 'paid' | 'unpaid' | 'partial';
  due_date?: string | null;
  debt?: SupplierDebt;
  notes: string | null;
  invoice_business_name?: string | null;
  invoice_business_address?: string | null;
  invoice_label?: string | null;
  invoice_prefix?: string | null;
  invoice_footer?: string | null;
  invoice_payment_terms?: string | null;
  invoice_country_code?: string | null;
  invoice_legal_form?: string | null;
  invoice_capital?: string | null;
  invoice_siren?: string | null;
  invoice_siret?: string | null;
  invoice_vat_number?: string | null;
  invoice_ninea?: string | null;
  invoice_rccm_number?: string | null;
  invoice_rccm_place?: string | null;
  invoice_entreprenant_declaration?: string | null;
  invoice_entreprenant_exempt?: boolean | null;
  invoice_registry_label?: string | null;
  invoice_registry_id?: string | null;
  invoice_tax_regime?: string | null;
  invoice_vat_franchise?: boolean | null;
  invoice_vat_on_debits?: boolean | null;
  invoice_operation_nature?: string | null;
  invoice_late_penalty_terms?: string | null;
  invoice_early_discount_terms?: string | null;
  invoice_payment_due_days?: number | null;
  invoice_exemption_reference?: string | null;
  invoice_specific_tax_mention?: string | null;
  business_legal_lines?: string[];
  legal_mentions?: string[];
  created_at: string;
};

export const supplierInvoices = {
  list: () => request<SupplierInvoiceData[]>('/supplier/invoices'),
  create: (data: { order_id?: string; client_name?: string; invoice_number?: string; notes?: string; due_date?: string; items?: { description: string; quantity: number; unit_price: number }[] }) =>
    request<SupplierInvoiceData>('/supplier/invoices', { method: 'POST', body: data }),
  // « Payée » enregistre un vrai paiement : montant et moyen obligatoires.
  updateStatus: (invoiceId: string, status: string, amount?: number, method?: string) =>
    request<any>(`/supplier/invoices/${invoiceId}/status`, { method: 'PUT', body: { status, amount, method } }),
};

export type PushInstallationPayload = {
  installation_id: string;
  token: string;
  platform: string;
  locale?: string;
  language?: string;
  country_code?: string;
  timezone?: string;
  app_version?: string;
  has_account_history?: boolean;
};

// Notifications
export const notifications = {
  registerInstallation: (payload: PushInstallationPayload) =>
    rawRequest<{ message: string }>('/notifications/installations/register', { method: 'POST', body: payload }),
  registerToken: (token: string, metadata?: Partial<PushInstallationPayload>) =>
    request<{ message: string }>('/notifications/register-token', { method: 'POST', body: { ...(metadata || {}), token } }),
  // Renvoie le code HTTP : 401 signifie que ce compte mémorisé n'a plus de session valide.
  registerTokenWithAccessToken: async (token: string, accessToken: string, metadata?: Partial<PushInstallationPayload>) => {
    const response = await fetchWithAccessToken('/notifications/register-token', accessToken, {
      method: 'POST',
      body: { ...(metadata || {}), token },
    });
    return response.status;
  },
  unregisterDeviceWithAccessToken: async (token: string, accessToken: string) => {
    const response = await fetchWithAccessToken('/notifications/devices/unregister', accessToken, { method: 'POST', body: { token } });
    return response.status;
  },
  pruneDevice: (token: string, keepUserIds: string[]) =>
    request<{ removed_accounts: number }>('/notifications/devices/prune', { method: 'POST', body: { token, keep_user_ids: keepUserIds } }),
  testPush: () => request<{ message: string }>('/notifications/test-push', { method: 'POST' }),
};

// Marketplace (CAS 1)
export const marketplace = {
  searchSuppliers: (params?: { q?: string; category?: string; city?: string; min_rating?: number; verified_only?: boolean; country_code?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.append('q', params.q);
    if (params?.category) qs.append('category', params.category);
    if (params?.city) qs.append('city', params.city);
    if (params?.min_rating) qs.append('min_rating', params.min_rating.toString());
    if (params?.verified_only) qs.append('verified_only', 'true');
    if (params?.country_code) qs.append('country_code', params.country_code);
    return request<MarketplaceSupplier[]>(`/marketplace/suppliers?${qs.toString()}`);
  },
  getSupplier: (supplierUserId: string) => request<MarketplaceSupplierDetail>(`/marketplace/suppliers/${supplierUserId}`),
  searchProducts: (params?: { q?: string; category?: string; price_min?: number; price_max?: number; min_supplier_rating?: number }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.append('q', params.q || '');
    if (params?.category) qs.append('category', params.category);
    if (params?.price_min) qs.append('price_min', params.price_min.toString());
    if (params?.price_max) qs.append('price_max', params.price_max.toString());
    if (params?.min_supplier_rating) qs.append('min_supplier_rating', params.min_supplier_rating.toString());
    return request<MarketplaceCatalogProduct[]>(`/marketplace/search-products?${qs.toString()}`);
  }
};

// Activity Logs
export const activityLogs = {
  list: (skip = 0, limit = 50) =>
    request<PaginatedResponse<ActivityLog>>(`/activity-logs?skip=${skip}&limit=${limit}`),
};

// Replenishment
export const replenishment = {
  getSuggestions: () => request<ReplenishmentSuggestion[]>('/replenishment/suggestions'),
  automate: () => request<{ message: string; created_count: number; order_ids: string[] }>('/replenishment/automate', { method: 'POST' }),
};

// Admin & Support
export type SupportMessage = {
  message_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  created_at: string;
};

export type SupportTicket = {
  ticket_id: string;
  user_id: string;
  user_name: string;
  user_email?: string | null;
  subject: string;
  type?: string | null;
  priority?: string | null;
  plan?: string | null;
  support_surface?: string | null;
  request_type?: string | null;
  status: 'open' | 'pending' | 'in_progress' | 'resolved' | 'closed';
  messages: SupportMessage[];
  created_at: string;
  updated_at: string;
};

export type SystemHealth = {
  status: string;
  database: string;
  timestamp: string;
  version: string;
};

export type GlobalStats = {
  users: number;
  stores: number;
  products: number;
  sales: number;
  deleted_users?: number;
  inactive_users?: number;
  total_revenue: number;
  last_updated: string;
};

export type DetailedStats = {
  users_by_role: Record<string, number>;
  users_by_country?: Record<string, number>;
  users_by_plan?: Record<string, number>;
  recent_signups: number;
  signups_today?: number;
  trials_expiring_soon?: number;
  top_stores: { store_id: string; name: string; revenue: number; sales_count: number }[];
  revenue_today: number;
  revenue_week: number;
  revenue_month: number;
  open_tickets: number;
  low_stock_count: number;
};

export type StoreAdmin = {
  store_id: string;
  name: string;
  user_id: string;
  owner_name: string;
  owner_email: string;
  product_count: number;
  total_revenue: number;
  sales_count: number;
  created_at: string;
};

export type AnalyticsStoreComparisonRow = {
  store_id: string;
  store_name: string;
  address?: string;
  active: boolean;
  revenue: number;
  previous_revenue: number;
  revenue_delta: number;
  gross_profit: number;
  sales_count: number;
  previous_sales_count: number;
  sales_count_delta: number;
  average_ticket: number;
  stock_turnover_ratio: number;
  stock_value: number;
  low_stock_count: number;
  out_of_stock_count: number;
  dormant_products_count: number;
  total_products: number;
};

export type AnalyticsStoreComparison = {
  currency: string;
  days: number;
  totals: {
    store_count: number;
    revenue: number;
    previous_revenue: number;
    revenue_delta: number;
    gross_profit: number;
    sales_count: number;
    average_ticket: number;
    stock_turnover_ratio: number;
    stock_value: number;
    low_stock_count: number;
    out_of_stock_count: number;
    dormant_products_count: number;
    total_products: number;
  };
  stores: AnalyticsStoreComparisonRow[];
};

export const admin = {
  // Global
  getHealth: () => request<SystemHealth>('/admin/health'),
  getLeads: () => request<{ contacts: any[]; subscribers: any[] }>('/public/leads'),
  getGlobalStats: () => request<GlobalStats>('/admin/stats'),
  getDetailedStats: () => request<DetailedStats>('/admin/stats/detailed'),
  getOnboardingStats: (days = 30) => request<any>(`/admin/stats/onboarding?days=${days}`),
  getOtpStats: (days = 30) => request<any>(`/admin/stats/otp?days=${days}`),
  getEnterpriseSignupStats: (days = 30) => request<any>(`/admin/stats/enterprise-signups?days=${days}`),
  getConversionStats: () => request<any>('/admin/stats/conversion'),
  getSubscriptionsOverview: (days = 30) => request<any>(`/admin/subscriptions/overview?days=${days}`),
  getDemoSessionsOverview: (days = 30) => request<any>(`/admin/demo-sessions/overview?days=${days}`),
  listDemoSessions: (params?: { search?: string; status?: string; demo_type?: string; surface?: string; skip?: number; limit?: number }) => {
    const query = new URLSearchParams(params as any || {}).toString();
    return request<{ items: any[]; total: number }>(`/admin/demo-sessions${query ? `?${query}` : ''}`);
  },
  listSubscriptionAccounts: (params?: { search?: string; status?: string; plan?: string; provider?: string; country_code?: string; skip?: number; limit?: number }) => {
    const query = new URLSearchParams(params as any || {}).toString();
    return request<{ items: any[]; total: number }>(`/admin/subscriptions/accounts${query ? `?${query}` : ''}`);
  },
  listSubscriptionEvents: (params?: { provider?: string; event_type?: string; source?: string; account_id?: string; status?: string; skip?: number; limit?: number }) => {
    const query = new URLSearchParams(params as any || {}).toString();
    return request<{ items: any[]; total: number }>(`/admin/subscriptions/events${query ? `?${query}` : ''}`);
  },
  getSubscriptionAlerts: () => request<any>('/admin/subscriptions/alerts'),
  grantSubscriptionGrace: (accountId: string, days = 7, note?: string) =>
    request<any>(`/admin/subscriptions/${accountId}/grace?days=${days}`, { method: 'POST', body: { note } }),
  enableSubscriptionReadOnly: (accountId: string, note?: string) =>
    request<any>(`/admin/subscriptions/${accountId}/read-only?enabled=true`, { method: 'POST', body: { note } }),
  disableSubscriptionReadOnly: (accountId: string, note?: string) =>
    request<any>(`/admin/subscriptions/${accountId}/read-only?enabled=false`, { method: 'POST', body: { note } }),
  listVerificationEvents: (params?: { type?: string; provider?: string; channel?: string; skip?: number; limit?: number }) => {
    const query = new URLSearchParams(params as any || {}).toString();
    return request<{ items: any[]; total: number }>(`/admin/verification-events${query ? `?${query}` : ''}`);
  },

  // Modules
  listUsers: (skip = 0, limit = 100) => request<User[]>(`/admin/users?skip=${skip}&limit=${limit}`),
  listStores: (skip = 0, limit = 50) => request<{ items: StoreAdmin[]; total: number }>(`/admin/stores?skip=${skip}&limit=${limit}`),
  listAllProducts: (params: { category_id?: string; min_stock?: number; search?: string; skip?: number; limit?: number }) => {
    const cleanParams: any = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') cleanParams[k] = v;
    });
    const query = new URLSearchParams(cleanParams).toString();
    return request<{ items: Product[]; total: number }>(`/admin/products?${query}`);
  },
  deleteProduct: (productId: string) => request<{ message: string }>(`/admin/products/${productId}`, { method: 'DELETE' }),
  toggleProduct: (productId: string) => request<{ product_id: string; is_active: boolean }>(`/admin/products/${productId}/toggle`, { method: 'PUT' }),
  listAllCustomers: (params: { search?: string; skip?: number; limit?: number }) => {
    const cleanParams: any = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') cleanParams[k] = v;
    });
    const query = new URLSearchParams(cleanParams).toString();
    return request<{ items: Customer[]; total: number }>(`/admin/customers?${query}`);
  },
  listLogs: (module?: string, skip = 0, limit = 100) =>
    request<ActivityLog[]>(`/admin/logs?${module ? `module=${module}&` : ''}skip=${skip}&limit=${limit}`),

  // User management
  toggleUser: (userId: string) =>
    request<{ user_id: string; is_active: boolean }>(`/admin/users/${userId}/toggle`, { method: 'PUT' }),
  setAccountPlan: (userId: string, plan: string) =>
    request<{ status: string; user_id: string; account_id: string; previous_plan: string; plan: string }>(`/admin/users/${encodeURIComponent(userId)}/plan`, { method: 'PUT', body: { plan } }),
  deleteUser: (email: string) =>
    request<{ status: string; deleted_email: string; details: Record<string, number> }>(`/admin/users?email=${encodeURIComponent(email)}`, { method: 'DELETE' }),

  // Support
  listTickets: (status?: string) => request<SupportTicket[]>(`/admin/support/tickets${status ? `?status=${status}` : ''}`),
  replyTicket: (ticketId: string, content: string) =>
    request<SupportTicket>(`/admin/support/tickets/${ticketId}/reply`, { method: 'POST', body: { content } }),
  closeTicket: (ticketId: string) =>
    request<{ message: string }>(`/admin/support/tickets/${ticketId}/close`, { method: 'POST' }),
  assistTicket: (ticketId: string) =>
    request<AuthResponse>(`/admin/support/tickets/${ticketId}/assist`, { method: 'POST' }),

  // Disputes
  listDisputes: (params?: { status?: string; type?: string; skip?: number; limit?: number }) => {
    const query = new URLSearchParams(params as any || {}).toString();
    return request<{ items: any[]; total: number }>(`/admin/disputes?${query}`);
  },
  replyDispute: (disputeId: string, content: string) =>
    request<any>(`/admin/disputes/${disputeId}/reply`, { method: 'POST', body: { content } }),
  updateDisputeStatus: (disputeId: string, status: string, resolution?: string, admin_notes?: string) =>
    request<{ message: string }>(`/admin/disputes/${disputeId}/status`, { method: 'PUT', body: { status, resolution, admin_notes } }),
  getDisputeStats: () => request<{ total: number; open: number; investigating: number; resolved: number; rejected: number; by_type: Record<string, number> }>('/admin/disputes/stats'),

  // Communication
  sendMessage: (data: {
    title: string;
    content: string;
    type?: string;
    target?: string;
    channels?: ('in_app' | 'push' | 'email')[];
    installation_language?: string;
    installation_country_code?: string;
    installation_platform?: string;
    deeplink?: Record<string, string>;
    action_link?: AdminMessageActionLink;
  }) =>
    request<{ message_id: string; sent: boolean; delivery?: any }>('/admin/messages/send', { method: 'POST', body: data }),
  suggestNotificationMessage: (data: {
    objective: string;
    target?: string;
    language?: string;
    country_code?: string;
    tone?: string;
    current_title?: string;
    current_content?: string;
  }) =>
    request<{ title: string; content: string; destination: string; rationale?: string }>('/admin/messages/suggest', { method: 'POST', body: data }),
  listMessages: (type?: string, skip = 0, limit = 50) => {
    const params = type ? `type=${type}&skip=${skip}&limit=${limit}` : `skip=${skip}&limit=${limit}`;
    return request<{ items: any[]; total: number }>(`/admin/messages?${params}`);
  },

  // Security
  listSecurityEvents: (type?: string, skip = 0, limit = 100) => {
    const params = type ? `type=${type}&skip=${skip}&limit=${limit}` : `skip=${skip}&limit=${limit}`;
    return request<{ items: any[]; total: number }>(`/admin/security/events?${params}`);
  },
  getSecurityStats: () => request<{ total_events: number; failed_logins_24h: number; failed_logins_7d: number; successful_logins_24h: number; password_changes_7d: number; blocked_users: number }>('/admin/security/stats'),
  getActiveSessions: () => request<any[]>('/admin/security/sessions'),

  // Comm
  broadcast: (message: string, title?: string) =>
    request<{ sent_to: number; message?: string; title?: string; delivery?: any }>('/admin/broadcast', { method: 'POST', body: { message, title } }),

  // Data Explorer
  getCollections: () => request<CollectionInfo[]>('/admin/collections'),
  getCollectionData: (name: string, skip: number, limit: number, search?: string) => {
    return request<CollectionData>(`/admin/collections/${name}?skip=${skip}&limit=${limit}${search ? `&search=${encodeURIComponent(search)}` : ''}`);
  },
  updateCGU: (content: string) => request<{ message: string }>('/admin/cgu', { method: 'POST', body: { content } }),
  updatePrivacy: (content: string) => request<{ message: string }>('/admin/privacy', { method: 'POST', body: { content } }),
};

export const system = {
  getCGU: (lang?: string) => request<{ content: string; updated_at: string }>(`/cgu${lang ? `?lang=${lang}` : ''}`),
  getPrivacy: (lang?: string) => request<{ content: string; updated_at: string }>(`/privacy${lang ? `?lang=${lang}` : ''}`),
};



// Consentement WhatsApp Stockman : opt-in explicite dans Réglages → Support,
// désactivé par défaut, jamais recueilli à l'inscription.
export const whatsappConsent = {
  get: () => request<{ enabled: boolean; configured: boolean; consent: any; consent_text: string; consent_text_version: string; phone?: string | null }>('/whatsapp/consent'),
  update: (accepted: boolean, source: string) =>
    request<{ consent: any }>('/whatsapp/consent', { method: 'PUT', body: { accepted, source } }),
};

export const support = {
  createTicket: (subject: string, message: string, metadata: Record<string, string> = {}) =>
    request<SupportTicket>('/support/tickets', { method: 'POST', body: { subject, message, ...metadata } }),
  getMyTickets: () =>
    request<SupportTicket[]>('/support/tickets/mine'),
  replyTicket: (ticketId: string, content: string) =>
    request<SupportTicket>(`/support/tickets/${ticketId}/reply`, { method: 'POST', body: { content } }),
};

export const ai = {
  support: (message: string, history: any[], language: string = 'fr') =>
    request<{ response: string }>('/ai/support', {
      method: 'POST',
      body: { message, history, language, platform: 'mobile' },
    }),
  getHistory: () => request<{ messages: { role: string; content: string; timestamp: string }[] }>('/ai/history'),
  clearHistory: () => request<{ message: string }>('/ai/history', { method: 'DELETE' }),
  suggestCategory: (productName: string, language: string = 'fr') =>
    request<{ category: string; subcategory: string }>('/ai/suggest-category', {
      method: 'POST',
      body: { product_name: productName, language },
    }),
  generateDescription: (productName: string, category?: string, subcategory?: string, language: string = 'fr') =>
    request<{ description: string }>('/ai/generate-description', {
      method: 'POST',
      body: { product_name: productName, category, subcategory, language },
    }),
  dailySummary: (language: string = 'fr') =>
    request<{ summary: string }>(`/ai/daily-summary?lang=${language}`),
  detectAnomalies: (language: string = 'fr') =>
    request<{ anomalies: AiAnomaly[] }>(`/ai/detect-anomalies?lang=${language}`),
  basketSuggestions: (productIds: string[]) =>
    request<{ suggestions: BasketSuggestion[] }>('/ai/basket-suggestions', {
      method: 'POST',
      body: { product_ids: productIds },
    }),
  replenishmentAdvice: (language: string = 'fr') =>
    request<{ advice: string; priority_count: number }>(`/ai/replenishment-advice?lang=${language}`),
  suggestPrice: (productId: string, language: string = 'fr') =>
    request<AiPriceSuggestion>('/ai/suggest-price', {
      method: 'POST',
      body: { product_id: productId, language },
    }),
  scanInvoice: (imageBase64: string, language: string = 'fr') =>
    request<InvoiceScanResult>('/ai/scan-invoice', {
      method: 'POST',
      body: { image: imageBase64, language },
    }),
  voiceToText: (audioBase64: string, language: string = 'fr') =>
    request<{ transcription: string }>('/ai/voice-to-text', {
      method: 'POST',
      body: { audio: audioBase64, language },
    }),
  // Vague 1 — algorithmic features
  businessHealthScore: () =>
    request<any>('/ai/business-health-score'),
  dashboardPrediction: () =>
    request<any>('/ai/dashboard-prediction'),
  salesForecast: (days: number = 7) =>
    request<any>(`/ai/sales-forecast?days=${days}`),
  deadstockAnalysis: () =>
    request<any>('/ai/deadstock-analysis'),
  // Vague 2
  seasonalityAlerts: () =>
    request<any>('/ai/seasonality-alerts'),
  shrinkageAnalysis: (items: Array<{ product_id: string; counted_quantity: number }>) =>
    request<any>('/ai/shrinkage-analysis', { method: 'POST', body: { items } }),
  detectDuplicates: (target: 'products' | 'suppliers' = 'products', threshold: number = 0.7) =>
    request<any>('/ai/detect-duplicates', { method: 'POST', body: { target, threshold } }),
  // Vague 3
  supplierRating: (supplierId: string) =>
    request<any>(`/ai/supplier-rating/${supplierId}`),
  optimalOrderDay: (supplierId: string) =>
    request<any>(`/ai/optimal-order-day/${supplierId}`),
  autoDraftOrders: (coverageDays: number = 14) =>
    request<any>('/ai/auto-draft-orders', { method: 'POST', body: { coverage_days: coverageDays } }),
  // Vague 6
  contextualTips: () =>
    request<any>('/ai/contextual-tips'),
  categorizeExpense: (description: string, amount?: number) =>
    request<any>('/ai/categorize-expense', { method: 'POST', body: { description, amount: amount ?? 0 } }),
  // Vague 5
  productCorrelations: (minSupport?: number) =>
    request<any>(`/ai/product-correlations${minSupport ? `?min_support=${minSupport}` : ''}`),
  // Vague 4
  rebalanceSuggestions: () =>
    request<any>('/ai/rebalance-suggestions'),
  storeBenchmark: () =>
    request<any>('/ai/store-benchmark'),
  customerSummary: (customerId: string, lang?: string) =>
    request<any>(`/ai/customer-summary/${customerId}${lang ? `?lang=${lang}` : ''}`),
  generateCustomerMessage: (customerId: string, messageType: string, lang?: string, context?: string) =>
    request<any>('/ai/generate-customer-message', { method: 'POST', body: { customer_id: customerId, message_type: messageType, lang: lang ?? 'fr', context: context ?? '' } }),
  naturalQuery: (query: string, storeId?: string) =>
    request<any>('/ai/natural-query', { method: 'POST', body: { query, store_id: storeId } }),
  voiceToCart: (audioBase64: string, lang?: string, storeId?: string) =>
    request<any>('/ai/voice-to-cart', { method: 'POST', body: { audio_base64: audioBase64, lang: lang ?? 'fr', store_id: storeId } }),
};

export type InvoiceScanResult = {
  supplier_name?: string | null;
  invoice_number?: string | null;
  date?: string | null;
  items: { name: string; quantity: number; unit_price: number; total: number }[];
  total_amount?: number | null;
  error?: string;
};

export type AiPriceSuggestion = {
  suggested_price: number;
  min_price: number;
  max_price: number;
  reasoning: string;
  current_price: number;
  purchase_price: number;
};

export type BasketSuggestion = {
  product_id: string;
  name: string;
  selling_price: number;
  score: number;
};

export type AiAnomaly = {
  type: 'revenue' | 'volume' | 'margin' | 'stock';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
};

// User Disputes
export const disputes = {
  create: (data: { subject: string; description: string; type?: string }) =>
    request<{ message: string; dispute_id: string }>('/disputes', { method: 'POST', body: data }),
  mine: () => request<any[]>('/disputes/mine'),
};

// User Notifications
export type AdminMessageActionLink = { label: string; url: string };

export type UserNotification = {
  message_id: string;
  type?: string;
  title: string;
  content: string;
  target?: string;
  sent_by?: string;
  sent_at?: string;
  is_read?: boolean;
  read_count?: number;
  deeplink?: Record<string, string>;
  action_link?: AdminMessageActionLink;
};

export const userNotifications = {
  list: (skip = 0, limit = 20) =>
    request<{ items: UserNotification[]; total: number; unread: number }>(`/user/notifications?skip=${skip}&limit=${limit}`),
  markRead: (messageId: string) =>
    request<{ status: string; marked: boolean }>(`/user/notifications/${messageId}/read`, { method: 'POST' }),
  markAllRead: () =>
    request<{ marked: number }>('/user/notifications/read-all', { method: 'POST' }),
};

// Guide de démarrage : état côté serveur, partagé entre les appareils.
export type OnboardingGuideState = { eligible: boolean; status?: string | null; step?: string | null };

export const onboardingGuide = {
  get: () => request<OnboardingGuideState>('/onboarding/guide'),
  start: () => request<OnboardingGuideState>('/onboarding/guide/start', { method: 'POST' }),
  progress: (step: string) => request<OnboardingGuideState>('/onboarding/guide/progress', { method: 'POST', body: { step } }),
  finish: (outcome: 'completed' | 'skipped', keepProductIds: string[] = []) =>
    request<OnboardingGuideState & { cleanup?: { products: number; customers: number; sales: number; kept_products: number } | null }>(
      '/onboarding/guide/finish', { method: 'POST', body: { outcome, keep_product_ids: keepProductIds } },
    ),
};

// Reprise des données d'un ancien logiciel ou d'un cahier (produits, fournisseurs, clients, ventes, dépenses).
export type MigrationKind = 'products' | 'suppliers' | 'customers' | 'sales' | 'expenses' | 'ignore';

export type MigrationErrorRow = {
  row_index: number;
  row?: number;
  line?: number;
  error: string;
  values: Record<string, string>;
};

export type MigrationTable = {
  index: number;
  name: string;
  kind: MigrationKind;
  method?: 'rules' | 'ai' | 'ai_document' | 'website' | null;
  confidence: number;
  detected_source?: { id?: string; key?: string; label?: string } | string | null;
  duplicate_mode?: 'skip' | 'update';
  preserve_stock_on_update?: boolean;
  import_negative_debt_as_credit?: boolean;
  columns: string[];
  mapping: Record<string, string>;
  row_count: number;
  preview: Record<string, string>[];
  editable_rows?: { row_index: number; values: Record<string, string> }[];
  error_rows?: MigrationErrorRow[];
  is_summary?: boolean;
  note?: string | null;
  missing_fields: string[];
  errors?: { row?: number | null; error: string }[];
  error_count?: number;
  products_ready?: number;
  products_to_update?: number;
  products_skipped?: number;
  variants_count?: number;
  enriched_count?: number;
  skipped?: { row: number; name: string; reason: string }[];
  sales_ready?: number;
  already_imported?: number;
  revenue?: number;
  first_date?: string | null;
  last_date?: string | null;
  matched_lines?: number;
  unmatched_lines?: number;
  unmatched_names?: string[];
  expenses_ready?: number;
  expenses_total?: number;
  merchandise_total?: number;
  categories?: { category: string; amount: number }[];
  customers_ready?: number;
  customers_to_update?: number;
  customers_skipped?: number;
  merged_lines?: number;
  debtors?: number;
  debt_total?: number;
  credit_total?: number;
  negative_debt_count?: number;
  suppliers_ready?: number;
  suppliers_skipped?: number;
  suppliers_balance_total?: number;
};

export type MigrationRowsPage = {
  total: number;
  offset: number;
  limit: number;
  rows: { row_index: number; values: Record<string, string>; error?: string | null }[];
};

export type MigrationDraft = {
  draft_id: string;
  file_name: string;
  tables: MigrationTable[];
  warnings?: string[];
  website_source_url?: string;
  website_platform?: string;
  website_collections_count?: number;
};

export type WebsiteImportJob = {
  job_id: string;
  status: 'running' | 'completed' | 'failed';
  stage?: string;
  source_url: string;
  domain?: string;
  platform?: string | null;
  discovered?: number;
  extracted?: number;
  collections_found?: number;
  draft?: MigrationDraft | null;
  error?: string | null;
  blocked?: boolean;
  source?: string;
  dismissed?: boolean;
};

export type MigrationReport = {
  batch_id: string;
  products_created: number;
  products_updated?: number;
  products_skipped: number;
  categories_created?: number;
  collections_created?: number;
  images_repatriated?: number;
  sales_created: number;
  sales_already_imported: number;
  revenue: number;
  first_date?: string | null;
  last_date?: string | null;
  errors: { table: string; row?: number | null; error: string }[];
  error_count: number;
  unmatched_names: string[];
  expenses_created?: number;
  expenses_already_imported?: number;
  expenses_total?: number;
  merchandise_total?: number;
  expenses_first_date?: string | null;
  expenses_last_date?: string | null;
  customers_created?: number;
  customers_updated?: number;
  customers_skipped?: number;
  debtors?: number;
  debt_total?: number;
  credit_total?: number;
  sales_linked_to_customers?: number;
  suppliers_created?: number;
  suppliers_skipped?: number;
  suppliers_balance_total?: number;
};

export type MigrationUndoResult = {
  sales_removed: number;
  expenses_removed?: number;
  products_removed: number;
  products_kept: number;
  products_restored?: number;
  customers_removed?: number;
  customers_kept?: number;
  customers_restored?: number;
  suppliers_removed?: number;
  suppliers_kept?: number;
  collections_restored?: boolean;
};

export type MigrationBatch = {
  batch_id: string;
  file_name: string;
  status: 'done' | 'undone';
  created_at: string;
  can_undo: boolean;
  concierge_admin_id?: string | null;
  concierge_admin_email?: string | null;
  report?: MigrationReport;
  undo_result?: MigrationUndoResult;
};

export const dataMigration = {
  analyze: (formData: FormData) =>
    rawRequest<MigrationDraft>('/data-migration/analyze', { method: 'POST', body: formData, timeoutMs: 180000 }),
  analyzeText: (text: string, draftId?: string) =>
    rawRequest<MigrationDraft>('/data-migration/analyze-text', {
      method: 'POST',
      body: { text, draft_id: draftId || undefined },
      timeoutMs: 120000,
    }),
  analyzeWebsite: (payload: {
    url: string;
    default_in_stock_qty?: number;
    default_out_of_stock_qty?: number;
    create_collections?: boolean;
    preserve_stock_on_update?: boolean;
    duplicate_mode?: 'skip' | 'update';
    owner_confirmed?: boolean;
    draft_id?: string;
  }) =>
    rawRequest<{ job_id: string; status: 'running'; normalized_url: string }>('/data-migration/analyze-website', {
      method: 'POST',
      body: payload,
      timeoutMs: 60000,
    }),
  getWebsiteJob: (jobId: string) =>
    rawRequest<WebsiteImportJob>(`/data-migration/website-jobs/${encodeURIComponent(jobId)}`, { timeoutMs: 60000 }),
  getLatestWebsiteJob: () =>
    rawRequest<{ job: WebsiteImportJob | null }>('/data-migration/website-jobs/latest', { timeoutMs: 30000 }),
  dismissWebsiteJob: (jobId: string) =>
    rawRequest<{ ok: boolean }>(`/data-migration/website-jobs/${encodeURIComponent(jobId)}/dismiss`, { method: 'POST', timeoutMs: 30000 }),
  append: (draftId: string, formData: FormData) =>
    rawRequest<MigrationDraft>(`/data-migration/drafts/${draftId}/append`, { method: 'POST', body: formData, timeoutMs: 180000 }),
  updateRow: (draftId: string, index: number, rowIndex: number, values: Record<string, any>) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/rows/${rowIndex}`, { method: 'PUT', body: { values }, timeoutMs: 60000 }),
  deleteRow: (draftId: string, index: number, rowIndex: number) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/rows/${rowIndex}`, { method: 'DELETE', timeoutMs: 60000 }),
  addRow: (draftId: string, index: number, values: Record<string, any>) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/rows`, { method: 'POST', body: { values }, timeoutMs: 60000 }),
  setKind: (draftId: string, index: number, kind: MigrationKind) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/kind`, { method: 'PUT', body: { kind }, timeoutMs: 90000 }),
  setMapping: (draftId: string, index: number, mapping: Record<string, string>) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/mapping`, { method: 'PUT', body: { mapping }, timeoutMs: 90000 }),
  setOptions: (draftId: string, index: number, options: { duplicate_mode?: 'skip' | 'update'; preserve_stock_on_update?: boolean; import_negative_debt_as_credit?: boolean }) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/options`, { method: 'PUT', body: options, timeoutMs: 90000 }),
  getRows: (draftId: string, index: number, params: { offset?: number; limit?: number; errors_only?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.errors_only) qs.set('errors_only', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return rawRequest<MigrationRowsPage>(`/data-migration/drafts/${draftId}/tables/${index}/rows${suffix}`, { timeoutMs: 60000 });
  },
  enrichBarcodes: (draftId: string, index: number) =>
    rawRequest<MigrationTable>(`/data-migration/drafts/${draftId}/tables/${index}/enrich-barcodes`, { method: 'POST', timeoutMs: 120000 }),
  confirm: (draftId: string, unnamedLabel?: string) =>
    rawRequest<MigrationReport>(`/data-migration/drafts/${draftId}/confirm`, { method: 'POST', body: { unnamed_label: unnamedLabel }, timeoutMs: 180000 }),
  batches: () => rawRequest<{ batches: MigrationBatch[] }>('/data-migration/batches'),
  undo: (batchId: string) =>
    rawRequest<MigrationUndoResult>(`/data-migration/batches/${batchId}/undo`, { method: 'POST', timeoutMs: 90000 }),
  templateUrl: () => `${API_URL}/api/data-migration/template.xlsx`,
};

export type PlannerChannel = 'in_app' | 'push' | 'email';

export type PlannerItem = {
  item_id: string;
  user_id: string;
  account_id?: string;
  store_id?: string;
  title: string;
  content?: string | null;
  reminder_at?: string | null;
  channels: PlannerChannel[];
  is_completed: boolean;
  completed_at?: string | null;
  last_notified_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type PlannerItemsResponse = {
  items: PlannerItem[];
  total: number;
  month?: string | null;
  day?: string | null;
  due_today: number;
  completed: number;
};

export const planner = {
  list: (params?: { month?: string; day?: string; status?: 'active' | 'completed' | 'all' }) =>
    request<PlannerItemsResponse>(`/planner/items?${new URLSearchParams(
      Object.entries(params || {}).reduce((acc, [key, value]) => {
        if (value !== undefined && value !== null && value !== '') acc[key] = String(value);
        return acc;
      }, {} as Record<string, string>)
    ).toString()}`),
  create: (data: { title?: string; content?: string; reminder_at?: string | null; channels?: PlannerChannel[] }) =>
    request<PlannerItem>('/planner/items', { method: 'POST', body: data }),
  update: (itemId: string, data: { title?: string; content?: string; reminder_at?: string | null; channels?: PlannerChannel[] }) =>
    request<PlannerItem>(`/planner/items/${itemId}`, { method: 'PUT', body: data }),
  complete: (itemId: string) =>
    request<PlannerItem>(`/planner/items/${itemId}/complete`, { method: 'POST' }),
  reopen: (itemId: string) =>
    request<PlannerItem>(`/planner/items/${itemId}/reopen`, { method: 'POST' }),
  remove: (itemId: string) =>
    request<{ message: string }>(`/planner/items/${itemId}`, { method: 'DELETE' }),
};

// Smart Reminders
export type SmartReminder = {
  reminder_id: string;
  category: 'stock' | 'orders' | 'crm' | 'accounting';
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  icon: string;
  action_label?: string;
  action_route?: string;
  data?: Record<string, any>;
};

export type SmartRemindersResponse = {
  reminders: SmartReminder[];
  total: number;
  by_category: Record<string, number>;
  generated_at: string;
};

export const smartReminders = {
  get: () => request<SmartRemindersResponse>('/smart-reminders'),
};

// Invitations (CAS 1)
export const invitations = {
  send: (supplierId: string, email: string) =>
    request<SupplierInvitationState & { message: string; supplier_id: string }>(`/suppliers/${supplierId}/invite`, { method: 'POST', body: { email } }),
};

// Ratings (CAS 1)
export const ratings = {
  create: (supplierUserId: string, data: { order_id: string; score: number; comment?: string }) =>
    request<{ message: string; rating_average: number }>(`/suppliers/${supplierUserId}/rate`, { method: 'POST', body: data }),
};

// Sub-Users (Permissions Management)
export const subUsers = {
  list: () => request<User[]>('/sub-users'),
  create: (data: Partial<User> & { password?: string; pos_pin?: string | null }) => request<User>('/sub-users', { method: 'POST', body: data }),
  update: (id: string, data: Partial<User> & { pos_pin?: string | null }) => request<User>(`/sub-users/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/sub-users/${id}`, { method: 'DELETE' }),
};

// Export
export const exportApi = {
  productsUrl: () => `${API_URL}/api/export/products/csv`,
  movementsUrl: () => `${API_URL}/api/export/movements/csv`,
};

export { getToken, setToken, removeToken, setRefreshToken, getRefreshToken, removeAccessToken, removeRefreshToken };

// =================== Pagination ===================

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
};

// =================== Types ===================

export type Store = {
  store_id: string;
  user_id: string;
  name: string;
  address?: string;
  currency?: string;
  store_notification_contacts?: {
    default: string[];
    stock: string[];
    procurement: string[];
    finance: string[];
    crm: string[];
    operations: string[];
    billing: string[];
  };
  receipt_business_name?: string;
  receipt_footer?: string;
  invoice_business_name?: string;
  invoice_business_address?: string;
  invoice_label?: string;
  invoice_prefix?: string;
  invoice_footer?: string;
  invoice_payment_terms?: string;
  invoice_country_code?: string | null;
  invoice_legal_form?: string | null;
  invoice_capital?: string | null;
  invoice_siren?: string | null;
  invoice_siret?: string | null;
  invoice_vat_number?: string | null;
  invoice_ninea?: string | null;
  invoice_rccm_number?: string | null;
  invoice_rccm_place?: string | null;
  invoice_entreprenant_declaration?: string | null;
  invoice_entreprenant_exempt?: boolean | null;
  invoice_registry_label?: string | null;
  invoice_registry_id?: string | null;
  invoice_tax_regime?: string | null;
  invoice_vat_franchise?: boolean | null;
  invoice_vat_on_debits?: boolean | null;
  invoice_operation_nature?: string | null;
  invoice_late_penalty_terms?: string | null;
  invoice_early_discount_terms?: string | null;
  invoice_payment_due_days?: number | null;
  invoice_exemption_reference?: string | null;
  invoice_specific_tax_mention?: string | null;
  created_at: string;
  terminals?: string[];
  tax_enabled?: boolean;
  tax_rate?: number;
  tax_mode?: 'ttc' | 'ht';
  scale_barcode_config?: any;
  accounting_export_config?: any;
  thermal_printer_config?: any;
};

export type StoreCreate = {
  name: string;
  address?: string;
};

export type PermissionLevel = 'none' | 'read' | 'write';

export type UserPermissions = {
  dashboard: PermissionLevel;
  stock: PermissionLevel;
  accounting: PermissionLevel;
  crm: PermissionLevel;
  pos: PermissionLevel;
  kitchen?: PermissionLevel;
  suppliers: PermissionLevel;
  staff: PermissionLevel;
};

export type StorePermissions = Record<string, Partial<UserPermissions>>;

export type VerificationChannel = 'phone' | 'email';

export type User = {
  user_id: string;
  email: string;
  name: string;
  store_name?: string;
  picture?: string;
  auth_type: string;
  password_set?: boolean;
  role: string; // "shopkeeper" | "staff" | "supplier"
  permissions?: Partial<UserPermissions>;
  effective_permissions?: Partial<UserPermissions>;
  parent_user_id?: string;
  account_id?: string;
  account_roles?: ('billing_admin' | 'org_admin')[];
  store_permissions?: StorePermissions;
  created_at: string;
  active_store_id?: string;
  staff_role_preset?: string | null;
  has_pos_pin?: boolean;
  store_ids?: string[];
  plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
  effective_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
  subscription_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
  subscribed_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
  subscription_status?: 'active' | 'expired' | 'cancelled';
  effective_subscription_status?: 'active' | 'expired' | 'cancelled';
  subscription_access_phase?: 'active' | 'grace' | 'restricted' | 'read_only';
  grace_until?: string | null;
  read_only_after?: string | null;
  requires_payment_attention?: boolean;
  can_write_data?: boolean;
  can_use_advanced_features?: boolean;
  trial_ends_at?: string;
  currency?: string;
  business_type?: string;
  how_did_you_hear?: string;
  is_phone_verified?: boolean;
  is_email_verified?: boolean;
  required_verification?: VerificationChannel | null;
  verification_channel?: VerificationChannel | null;
  signup_surface?: 'mobile' | 'web' | null;
  verification_completed_at?: string | null;
  can_access_app?: boolean;
  can_access_web?: boolean;
  needs_profile_completion?: boolean;
  phone?: string;
  country_code?: string;
  is_demo?: boolean;
  ecommerce_mobile_money_available?: boolean;
  ecommerce_wave_platform_enabled?: boolean;
  ecommerce_orange_money_platform_enabled?: boolean;
    wave_platform_enabled?: boolean;
    orange_money_platform_enabled?: boolean;
  ecommerce_stripe_connect_eligible?: boolean;
  ecommerce_denkma_available?: boolean;
  ecommerce_boxtal_available?: boolean;
  // Modules activés par l'admin Stockman pour le compte (ex. suppliers).
  platform_modules?: Record<string, boolean>;
  demo_session_id?: string | null;
  demo_type?: string | null;
  demo_surface?: string | null;
  demo_expires_at?: string | null;
  demo_contact_email?: string | null;
};

export type AuthResponse = {
  access_token: string;
  refresh_token?: string;
  user: User;
};

export type DemoSessionInfo = {
    demo_session_id: string;
    demo_type: string;
    label: string;
    surface: string;
    expires_at: string;
    contact_email?: string | null;
    status: string;
    country_code: string;
    currency: string;
    pricing_region: string;
};

export type PricingPlanQuote = {
  plan: 'starter' | 'pro' | 'enterprise';
  currency: string;
  display_currency: string;
  amount: string;
  display_price: string;
  provider: 'stripe';
};

export type PricingPublicResponse = {
  country_code: string;
  requested_currency?: string | null;
  currency: string;
  display_currency: string;
  pricing_region: string;
  recommended_checkout_provider: 'stripe';
  can_change_billing_country: boolean;
  fallback_used?: boolean;
  plans: Record<'starter' | 'pro' | 'enterprise', PricingPlanQuote>;
};

export type VerificationStatus = {
  completed: boolean;
  user: User;
};

// Options et variantes d'un produit (taille, couleur…) : une variante est
// une combinaison de valeurs, avec son prix, son stock, son SKU, son
// code-barres et une photo choisie dans la galerie (image_index).
export type ProductOption = {
  name: string;
  values: string[];
};

export type ProductVariant = {
  variant_id?: string;
  name: string;
  option_values?: string[];
  sku?: string | null;
  barcode?: string | null;
  quantity: number;
  purchase_price?: number | null;
  selling_price?: number | null;
  image_index?: number | null;
  is_active?: boolean;
};

export type BulkProductPriceUpdateItem = {
  product_id: string;
  purchase_price?: number;
  selling_price?: number;
};

export type BulkProductPriceUpdateResponse = {
  updated: number;
  failed: number;
  errors: Array<{
    product_id: string;
    message: string;
  }>;
};

export type Product = {
  product_id: string;
  name: string;
  description?: string;
  sku?: string;
  category_id?: string;
  subcategory?: string;
  quantity: number;
  unit: string;
  measurement_type?: 'unit' | 'weight' | 'volume';
  display_unit?: string;
  pricing_unit?: string;
  allows_fractional_sale?: boolean;
  quantity_precision?: number;
  purchase_price: number;
  selling_price: number;
  compare_at_price?: number | null;
  template?: 'default' | 'alternate';
  online_status?: 'online' | 'draft';
  weight_kg?: number | null;
  tax_rate?: number;
  min_stock: number;
  max_stock: number;
  lead_time_days: number;
  image?: string | null;
  images?: string[];
  image_count?: number;
  options?: ProductOption[];
  expiry_date?: string;
  location_id?: string;
  product_type?: string;
  is_producible?: boolean;
  is_menu_item?: boolean;
  menu_category?: string;
  kitchen_station?: string;
  is_sold_out?: boolean;
  production_mode?: 'prepped' | 'on_demand' | 'hybrid';
  linked_recipe_id?: string;
  modifier_groups?: ProductModifierGroup[];
  combo_components?: ProductComboComponent[];
  user_id: string;
  is_active: boolean;
  variants: ProductVariant[];
  has_variants: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductTrashItem = {
  product_id: string;
  name: string;
  deleted_at?: string;
};

export type ProjectMaterial = {
  material_id: string;
  allocation_id?: string;
  product_id: string;
  name: string;
  quantity: number;
  unit: string;
  unit_cost?: number;
  total_cost: number;
  corps_metier?: string;
  allocated_at: string;
};

export type ProjectLaborEntry = {
  labor_id: string;
  name: string;
  role?: string;
  days: number;
  daily_rate: number;
  total_cost: number;
  corps_metier?: string;
  created_at?: string;
};

export type ProjectSituation = {
  situation_id: string;
  label: string;
  percent: number;
  amount: number;
  notes?: string;
  date: string;
};

export type Project = {
  project_id: string;
  name: string;
  client_name?: string;
  client_phone?: string;
  address?: string;
  budget_estimate: number;
  description?: string;
  retention_percent?: number;
  actual_cost: number;
  status: string;
  materials_allocated: ProjectMaterial[];
  labor_entries: ProjectLaborEntry[];
  situations: ProjectSituation[];
  created_at?: string;
  updated_at?: string;
};

export type ProjectCreate = {
  name: string;
  client_name?: string;
  client_phone?: string;
  address?: string;
  budget_estimate?: number;
  description?: string;
  retention_percent?: number;
  status?: string;
};

export type ProjectDashboard = {
  active_projects: number;
  total_budget: number;
  total_actual: number;
  margin_percent: number;
};

export type ProductCreate = {
  confirm_distinct_product?: boolean;
  name: string;
  description?: string;
  sku?: string;
  category_id?: string;
  subcategory?: string;
  quantity?: number;
  unit?: string;
  measurement_type?: 'unit' | 'weight' | 'volume';
  display_unit?: string;
  pricing_unit?: string;
  allows_fractional_sale?: boolean;
  quantity_precision?: number;
  purchase_price?: number;
  selling_price?: number;
  compare_at_price?: number | null;
  weight_kg?: number | null;
  template?: 'default' | 'alternate';
  online_status?: 'online' | 'draft';
  min_stock?: number;
  max_stock?: number;
  lead_time_days?: number;
  image?: string | null;
  images?: string[];
  options?: ProductOption[];
  location_id?: string;
  expiry_date?: string;
  variants?: ProductVariant[];
  has_variants?: boolean;
  product_type?: string; // 'standard' | 'raw_material' | 'semi_finished' | 'finished'
  is_menu_item?: boolean;
  menu_category?: string;
  kitchen_station?: string;
  production_mode?: 'prepped' | 'on_demand' | 'hybrid';
  linked_recipe_id?: string;
  modifier_groups?: ProductModifierGroup[];
  combo_components?: ProductComboComponent[];
  force_override?: boolean;
};

export type PriceHistory = {
  history_id: string;
  product_id: string;
  purchase_price: number;
  selling_price: number;
  compare_at_price?: number | null;
  weight_kg?: number | null;
  recorded_at: string;
};

export type Category = {
  category_id: string;
  name: string;
  color: string;
  icon: string;
  user_id: string;
  created_at: string;
};

export type StockMovement = {
  movement_id: string;
  product_id: string;
  product_name?: string;
  type: 'in' | 'out';
  quantity: number;
  reason: string;
  previous_quantity: number;
  new_quantity: number;
  purchase_price?: number;
  new_purchase_price?: number;
  new_selling_price?: number;
  created_at: string;
};

export type StockMovementCreate = {
  product_id: string;
  type: 'in' | 'out';
  quantity: number;
  reason?: string;
  // Raison choisie dans la liste (restock, sale, loss_damage…) : une vente devient une vraie vente.
  kind?: string;
  batch_id?: string;
  selling_price?: number;
  purchase_price?: number;
};

export type PartialDeliveryItemInput = {
  item_id: string;
  received_quantity: number;
  actual_unit_price?: number;
};

export type Alert = {
  alert_id: string;
  product_id?: string;
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  is_read: boolean;
  is_dismissed: boolean;
  created_at: string;
};

export type DashboardData = {
  total_products: number;
  total_stock_value: number;
  potential_revenue: number;
  critical_count: number;
  overstock_count: number;
  low_stock_count: number;
  out_of_stock_count: number;
  unread_alerts: number;
  critical_products: Product[];
  overstock_products: Product[];
  recent_alerts: Alert[];
  recent_sales: Sale[];
  today_revenue: number;
  yesterday_revenue: number;
  month_revenue: number;
  today_sales_count: number;
  yesterday_sales_count: number;
  top_selling_today: { name: string; qty: number }[];
  // Suivi des variantes du commerçant, absent sans permission stock.
  variant_summary?: {
    products_with_variants: number;
    variants_total: number;
    variants_out_of_stock: number;
    low_stock_variants: {
      product_id: string;
      product_name: string;
      variant_id: string;
      variant_name: string;
      sku?: string | null;
      quantity: number;
    }[];
    top_variants_30d: {
      product_id: string;
      variant_id: string;
      product_name: string;
      variant_name: string;
      quantity: number;
      revenue: number;
    }[];
  };
};

export type StatisticsData = {
  stock_by_category: { name: string; count: number; value: number }[];
  status_distribution: Record<string, number>;
  movements_summary: { in: number; out: number; net: number };
  orders_stats: { pending: number; completed: number; total_value: number };
  top_products_by_value: { name: string; quantity: number; value: number }[];
  stock_value_history: { date: string; value: number }[];
  abc_analysis: {
    A: { id: string; name: string; revenue: number; percentage: number }[];
    B: { id: string; name: string; revenue: number; percentage: number }[];
    C: { id: string; name: string; revenue: number; percentage: number }[];
  };
  reorder_recommendations: {
    product_id: string;
    name: string;
    current_quantity: number;
    reorder_point: number;
    suggested_quantity: number;
    priority: 'critical' | 'warning';
  }[];
  expiry_alerts: {
    product_id: string;
    name: string;
    batch_number: string;
    expiry_date: string;
    quantity: number;
    priority: 'critical' | 'warning';
  }[];
  profit_by_category: { name: string; value: number }[];
};

// Batches
export const batches = {
  list: (productId?: string) =>
    request<Batch[]>(`/batches${productId ? `?product_id=${productId}` : ''}`),
  create: (data: BatchCreate) =>
    request<Batch>('/batches', { method: 'POST', body: data }),
};

// Inventory
export const inventory = {
  getTasks: (status?: string) =>
    request<InventoryTask[]>(`/inventory/tasks${status ? `?status=${status}` : ''}`),
  generateTasks: () =>
    request<{ message: string; tasks: InventoryTask[] }>('/inventory/generate', { method: 'POST' }),
  submitResult: (id: string, actualQuantity: number) =>
    request<InventoryTask>(`/inventory/tasks/${id}`, {
      method: 'PUT',
      body: { actual_quantity: actualQuantity }
    }),
};

// Sales / POS
export const sales = {
  list: (storeId?: string, days?: number, startDate?: string, endDate?: string, productId?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (storeId) qs.set('store_id', storeId);
    if (days) qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    if (productId) qs.set('product_id', productId);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<Sale>>(`/sales?${qs.toString()}`);
  },
  create: (data: SaleCreate) => request<Sale>('/sales', { method: 'POST', body: data }),
  cancel: (saleId: string, reason?: string) =>
    request<Sale>(`/sales/${saleId}/cancel`, { method: 'POST', body: reason ? { reason } : {} }),
  returnItems: (
    saleId: string,
    data: { items: { item_index: number; quantity: number }[]; restock: boolean; reason?: string },
  ) => request<Sale>(`/sales/${saleId}/return`, { method: 'POST', body: data }),
  recordReceiptPrint: (saleId: string) =>
    request<{ sale_id: string; print_count: number; is_duplicate: boolean; duplicate_number: number; label: string; fiscal_seq?: number; fiscal_hash_short?: string; is_training?: boolean }>(`/sales/${saleId}/receipt-print`, { method: 'POST' }),
  // Le résumé IA coûte un appel Gemini : seule la carte Prévisions de l'accueil le demande.
  forecast: (withAiSummary = false) => request<SalesForecastResponse>(`/sales/forecast${withAiSummary ? '?with_ai_summary=true' : ''}`),
};

// CRM
const CUSTOMERS_PAGE_SIZE = 500;
const CUSTOMERS_MAX = 20000;

function listCustomersPage(sortBy?: string, skip = 0, limit = 50) {
  const qs = new URLSearchParams();
  if (sortBy) qs.set('sort_by', sortBy);
  qs.set('skip', skip.toString());
  qs.set('limit', limit.toString());
  return request<PaginatedResponse<Customer>>(`/customers?${qs.toString()}`);
}

export const customers = {
  list: listCustomersPage,
  // Tous les clients, page par page : la première page est rendue dès qu'elle arrive (onPage),
  // pour qu'un fichier de plusieurs milliers de clients s'affiche sans attendre la fin du chargement.
  listAll: async (sortBy?: string, onPage?: (items: Customer[], total: number) => void, isCurrent: () => boolean = () => true) => {
    const items: Customer[] = [];
    let total = 0;
    do {
      const response = await listCustomersPage(sortBy, items.length, CUSTOMERS_PAGE_SIZE);
      const page = response.items ?? (Array.isArray(response) ? response as Customer[] : []);
      total = Number(response.total ?? page.length);
      items.push(...page);
      if (!isCurrent()) return { items, total };
      onPage?.(items.slice(), total);
      if (page.length === 0) break;
    } while (items.length < total && items.length < CUSTOMERS_MAX && isCurrent());
    return { items, total };
  },
  get: (id: string) => request<Customer>(`/customers/${id}`),
  create: (data: CustomerCreate) => request<Customer>('/customers', { method: 'POST', body: data }),
  update: (id: string, data: CustomerCreate) => request<Customer>(`/customers/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/customers/${id}`, { method: 'DELETE' }),
  getSales: (customerId: string) => request<CustomerSalesResponse>(`/customers/${customerId}/sales`),
  getBirthdays: (days: number = 7) => request<Customer[]>(`/customers/birthdays?days=${days}`),
  sendCampaign: (data: { message: string; customer_ids: string[]; channel: string }) =>
    request<{ message: string }>('/customers/campaign', { method: 'POST', body: data }),
  addPayment: (customerId: string, amount: number, notes?: string, paymentMethod: string = 'cash') =>
    request<CustomerPayment>(`/customers/${customerId}/payments`, { method: 'POST', body: { amount, notes, payment_method: paymentMethod } }),
  cancelPayment: (customerId: string, paymentId: string, reason?: string) =>
    request<{ message: string }>(`/customers/${customerId}/payments/${paymentId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, { method: 'DELETE' }),
  getPayments: (customerId: string) => request<CustomerPayment[]>(`/customers/${customerId}/payments`),
  getDebtHistory: (customerId: string) => request<DebtTransaction[]>(`/customers/${customerId}/debt-history`),
};

export const promotions = {
  list: () => request<Promotion[]>('/promotions'),
  create: (data: Partial<Promotion>) => request<Promotion>('/promotions', { method: 'POST', body: data }),
  update: (id: string, data: Partial<Promotion>) => request<Promotion>(`/promotions/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/promotions/${id}`, { method: 'DELETE' }),
};

export type ReplenishmentSuggestion = {
  product_id: string;
  product_name: string;
  current_quantity: number;
  min_stock: number;
  max_stock: number;
  daily_velocity: number;
  days_until_stock_out?: number;
  suggested_quantity: number;
  priority: 'critical' | 'warning' | 'info';
  supplier_id?: string;
  supplier_name?: string;
};

// Accounting
export const fiscal = {
  status: (storeId?: string) => request<any>(`/fiscal/status${storeId ? `?store_id=${encodeURIComponent(storeId)}` : ''}`),
  verify: (storeId?: string) => request<any>(`/fiscal/verify${storeId ? `?store_id=${encodeURIComponent(storeId)}` : ''}`, { method: 'POST' }),
  closures: (periodType?: string, storeId?: string) => {
    const qs = new URLSearchParams();
    if (periodType) qs.set('period_type', periodType);
    if (storeId) qs.set('store_id', storeId);
    const query = qs.toString();
    return request<any>(`/fiscal/closures${query ? `?${query}` : ''}`);
  },
  events: (storeId?: string, limit = 100) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (storeId) qs.set('store_id', storeId);
    return request<any>(`/fiscal/events?${qs.toString()}`);
  },
  archive: (periodType: string, periodKey: string, storeId?: string) => {
    const qs = new URLSearchParams({ period_type: periodType, period_key: periodKey });
    if (storeId) qs.set('store_id', storeId);
    return request<any>(`/fiscal/archive?${qs.toString()}`);
  },
  attestation: (storeId?: string) =>
    request<any>(`/fiscal/attestation${storeId ? `?store_id=${encodeURIComponent(storeId)}` : ''}`),
  attestationHtml: (storeId?: string) => {
    const qs = new URLSearchParams({ format: 'html' });
    if (storeId) qs.set('store_id', storeId);
    return request<string>(`/fiscal/attestation?${qs.toString()}`);
  },
  setTrainingMode: (enabled: boolean, storeId?: string) =>
    request<any>('/fiscal/training-mode', { method: 'POST', body: { enabled, ...(storeId ? { store_id: storeId } : {}) } }),
  logCashDrawerOpen: (reason = 'manual', saleId?: string, storeId?: string) =>
    request<any>('/fiscal/cash-drawer-open', {
      method: 'POST',
      body: { reason, ...(saleId ? { sale_id: saleId } : {}), ...(storeId ? { store_id: storeId } : {}) },
    }),
};

export type TapToPayAddress = {
  display_name?: string;
  line1: string;
  postal_code: string;
  city: string;
  country?: string;
};

export type TapToPayStatus = {
  eligible: boolean;
  ready: boolean;
  module_enabled?: boolean;
  platform_enabled: boolean;
  tap_to_pay_platform_enabled?: boolean;
  tap_to_pay_pilot_allowed?: boolean;
  merchant_enabled?: boolean;
  stripe_connected: boolean;
  charges_enabled: boolean;
  stripe_enabled: boolean;
  livemode: boolean | null;
  test_pilot: boolean;
  country_code: string | null;
  currency: string | null;
  address_complete: boolean;
  store_address: TapToPayAddress | null;
  location_id: string | null;
  reason_code: string;
  reason_message: string;
  min_amount_eur: number;
  ios_entitlement_required: boolean;
};

export type TapToPayPaymentIntent = {
  payment_intent_id: string;
  client_secret: string;
  amount_minor: number;
  amount: number;
  currency: string;
  location_id: string;
  livemode: boolean;
};

export type TapToPayVerifyResult = {
  verified: boolean;
  payment_intent_id: string;
  status: string;
  amount_received_minor: number;
  amount_received: number;
  currency: string;
  livemode: boolean;
  card_brand?: string | null;
  card_last4?: string | null;
};

export const tapToPay = {
  getStatus: () => request<TapToPayStatus>('/pos/tap-to-pay/status'),
  saveLocation: (payload: { display_name?: string; line1: string; postal_code: string; city: string }) =>
    request<TapToPayStatus>('/pos/tap-to-pay/location', { method: 'PUT', body: payload }),
  setEnabled: (enabled: boolean) =>
    request<TapToPayStatus>('/pos/tap-to-pay/enabled', { method: 'PUT', body: { enabled } }),
  createConnectionToken: () =>
    request<{ secret: string; location_id: string; livemode: boolean }>('/pos/tap-to-pay/connection-token', {
      method: 'POST',
    }),
  createPaymentIntent: (payload: { amount: number; currency?: string; description?: string; reference?: string }) =>
    request<TapToPayPaymentIntent>('/pos/tap-to-pay/payment-intent', { method: 'POST', body: payload }),
  verifyPaymentIntent: (payload: { payment_intent_id: string; expected_amount?: number }) =>
    request<TapToPayVerifyResult>('/pos/tap-to-pay/verify', { method: 'POST', body: payload }),
  cancelPaymentIntent: (payload: { payment_intent_id: string }) =>
    request<{ cancelled: boolean }>('/pos/tap-to-pay/cancel', { method: 'POST', body: payload }),
};

export type CashPosition = {
  opening_amount: number;
  opening_date: string;
  collected: number;
  expenses: number;
  purchases: number;
  estimate: number;
};

export type OpeningCash = { amount: number; date: string; updated_at?: string } | null;

export const accounting = {
  // Solde de départ de la caisse de la boutique active : jamais mis en file hors ligne.
  getOpeningCash: () => rawRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash'),
  setOpeningCash: (amount: number, date?: string) =>
    rawRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash', { method: 'PUT', body: { amount, date } }),
  deleteOpeningCash: () => rawRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash', { method: 'DELETE' }),
  getStats: (days?: number, startDate?: string, endDate?: string, channel?: SalesChannel) => {
    const qs = new URLSearchParams();
    if (typeof days === 'number') qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    if (channel && channel !== 'all') qs.set('channel', channel);
    const query = qs.toString();
    return request<AccountingStats>(`/accounting/stats${query ? `?${query}` : ''}`);
  },
  getSalesHistory: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (days) qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<AccountingSaleHistoryItem>>(`/accounting/sales-history?${qs.toString()}`);
  },
  getInvoices: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (days) qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<CustomerInvoice>>(`/invoices?${qs.toString()}`);
  },
  createInvoiceFromSale: (saleId: string) => request<CustomerInvoice>(`/invoices/from-sale/${saleId}`, { method: 'POST' }),
  createFreeInvoice: (data: {
    customer_name?: string; customer_id?: string; customer_address?: string;
    customer_billing_address?: string; customer_delivery_address?: string;
    customer_siren?: string; customer_vat_number?: string; customer_ninea?: string;
    customer_is_professional?: boolean; purchase_order_number?: string;
    items: { description: string; quantity: number; unit_price: number; tax_rate: number }[];
    discount_amount?: number; payment_terms?: string; notes?: string; paid?: boolean;
  }) => request<CustomerInvoice>('/invoices/free', { method: 'POST', body: data }),
  getInvoice: (invoiceId: string) => request<CustomerInvoice>(`/invoices/${invoiceId}`),
  // Facture d'une commande en ligne, depuis la commande (livraison comprise).
  createInvoiceFromOrder: (orderId: string) => request<CustomerInvoice>(`/invoices/from-order/${orderId}`, { method: 'POST' }),
  // Avoir relié à la facture d'origine ; sans lignes, avoir total sur le reste.
  createCreditNote: (invoiceId: string, data: { reason?: string; items?: { line_index: number; quantity: number }[] }) =>
    request<CustomerInvoice>(`/invoices/${invoiceId}/credit-note`, { method: 'POST', body: data }),
  getExportPreview: (standard?: 'fec' | 'syscohada' | 'standard', days?: number, startDate?: string, endDate?: string, storeId?: string) => {
    const qs = new URLSearchParams();
    if (standard) qs.set('standard', standard);
    if (typeof days === 'number') qs.set('days', String(days));
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    if (storeId) qs.set('store_id', storeId);
    return request<any>(`/accounting/exports/preview?${qs.toString()}`);
  },
  getFacturxReadiness: (invoiceId: string) =>
    request<any>(`/invoices/${encodeURIComponent(invoiceId)}/facturx/check`),
};

export const expenses = {
  list: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
    const qs = new URLSearchParams();
    if (days) qs.set('days', days.toString());
    if (startDate) qs.set('start_date', startDate);
    if (endDate) qs.set('end_date', endDate);
    qs.set('skip', skip.toString());
    qs.set('limit', limit.toString());
    return request<PaginatedResponse<Expense>>(`/expenses?${qs.toString()}`);
  },
  create: (data: ExpenseCreate) => request<Expense>('/expenses', { method: 'POST', body: data }),
  delete: (id: string) => request<{ message: string }>(`/expenses/${id}`, { method: 'DELETE' }),
  listRecurring: (month?: string) => {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    return request<RecurringExpenseListResponse>(`/expenses/recurring${qs}`);
  },
  createRecurring: (data: { category: string; amount: number; description?: string; day_of_month?: number }) =>
    request<RecurringExpenseItem>('/expenses/recurring', { method: 'POST', body: data }),
  deleteRecurring: (id: string) => request<{ message: string }>(`/expenses/recurring/${id}`, { method: 'DELETE' }),
  applyRecurring: (month: string, recurringIds?: string[]) =>
    request<{ created: number; month: string }>('/expenses/recurring/apply', {
      method: 'POST',
      body: { month, recurring_ids: recurringIds },
    }),
};

export type AccountingStats = {
  revenue: number;
  cogs: number;
  gross_profit: number;
  net_profit: number;
  total_losses: number;
  expenses: number; // charges : dépenses hors achats de marchandise
  expenses_breakdown: Record<string, number>;
  merchandise_purchases?: number; // achats de marchandise de la période, non déduits du bénéfice
  missing_cost?: { lines: number; revenue: number; products: string[] }; // ventes sans prix d'achat
  cash_position?: CashPosition | null; // argent disponible estimé depuis le solde de départ
  loss_breakdown: Record<string, number>;
  sales_count: number;
  period_label: string;
  total_purchases: number;
  purchases_count: number;
  daily_revenue: { date: string; revenue: number; profit: number }[];
  payment_breakdown: Record<string, number>;
  avg_sale: number;
  total_items_sold: number;
  stock_value: number;
  stock_selling_value: number;
  tax_collected?: number;
  scope_label?: string;
  summary?: string;
  recommendations?: string[];
  gross_margin_pct?: number;
  net_margin_pct?: number;
  expense_ratio?: number;
  loss_ratio?: number;
  tax_ratio?: number;
  top_expense_categories?: { category: string; label: string; amount: number; ratio: number }[];
  product_performance: {
    id: string;
    name: string;
    qty_sold: number;
    revenue: number;
    cogs: number;
    loss: number;
    gross_profit?: number;
    net_contribution?: number;
    margin_pct?: number;
  }[];
  // Canal des chiffres de ventes : toutes les ventes, la boutique (caisse) ou l'E-com.
  channel?: SalesChannel;
  channels?: Partial<Record<'physical' | 'ecommerce', AccountingChannelFigures>>;
  ecommerce?: AccountingEcommerceFlow;
  treasury?: AccountingTreasury;
  monthly_summary?: { month: string; revenue: number; gross_profit: number; expenses: number; net_profit: number }[];
};

export type SalesChannel = 'all' | 'physical' | 'ecommerce';

export type RecurringExpenseItem = {
  recurring_id: string;
  category: string;
  amount: number;
  description?: string;
  day_of_month: number;
  applied_for_month?: boolean;
};

export type RecurringExpenseListResponse = {
  month: string;
  items: RecurringExpenseItem[];
  pending_count: number;
  pending_total: number;
};

export type AccountingChannelFigures = {
  revenue: number;
  sales_count: number;
  cogs: number;
  gross_profit: number;
  avg_sale: number;
  tax_collected: number;
  credit: number;
  collected: number;
  items_sold: number;
  share_pct: number;
};

type AmountCount = { amount: number; count: number };

export type AccountingEcommerceFlow = {
  ordered: AmountCount;
  open: AmountCount;
  cancelled: AmountCount;
  delivered: AmountCount;
  revenue: number;
  collected: number;
  to_collect: AmountCount;
  delivery_transit: AmountCount;
};

export type AccountingTreasury = {
  collected: number;
  collected_sales: number;
  debt_repayments: number;
  collected_by_method: Record<string, number>;
  credit_sales: number;
  receivables_total: number;
  receivables_customers: number;
  receivables_ecommerce: number;
  receivables_ecommerce_orders: number;
  delivery_transit: number;
  delivery_transit_orders: number;
};

export type InventoryTask = {
  task_id: string;
  user_id: string;
  store_id: string;
  product_id: string;
  product_name: string;
  expected_quantity: number;
  actual_quantity?: number;
  discrepancy?: number;
  status: 'pending' | 'completed';
  priority: 'high' | 'medium' | 'low';
  created_at: string;
  completed_at?: string;
};

export type Customer = {
  customer_id: string;
  user_id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string | null;
  billing_address?: string | null;
  delivery_address?: string | null;
  siren?: string | null;
  vat_number?: string | null;
  ninea?: string | null;
  is_professional?: boolean | null;
  loyalty_points: number;
  total_spent: number;
  current_debt: number; // NEW
  notes?: string;
  birthday?: string;
  category?: string;
  created_at: string;
  visit_count?: number;
  last_purchase_date?: string;
  average_basket?: number;
  tier?: 'bronze' | 'argent' | 'or' | 'platine';
  customer_channels?: string[];
  customer_source?: 'physical' | 'ecommerce' | 'mixed';
};





export type SaleItem = {
  product_id: string;
  product_name?: string;
  quantity: number;
  selling_price: number;
  discount_amount?: number;
  total: number;
  sold_quantity_input?: number;
  sold_unit?: string;
  measurement_type?: 'unit' | 'weight' | 'volume';
  pricing_unit?: string;
  original_quantity?: number;
  returned_quantity?: number;
};

export type Sale = {
  sale_id: string;
  order_number?: string;
  public_receipt_token?: string;
  user_id: string;
  store_id: string;
  items: SaleItem[];
  total_amount: number;
  subtotal_ht?: number;
  tax_total?: number;
  tax_mode?: string;
  fiscal_seq?: number | null;
  fiscal_hash?: string | null;
  receipt_print_count?: number;
  is_training?: boolean;
  offline_occurred_at?: string | null;
  payment_method: string;
  customer_id?: string;
  customer_name?: string;
  customer_address?: string;
  created_at: string;
  status?: string;
  source?: 'physical' | 'ecommerce' | 'import';
  notes?: string;
  cancelled_at?: string;
  cancellation_reason?: string;
  returns?: SaleReturnRecord[];
  returned_total?: number;
  original_total_amount?: number;
  daily_order_number?: number | null;
  service_type?: string;
  table_name?: string | null;
};

export type SaleReturnRecord = {
  return_id: string;
  created_at: string;
  restock: boolean;
  reason?: string | null;
  total_refund: number;
  items: {
    product_id?: string;
    product_name?: string;
    quantity: number;
    refund_amount: number;
  }[];
};

export type AccountingSaleHistoryItem = {
  sale_id: string;
  store_id?: string;
  created_at: string;
  total_amount: number;
  discount_amount?: number;
  payment_method: string;
  payments?: { method: string; amount: number }[];
  customer_id?: string;
  customer_name?: string;
  status?: string;
  item_count: number;
  items: SaleItem[];
  invoice_id?: string;
  invoice_number?: string;
  source?: 'physical' | 'ecommerce' | 'import';
  ecommerce_order_id?: string | null;
  invoice_label?: string;
  invoice_issued_at?: string;
  cancelled_at?: string;
  cancellation_reason?: string;
  returns?: SaleReturnRecord[];
  returned_total?: number;
  original_total_amount?: number;
};

export type SaleCreate = {
  items: {
    product_id: string;
    quantity: number;
    discount_amount?: number;
    price?: number;
    item_notes?: string;
    station?: string;
    sold_quantity_input?: number;
    sold_unit?: string;
  }[];
  payment_method: string;
  customer_id?: string;
  discount_amount?: number; // Global discount
  payments?: { method: string; amount: number }[];
  terminal_id?: string;
  table_id?: string;
  covers?: number;
  tip_amount?: number;
  packaging_fee?: number;
  service_charge_percent?: number;
  notes?: string;
  total_amount?: number;
  service_type?: string;
  kitchen_sent?: boolean;
  manager_pin?: string;
  is_training?: boolean;
  offline_occurred_at?: string;
  stripe_payment_intent_id?: string;
};



export type CustomerPayment = {
  payment_id: string;
  customer_id: string;
  user_id: string;
  amount: number;
  payment_method?: string;
  status?: string;
  fiscal_seq?: number | null;
  fiscal_hash?: string | null;
  notes?: string;
  created_at: string;
};

export type DebtTransaction = {
  type: 'credit_sale' | 'payment';
  payment_id?: string;
  date: string;
  amount: number;
  reference: string;
  details: string;
};

export type CustomerCreate = {
  name: string;
  email?: string;
  phone?: string;
  notes?: string;
  birthday?: string;
};

export type CustomerSalesResponse = {
  sales: Sale[];
  visit_count: number;
  average_basket: number;
  last_purchase_date?: string;
};

export type Promotion = {
  promotion_id: string;
  title: string;
  description: string;
  discount_percentage?: number;
  points_required?: number;
  target_tier?: string;
  is_active: boolean;
};

export type Expense = {
  expense_id: string;
  user_id: string;
  store_id?: string;
  category: string;
  amount: number;
  description?: string;
  created_at: string;
};

export type ExpenseCreate = {
  category: string;
  amount: number;
  description?: string;
  store_id?: string;
  date?: string;
};

export type Batch = {
  batch_id: string;
  product_id: string;
  user_id: string;
  batch_number: string;
  quantity: number;
  expiry_date?: string;
  created_at: string;
  updated_at: string;
};

export type BatchCreate = {
  product_id: string;
  batch_number: string;
  quantity: number;
  expiry_date?: string;
};

export type LoyaltySettings = {
  is_active: boolean;
  ratio: number;
  reward_threshold: number;
  reward_description: string;
};

export type ReminderRule = {
  enabled: boolean;
  threshold?: number | null;
};

export type ReminderRuleSettings = {
  inventory_check: ReminderRule;
  dormant_products: ReminderRule;
  late_deliveries: ReminderRule;
  replenishment: ReminderRule;
  pending_invitations: ReminderRule;
  debt_recovery: ReminderRule;
  client_reactivation: ReminderRule;
  birthdays: ReminderRule;
  monthly_report: ReminderRule;
  expense_spike: ReminderRule;
};

export type UserSettings = {
  settings_id: string;
  user_id: string;
  account_id?: string;
  loyalty: LoyaltySettings;
  reminder_rules?: ReminderRuleSettings;
  modules: Record<string, boolean>;
  simple_mode: boolean;
  notification_preferences?: {
    in_app: boolean;
    push: boolean;
    email: boolean;
    minimum_severity_for_push: 'info' | 'warning' | 'critical';
    minimum_severity_for_email: 'info' | 'warning' | 'critical';
  };
  notification_contacts?: {
    default: string[];
    stock: string[];
    procurement: string[];
    finance: string[];
    crm: string[];
    operations: string[];
    billing: string[];
  };
  store_notification_contacts?: {
    default: string[];
    stock: string[];
    procurement: string[];
    finance: string[];
    crm: string[];
    operations: string[];
    billing: string[];
  };
  mobile_preferences?: {
    simple_mode: boolean;
    show_manager_zone?: boolean;
  };
  web_preferences?: {
    dashboard_layout?: {
      show_kpi: boolean;
      show_stock_status: boolean;
      show_smart_reminders: boolean;
      show_forecast: boolean;
      show_recent_alerts: boolean;
      show_recent_sales: boolean;
      show_stock_chart: boolean;
      show_category_chart: boolean;
      show_abc_analysis: boolean;
      show_reorder: boolean;
      show_inventory_tasks: boolean;
      show_expiry_alerts: boolean;
      show_profitability: boolean;
    };
  };
  language: string;
  push_notifications: boolean;
  expense_categories?: string[];
  dashboard_layout?: {
    show_kpi: boolean;
    show_stock_status: boolean;
    show_smart_reminders: boolean;
    show_forecast: boolean;
    show_recent_alerts: boolean;
    show_recent_sales: boolean;
    show_stock_chart: boolean;
    show_category_chart: boolean;
    show_abc_analysis: boolean;
    show_reorder: boolean;
    show_inventory_tasks: boolean;
    show_expiry_alerts: boolean;
    show_profitability: boolean;
  };
  tax_enabled?: boolean;
  tax_rate?: number;
  tax_mode?: string; // "ttc" | "ht"
  scale_barcode_config?: any;
  accounting_export_config?: any;
  thermal_printer_config?: any;
  receipt_business_name?: string;
  receipt_footer?: string;
  invoice_business_name?: string;
  invoice_business_address?: string;
  invoice_label?: string;
  invoice_prefix?: string;
  invoice_footer?: string;
  invoice_payment_terms?: string;
  invoice_country_code?: string | null;
  invoice_legal_form?: string | null;
  invoice_capital?: string | null;
  invoice_siren?: string | null;
  invoice_siret?: string | null;
  invoice_vat_number?: string | null;
  invoice_ninea?: string | null;
  invoice_rccm_number?: string | null;
  invoice_rccm_place?: string | null;
  invoice_entreprenant_declaration?: string | null;
  invoice_entreprenant_exempt?: boolean | null;
  invoice_registry_label?: string | null;
  invoice_registry_id?: string | null;
  invoice_tax_regime?: string | null;
  invoice_vat_franchise?: boolean | null;
  invoice_vat_on_debits?: boolean | null;
  invoice_operation_nature?: string | null;
  invoice_late_penalty_terms?: string | null;
  invoice_early_discount_terms?: string | null;
  invoice_payment_due_days?: number | null;
  invoice_exemption_reference?: string | null;
  invoice_specific_tax_mention?: string | null;
  billing_contact_name?: string;
  billing_contact_email?: string;
};

export type CustomerInvoiceItem = {
  original_line_index?: number | null;
  product_id?: string;
  product_name?: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  unit_price_ht?: number | null;
  line_total_ht?: number | null;
  discount_amount?: number;
  tax_rate?: number;
  tax_amount?: number;
};

export type CustomerInvoice = {
  invoice_id: string;
  invoice_number: string;
  invoice_label: string;
  invoice_prefix: string;
  user_id: string;
  store_id: string;
  sale_id: string;
  customer_id?: string;
  customer_name?: string;
  status: string;
  currency?: string;
  items: CustomerInvoiceItem[];
  discount_amount?: number;
  subtotal_ht?: number;
  tax_total?: number;
  total_amount: number;
  payment_method?: string;
  payments?: { method: string; amount: number }[];
  business_name?: string;
  business_address?: string;
  footer?: string;
  payment_terms?: string;
  notes?: string;
  country_code?: string | null;
  business_legal_lines?: string[];
  legal_mentions?: string[];
  tax_breakdown?: { tax_rate: number; base_ht: number; tax_amount: number }[];
  customer_address?: string | null;
  customer_billing_address?: string | null;
  customer_delivery_address?: string | null;
  customer_legal_lines?: string[];
  customer_is_professional?: boolean | null;
  purchase_order_number?: string | null;
  payment_due_date?: string | null;
  original_invoice_number?: string | null;
  document_type?: string;
  original_invoice_id?: string | null;
  original_invoice_issued_at?: string | null;
  credit_reason?: string | null;
  credited_amount?: number;
  ecommerce_order_id?: string | null;
  ecommerce_order_number?: string | null;
  delivery_fee?: number;
  amount_paid?: number;
  sale_created_at?: string;
  issued_at: string;
  created_at: string;
};

export type SupplierInvoice = {
  invoice_id: string;
  user_id: string;
  supplier_id: string;
  order_id?: string;
  invoice_number: string;
  amount: number;
  status: 'paid' | 'unpaid' | 'partial';
  due_date?: string;
  file_url?: string;
  notes?: string;
  created_at: string;
  debt?: SupplierDebt;
};

export type SupplierCommunicationLog = {
  log_id: string;
  user_id: string;
  supplier_id: string;
  type: 'whatsapp' | 'call' | 'visit' | 'email' | 'other';
  subject?: string;
  content: string;
  created_at: string;
};

export type SupplierLogCreate = {
  type: 'whatsapp' | 'call' | 'visit' | 'email' | 'other';
  subject?: string;
  content: string;
};

export type SupplierStats = {
  total_spent: number;
  pending_spent: number;
  orders_count: number;
  pending_orders: number;
  avg_delivery_days: number;
  delivered_count: number;
};

export type Supplier = {
  supplier_id: string;
  user_id?: string;
  name: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
  products_supplied?: string;
  delivery_delay?: string;
  payment_conditions?: string;
  linked?: boolean;
  linked_user_id?: string | null;
  is_connected?: boolean;
  invitation_state?: 'none' | 'sent' | 'pending_verification' | 'accepted' | 'expired';
  invitation_expires_at?: string | null;
  pending_consent?: boolean;
  is_active: boolean;
  created_at: string;
};

export type SupplierCreate = {
  name: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
  products_supplied?: string;
  delivery_delay?: string;
  payment_conditions?: string;
};

export type SupplierProduct = {
  link_id: string;
  supplier_id: string;
  product_id: string;
  user_id: string;
  supplier_price: number;
  supplier_sku?: string;
  is_preferred: boolean;
  created_at: string;
};

export type SupplierProductCreate = {
  supplier_id: string;
  product_id: string;
  supplier_price?: number;
  supplier_sku?: string;
  is_preferred?: boolean;
};

export type SupplierProductUpdate = {
  supplier_price?: number;
  supplier_sku?: string;
  is_preferred?: boolean;
};

export type SupplierProductLink = SupplierProduct & {
  product: Product;
};

// Dette partagée commerçant ↔ fournisseur (bloc 3) : même facture, même
// échéance, même payé et même reste des deux côtés. Wave et Orange Money
// n'apparaissent dans payment_options que si le propriétaire du compte
// fournisseur les a configurés, au Sénégal seulement.
export type SupplierPaymentOption = {
  method: 'cash' | 'wave' | 'orange_money' | 'bank_transfer' | 'other';
  label: string;
  phone?: string | null;
  link?: string | null;
  merchant_code?: string | null;
  name?: string | null;
};

export type SupplierDebtPayment = {
  payment_id: string;
  kind: 'payment' | 'credit_note';
  amount: number;
  method: string;
  recorded_by_role?: string | null;
  recorded_by_name?: string | null;
  credit_note_id?: string | null;
  note?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};

export type SupplierPriceChange = {
  change_id: string;
  order_id: string;
  item_id: string;
  product_name?: string | null;
  quantity?: number | null;
  old_unit_price: number;
  new_unit_price: number;
  proposed_by_role: string;
  proposed_by_name?: string | null;
  note?: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  decided_by_role?: string | null;
  decided_by_name?: string | null;
  created_at?: string | null;
  decided_at?: string | null;
};

export type SupplierDebt = {
  order_id?: string | null;
  invoice_id?: string | null;
  invoice_number?: string | null;
  total_amount: number;
  due_date?: string | null;
  paid_amount: number;
  credit_applied_amount: number;
  settled_amount: number;
  remaining_amount: number;
  payment_status: 'unpaid' | 'partial' | 'paid' | 'cancelled';
  payments: SupplierDebtPayment[];
  price_changes: SupplierPriceChange[];
  payment_options: SupplierPaymentOption[];
};

export type Order = {
  order_id: string;
  user_id: string;
  supplier_id: string;
  supplier_user_id?: string;
  is_connected: boolean;
  status: string;
  total_amount: number;
  notes?: string;
  expected_delivery?: string;
  received_items?: Record<string, number>;
  payment_due_date?: string | null;
  payment_status?: string;
  debt?: SupplierDebt;
  delivery_address?: string | null;
  delivery_city?: string | null;
  delivery_phone?: string | null;
  delivery_contact_name?: string | null;
  delivery?: SupplierDeliveryDetail;
  status_label?: string;
  is_old_pending?: boolean;
  pending_age_days?: number | null;
  created_at: string;
  updated_at: string;
};

export type OrderWithDetails = Order & {
  supplier_name: string;
  items_count: number;
  items_preview?: string[];
};

export type OrderItem = {
  item_id: string;
  order_id: string;
  product_id: string;
  product_name?: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  product?: Product | CatalogProductData;
  mapped_product_id?: string;
};

export type OrderFull = Order & {
  supplier: Supplier;
  items: OrderItem[];
};

export type OrderCreate = {
  supplier_id: string;
  supplier_user_id?: string;
  items: { product_id: string; quantity: number; unit_price: number }[];
  notes?: string;
  expected_delivery?: string;
};

export type MatchSuggestion = {
  catalog_id: string;
  catalog_name: string;
  catalog_category: string;
  catalog_subcategory: string;
  quantity: number;
  unit_price: number;
  matched_product_id: string | null;
  matched_product_name: string | null;
  confidence: number;
  reason: string;
  source: 'mapping' | 'gemini' | 'error' | 'none' | 'empty_inventory';
};

export type DeliveryMappingItem = {
  catalog_id: string;
  product_id?: string;
  create_new?: boolean;
  stock_already_recorded?: boolean;
  selling_price?: number;
};

// =================== Returns & Credit Notes Types ===================

export type ReturnItem = {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  reason?: string;
};

export type ReturnCreate = {
  order_id?: string;
  supplier_id?: string;
  items: ReturnItem[];
  type: 'supplier' | 'customer';
  notes?: string;
};

export type ReturnData = {
  return_id: string;
  user_id: string;
  store_id?: string;
  order_id?: string;
  supplier_id?: string;
  supplier_name?: string;
  type: 'supplier' | 'customer';
  status: 'pending' | 'approved' | 'completed' | 'rejected';
  items: ReturnItem[];
  total_amount: number;
  credit_note_id?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
};

export type CreditNote = {
  credit_note_id: string;
  return_id: string;
  user_id: string;
  store_id?: string;
  supplier_id?: string;
  supplier_name?: string;
  type: string;
  amount: number;
  status: 'active' | 'used' | 'expired';
  used_amount: number;
  notes?: string;
  created_at: string;
};

// =================== Sales Forecast Types ===================

export type ForecastProduct = {
  product_id: string;
  name: string;
  current_stock: number;
  velocity: number;
  days_of_stock: number;
  predicted_sales_7d: number;
  predicted_sales_30d: number;
  trend: 'up' | 'down' | 'stable';
  risk_level: 'critical' | 'warning' | 'ok';
};

export type SalesForecastResponse = {
  products: ForecastProduct[];
  total_predicted_revenue_7d: number;
  total_predicted_revenue_30d: number;
  ai_summary: string;
  currency: string;
  generated_at: string;
};

export type AlertRule = {
  rule_id: string;
  user_id: string;
  account_id?: string;
  type: string;
  scope: 'account' | 'store';
  store_id?: string | null;
  enabled: boolean;
  threshold_percentage?: number | null;
  notification_channels: ('in_app' | 'push' | 'email')[];
  recipient_keys: ('default' | 'stock' | 'procurement' | 'finance' | 'crm' | 'operations' | 'billing')[];
  recipient_emails: string[];
  minimum_severity?: 'info' | 'warning' | 'critical' | null;
  created_at: string;
  updated_at?: string;
};

export type AlertRuleCreate = {
  type: string;
  scope?: 'account' | 'store';
  store_id?: string | null;
  enabled?: boolean;
  threshold_percentage?: number | null;
  notification_channels?: ('in_app' | 'push' | 'email')[];
  recipient_keys?: ('default' | 'stock' | 'procurement' | 'finance' | 'crm' | 'operations' | 'billing')[];
  recipient_emails?: string[];
  minimum_severity?: 'info' | 'warning' | 'critical' | null;
};

// =================== DATA EXPLORER Types ===================
export type CollectionInfo = {
  name: string;
  count: number;
};

export type CollectionData = {
  data: any[];
  total: number;
  skip: number;
  limit: number;
};


// =================== CAS 1 Types ===================

export type SupplierProfileData = {
  profile_id: string;
  user_id: string;
  company_name: string;
  description: string;
  phone: string;
  address: string;
  city: string;
  categories: string[];
  delivery_zones: string[];
  min_order_amount: number;
  average_delivery_days: number;
  wave_phone?: string;
  wave_name?: string;
  wave_link?: string;
  orange_money_phone?: string;
  orange_money_name?: string;
  orange_money_merchant_code?: string;
    wave_platform_enabled?: boolean;
    orange_money_platform_enabled?: boolean;
  invoice_business_name: string;
  invoice_business_address: string;
  invoice_label: string;
  invoice_prefix: string;
  invoice_footer: string;
  invoice_payment_terms: string;
  invoice_country_code?: string | null;
  invoice_legal_form?: string | null;
  invoice_capital?: string | null;
  invoice_siren?: string | null;
  invoice_siret?: string | null;
  invoice_vat_number?: string | null;
  invoice_ninea?: string | null;
  invoice_rccm_number?: string | null;
  invoice_rccm_place?: string | null;
  invoice_entreprenant_declaration?: string | null;
  invoice_entreprenant_exempt?: boolean | null;
  invoice_registry_label?: string | null;
  invoice_registry_id?: string | null;
  invoice_tax_regime?: string | null;
  invoice_vat_franchise?: boolean | null;
  invoice_vat_on_debits?: boolean | null;
  invoice_operation_nature?: string | null;
  invoice_late_penalty_terms?: string | null;
  invoice_early_discount_terms?: string | null;
  invoice_payment_due_days?: number | null;
  invoice_exemption_reference?: string | null;
  invoice_specific_tax_mention?: string | null;
  rating_average: number;
  rating_count: number;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
};

export type SupplierProfileCreate = {
  company_name: string;
  description?: string;
  phone?: string;
  address?: string;
  city?: string;
  categories?: string[];
  delivery_zones?: string[];
  min_order_amount?: number;
  average_delivery_days?: number;
  wave_phone?: string;
  wave_name?: string;
  wave_link?: string;
  orange_money_phone?: string;
  orange_money_name?: string;
  orange_money_merchant_code?: string;
  invoice_business_name?: string;
  invoice_business_address?: string;
  invoice_label?: string;
  invoice_prefix?: string;
  invoice_footer?: string;
  invoice_payment_terms?: string;
  invoice_country_code?: string | null;
  invoice_legal_form?: string | null;
  invoice_capital?: string | null;
  invoice_siren?: string | null;
  invoice_siret?: string | null;
  invoice_vat_number?: string | null;
  invoice_ninea?: string | null;
  invoice_rccm_number?: string | null;
  invoice_rccm_place?: string | null;
  invoice_entreprenant_declaration?: string | null;
  invoice_entreprenant_exempt?: boolean | null;
  invoice_registry_label?: string | null;
  invoice_registry_id?: string | null;
  invoice_tax_regime?: string | null;
  invoice_vat_franchise?: boolean | null;
  invoice_vat_on_debits?: boolean | null;
  invoice_operation_nature?: string | null;
  invoice_late_penalty_terms?: string | null;
  invoice_early_discount_terms?: string | null;
  invoice_payment_due_days?: number | null;
  invoice_exemption_reference?: string | null;
  invoice_specific_tax_mention?: string | null;
};

export type CatalogProductData = {
  catalog_id: string;
  supplier_user_id: string;
  name: string;
  description: string;
  category: string;
  subcategory: string;
  price: number;
  unit: string;
  min_order_quantity: number;
  stock_available: number;
  available: boolean;
  sku: string;
  barcode: string;
  brand: string;
  origin: string;
  weight: number | null;
  weight_unit: string;
  delivery_time: string;
  image_url?: string;
  publication_status?: 'draft' | 'ready' | 'published' | 'archived';
  created_at: string;
  updated_at: string;
};

export type CatalogProductCreate = {
  name: string;
  description?: string;
  category?: string;
  subcategory?: string;
  price?: number;
  unit?: string;
  min_order_quantity?: number;
  stock_available?: number;
  available?: boolean;
  sku?: string;
  barcode?: string;
  brand?: string;
  origin?: string;
  weight?: number | null;
  weight_unit?: string;
  delivery_time?: string;
  image_url?: string;
  publication_status?: 'draft' | 'ready' | 'published' | 'archived';
};


// Clarté d'usage fournisseurs (bloc 4, Sénégal, FCFA) : même vocabulaire
// mobile et web, calculé côté serveur.
export type SupplierOnboardingStep = {
  key: string; label: string; detail: string; done: boolean;
  action: string; optional?: boolean;
};
export type SupplierOnboarding = {
  country_code: string; country_label: string;
  currency_code: string; currency_label: string;
  steps: SupplierOnboardingStep[]; done_count: number; total_count: number;
  complete: boolean; next_step: SupplierOnboardingStep | null;
  actions?: SupplierDashboardAction[];
};
export type SupplierDashboardAction = {
  key: string; label: string; detail: string; count: number | null;
  action: string; urgent: boolean;
};
export type SupplierDeliveryDetail = {
  delivery_address: string; delivery_city: string; delivery_phone: string;
  delivery_contact_name: string; delivery_complete: boolean;
  delivery_missing: string[]; status: string; status_label: string;
  next_step: string; country_label: string; currency_label: string;
};
export type SupplierDuplicate = {
  supplier_id: string; supplier_name: string; duplicate_id: string;
  duplicate_name: string; reasons: string[]; alert: string;
};

export type SupplierDashboardData = {
  catalog_products: number;
  orders_by_status: Record<string, number>;
  total_orders: number;
  total_revenue: number;
  rating_average: number;
  rating_count: number;
  recent_orders: Order[];
  pending_action: number;
  revenue_this_month: number;
  avg_order_value: number;
  active_clients: number;
  top_products: { name: string; total_qty: number }[];
  country_label?: string;
  currency_label?: string;
  onboarding?: SupplierOnboarding;
  actions?: SupplierDashboardAction[];
  old_pending_count?: number;
};

export type SupplierOrderData = Order & {
  shopkeeper_name: string;
  shopkeeper_user_id: string;
  items_count: number;
  items: OrderItem[];
};

export type MarketplaceSupplier = SupplierProfileData & {
  catalog_count: number;
};

export type MarketplaceSupplierDetail = {
  profile: SupplierProfileData;
  catalog: CatalogProductData[];
  ratings: SupplierRatingData[];
};

export type SupplierRatingData = {
  rating_id: string;
  supplier_user_id: string;
  shopkeeper_user_id: string;
  shopkeeper_name: string;
  order_id: string;
  score: number;
  comment?: string;
  created_at: string;
};

export type MarketplaceCatalogProduct = CatalogProductData & {
  supplier_name: string;
  supplier_city: string;
  supplier_rating: number;
};

export type SubscriptionData = {
  plan: 'trial' | 'starter' | 'pro' | 'enterprise';
  effective_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
  status: 'active' | 'expired' | 'cancelled';
  subscription_access_phase?: 'active' | 'grace' | 'restricted' | 'read_only';
  grace_until?: string | null;
  read_only_after?: string | null;
  requires_payment_attention?: boolean;
  can_write_data?: boolean;
  can_use_advanced_features?: boolean;
  trial_ends_at: string;
  subscription_end?: string;
  subscription_provider: 'none' | 'revenuecat' | 'stripe' | '';
  remaining_days: number;
  is_trial: boolean;
  country_code: string;
  currency: string;
  pricing_region: string;
  effective_prices: Record<'starter' | 'pro' | 'enterprise', PricingPlanQuote>;
  recommended_checkout_provider: 'stripe';
  can_change_billing_country: boolean;
  billing_contact_name?: string;
  billing_contact_email?: string;
  is_demo?: boolean;
  demo_session_id?: string | null;
  demo_type?: string | null;
  demo_surface?: string | null;
  demo_expires_at?: string | null;
};

export const profile = {
  exportData: async () => {
    return request<any>('/profile/export');
  },
  deleteAccount: (password: string) => request<{ message: string }>('/profile', {
    method: 'DELETE',
    body: { password },
  }),
  updateProfile: (data: { name?: string; currency?: string; country_code?: string; business_type?: string }) =>
    request<any>('/auth/profile', { method: 'PUT', body: data }),
};

export const pricing = {
  getPublic: (countryCode?: string, currency?: string) => {
    const qs = new URLSearchParams();
    if (countryCode) qs.set('country_code', countryCode);
    if (currency) qs.set('currency', currency);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PricingPublicResponse>(`/pricing/public${suffix}`);
  },
};

export const subscription = {
  getDetails: () => request<SubscriptionData>('/subscription/me'),
  checkout: (plan: string) => request<{ payment_url: string; transaction_id: string }>(`/billing/checkout?plan=${plan}`, { method: 'POST' }),
  sync: (purchasedPlan?: string) => request<{ plan: string; status: string }>('/subscription/sync', {
    method: 'POST',
    body: purchasedPlan ? { purchased_plan: purchasedPlan } : undefined,
  }),
};

export type DemoSessionResponse = {
  access_token: string;
  refresh_token: string | null;
  user: User;
  demo_session: DemoSessionInfo;
};

function detectCountryCode(): string | undefined {
  try {
    const locales = getLocales();
    // e.g. a regional locale tag gives its country code
    const region = locales[0]?.regionCode;
    if (region) return region.toUpperCase();
  } catch {}
  return undefined;
}

export const demo = {
  createSession: (demoType: string, countryCode?: string) =>
    request<DemoSessionResponse>('/demo/session', { method: 'POST', body: { demo_type: demoType, country_code: countryCode ?? detectCountryCode() } }),
  getCurrentSession: () => request<DemoSessionInfo>('/demo/session/me'),
  captureContact: (email: string) =>
    request<DemoSessionInfo>('/demo/session/contact', { method: 'POST', body: { email } }),
};

export type Location = {
  location_id: string;
  name: string;
  type?: string | null;
  parent_id?: string | null;
  description?: string;
  store_id?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export const locations = {
  list: () => request<Location[]>('/locations'),
  create: (data: { name: string; type?: string | null; parent_id?: string | null; is_active?: boolean }) =>
    request<Location>('/locations', { method: 'POST', body: data }),
  update: (id: string, data: { name?: string | null; type?: string | null; parent_id?: string | null; is_active?: boolean | null }) =>
    request<Location>(`/locations/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => request<{ message: string }>(`/locations/${id}`, { method: 'DELETE' }),
  generate: (data: {
    levels: Array<{
      type?: string | null;
      mode: 'range' | 'names';
      start?: number;
      end?: number;
      prefix?: string | null;
      suffix?: string | null;
      names?: string[];
    }>;
    root_parent_id?: string | null;
    reactivate_existing?: boolean;
  }) => request<{
    created_count: number;
    reused_count: number;
    total_count: number;
    levels_count: number;
    root_parent_id?: string | null;
  }>('/locations/generate', { method: 'POST', body: data }),
};

export const tables = {
    list: () => request<any[]>('/tables'),
    create: async (data: { name: string; capacity: number; zone?: string; pos_x?: number; pos_y?: number; shape?: string }) => {
      const res = await request<any>('/tables', { method: 'POST', body: data });
      if (res?.offline_pending) return applyOfflineTableCreate(data);
      return res;
    },
    update: async (id: string, data: any) => {
      const res = await request<any>(`/tables/${id}`, { method: 'PUT', body: data });
      if (res?.offline_pending) return applyOfflineTableUpdate(id, data);
      return res;
    },
    act: async (id: string, action: 'reserve' | 'seat' | 'clean' | 'free' | 'bill', data?: { covers?: number; manager_pin?: string }) => {
      const res = await request<any>(`/tables/${id}/actions/${action}`, { method: 'POST', body: data || {} });
      if (res?.offline_pending) return applyOfflineTableAction(id, action, data);
      return res;
    },
    reserve: (id: string) => tables.act(id, 'reserve'),
    seat: (id: string, data?: { covers?: number }) => tables.act(id, 'seat', data),
    clean: (id: string) => tables.act(id, 'clean'),
    free: (id: string) => tables.act(id, 'free'),
    requestBill: (id: string) => tables.act(id, 'bill'),
    transfer: async (tableId: string, targetTableId: string) => {
      const res = await request<any>(`/tables/${tableId}/transfer`, { method: 'POST', body: { target_table_id: targetTableId } });
      if (res?.offline_pending) return applyOfflineTableTransfer(tableId, targetTableId);
      return res;
    },
    merge: async (tableId: string, sourceTableIds: string[]) => {
      const res = await request<any>(`/tables/${tableId}/merge`, { method: 'POST', body: { source_table_ids: sourceTableIds } });
      if (res?.offline_pending) return applyOfflineTableMerge(tableId, sourceTableIds);
      return res;
    },
    delete: (id: string) => request<{ message: string }>(`/tables/${id}`, { method: 'DELETE' }),
};

export const reservations = {
    list: (date?: string) => request<any[]>(`/reservations${date ? `?date=${date}` : ''}`),
    create: async (data: any) => {
      const res = await request<any>('/reservations', { method: 'POST', body: data });
      if (res?.offline_pending) return applyOfflineReservationCreate(data);
      return res;
    },
    update: async (id: string, data: any) => {
      const res = await request<any>(`/reservations/${id}`, { method: 'PUT', body: data });
      if (res?.offline_pending) return applyOfflineReservationUpdate(id, data, data?.date);
      return res;
    },
    delete: (id: string) => request<{ message: string }>(`/reservations/${id}`, { method: 'DELETE' }),
    arrive: async (id: string, tableId?: string) => {
      const res = await request<any>(`/reservations/${id}/arrive`, { method: 'PUT', body: tableId ? { table_id: tableId } : {} });
      if (res?.offline_pending) {
        if (tableId) await applyOfflineTableAction(tableId, 'seat');
        return applyOfflineReservationUpdate(id, { status: 'arrived', ...(tableId ? { table_id: tableId } : {}) });
      }
      return res;
    },
};

export const kitchen = {
    pending: (station?: string) => request<any[]>(`/kitchen/pending${station ? `?station=${station}` : ''}`),
    ready: () => request<any[]>('/kitchen/ready'),
    pickup: async (saleId: string) => {
      const res = await request<any>(`/sales/${saleId}/pickup`, { method: 'POST' });
      if (res?.offline_pending) await applyOfflineKitchenServeOrPickup(saleId, 'pickup');
      return res;
    },
    sendToKitchen: (saleId: string) => request<any>(`/sales/${saleId}/send-kitchen`, { method: 'POST' }),
    markItemReady: async (saleId: string, itemIdx: number, ready: boolean = true) => {
      const res = await request<any>(`/kitchen/${saleId}/items/${itemIdx}/ready`, { method: 'PUT', body: { ready } });
      if (res?.offline_pending) await applyOfflineKitchenItemReady(saleId, itemIdx);
      return res;
    },
    serveOrder: async (saleId: string) => {
      const res = await request<any>(`/sales/${saleId}/serve`, { method: 'POST' });
      if (res?.offline_pending) await applyOfflineKitchenServeOrPickup(saleId, 'serve');
      return res;
    },
    recall: (saleId: string) => request<any>(`/sales/${saleId}/recall`, { method: 'POST' }),
    toggle86: (productId: string, isSoldOut?: boolean) =>
      request<{ product_id: string; name: string; is_sold_out: boolean }>(
        `/kitchen/products/${productId}/toggle-86`,
        { method: 'POST', body: typeof isSoldOut === 'boolean' ? { is_sold_out: isSoldOut } : {} },
      ),
};

export const restaurantOrders = {
    listOpen: () => request<any[]>('/restaurant/open-orders'),
    paymentOptions: () => request<RestaurantPaymentOptions>('/restaurant/payment-options'),
    getTableOrder: (tableId: string) => request<any>(`/tables/${tableId}/order`),
    openOrder: async (data: { table_id?: string; covers?: number; items: any[]; notes?: string; service_type?: string; kitchen_sent?: boolean; table_name?: string; total_amount?: number; manager_pin?: string }) => {
      const res = await request<any>('/sales', { method: 'POST', body: { ...data, status: 'open', payment_method: 'cash' } });
      if (res?.offline_pending) return applyOfflineOrderCreated(data);
      return res;
    },
    addItems: (saleId: string, items: any[], managerPin?: string) => request<any>(`/sales/${saleId}/items`, { method: 'POST', body: { items, ...(managerPin ? { manager_pin: managerPin } : {}) } }),
    voidItem: (saleId: string, itemIdx: number, reason: string, managerPin?: string) =>
        request<any>(`/sales/${saleId}/items/${itemIdx}/void`, {
          method: 'POST',
          body: managerPin ? { reason, manager_pin: managerPin } : { reason },
        }),
    finalize: (saleId: string, data: { payment_method?: string; payments?: any[]; tip_amount?: number; packaging_fee?: number; discount_amount?: number; service_charge_percent?: number; covers?: number; manager_pin?: string; stripe_payment_intent_id?: string }) =>
        request<any>(`/sales/${saleId}/finalize`, { method: 'POST', body: data }),
    partialPayments: (saleId: string, data: { payments: any[]; tip_amount?: number; packaging_fee?: number; discount_amount?: number; service_charge_percent?: number; covers?: number }) =>
        request<any>(`/sales/${saleId}/partial-payments`, { method: 'POST', body: data }),
    cancel: (saleId: string, reason?: string) =>
        request<any>(`/sales/${saleId}/cancel`, { method: 'POST', body: reason ? { reason } : {} }),
    stats: (period?: 'today' | '7d' | '30d' | 'month') =>
        request<any>(`/restaurant/stats${period ? `?period=${period}` : ''}`),
    openCashSession: (data: { opening_cash: number; service_label?: string; notes?: string }) =>
        request<any>('/restaurant/cash-session/open', { method: 'POST', body: data }),
    cancelCashSessionOpening: () =>
        request<any>('/restaurant/cash-session/cancel-opening', { method: 'POST' }),
    currentCashSession: () =>
        request<{ open: boolean; session: any | null; summary: any | null; blind_cash_close?: boolean }>('/restaurant/cash-session/current'),
    closeCashSession: (data: { counted_cash: number; notes?: string }) =>
        request<any>('/restaurant/cash-session/close', { method: 'POST', body: data }),
    zReports: () => request<any[]>('/restaurant/z-reports'),
};

export type PinOperator = {
    user_id: string;
    name: string;
    role: string;
    staff_role_preset?: string | null;
};

export const staffPin = {
    operators: () => rawRequest<PinOperator[]>('/staff/pin-operators'),
    createOperator: (data: { name: string; staff_role_preset: string; pos_pin: string }) =>
      rawRequest<any>('/staff/pin-operators', { method: 'POST', body: data }),
    switchPin: (pin: string, userId?: string) =>
      rawRequest<AuthResponse>('/staff/pin-switch', {
        method: 'POST',
        body: { pin, ...(userId ? { user_id: userId } : {}) },
      }),
    setMyPin: (pin: string | null) =>
      rawRequest<{ has_pos_pin: boolean }>('/profile/pin', {
        method: 'PUT',
        body: { pin: pin ?? '' },
      }),
};

export const academy = {
    status: () => request<{ enabled: boolean; available: boolean; admin_preview: boolean; reason?: string | null }>('/academy/status'),
};


export type OrangeMoneyStatus = {
  environment: 'sandbox' | 'production' | string;
  api_configured: boolean;
  stockman_configured: boolean;
  merchant_code_configured: boolean;
  mobile_money_available?: boolean;
    wave_platform_enabled?: boolean;
    orange_money_platform_enabled?: boolean;
  wave_configured?: boolean;
  orange_money_configured?: boolean;
  merchant_code?: string | null;
};

export type OrangeMoneyIntent = {
  payment_ref: string;
  flow_type: 'subscription' | 'ecommerce' | 'pos' | string;
  merchant_code: string;
  amount: number;
  currency: string;
  reference_id: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | string;
  qr_id?: string | null;
  qr_code?: string | null;
  deep_link?: string | null;
  deep_links?: { MAXIT?: string; OM?: string } | null;
  expires_at?: string | null;
  environment?: string;
  transaction_id?: string | null;
};

export const orangeMoney = {
  status: () => request<OrangeMoneyStatus>('/orange-money/status'),
  updateMerchantCode: (merchantCode: string | null) =>
    request<{ ok: boolean; merchant_code: string | null; merchant_code_configured: boolean }>(
      '/orange-money/merchant-code',
      {
        method: 'PUT',
        body: { merchant_code: merchantCode },
      }
    ),
  createSubscriptionCheckout: (plan: string) =>
    request<OrangeMoneyIntent>('/billing/orange-money/checkout', {
      method: 'POST',
      body: { plan },
    }),
  createPosQr: (data: { amount: number; reference_id?: string; store_name?: string }) =>
    request<OrangeMoneyIntent>('/pos/orange-money/qr', {
      method: 'POST',
      body: data,
    }),
  getPaymentStatus: (paymentRef: string) =>
    request<OrangeMoneyIntent>(`/orange-money/payments/${encodeURIComponent(paymentRef)}`),
  simulateSandboxPayment: (paymentRef: string, status: 'SUCCESS' | 'FAILED' | 'CANCELLED' = 'SUCCESS') =>
    request<{ ok: boolean; idempotent: boolean; payment: OrangeMoneyIntent }>(
      `/orange-money/sandbox/simulate/${encodeURIComponent(paymentRef)}`,
      {
        method: 'POST',
        body: { status },
      }
    ),
};

// Wave dynamique (miroir Orange Money) : le commerçant connecte sa propre clé API
// Wave Business ; Stockman ne tient jamais les fonds. La clé et le secret webhook
// ne sont jamais réaffichés : le statut ne dit que s'ils sont configurés.
export type WaveStatus = {
  connected?: boolean;
  configured?: boolean;
  api_key_configured?: boolean;
  webhook_secret_configured?: boolean;
  environment?: 'sandbox' | 'production' | string;
  mobile_money_available?: boolean;
  wave_platform_enabled?: boolean;
  orange_money_platform_enabled?: boolean;
  wave_configured?: boolean;
  orange_money_configured?: boolean;
  /** Adresse à coller dans Wave Business pour les notifications de paiement. */
  webhook_url?: string | null;
};

/** Connecté = clé API + secret webhook enregistrés (champs tolérants selon la réponse serveur). */
export function isWaveConnected(status: WaveStatus | null | undefined): boolean {
  if (!status) return false;
  if (typeof status.connected === 'boolean') return status.connected;
  if (typeof status.configured === 'boolean') return status.configured;
  return Boolean(status.api_key_configured && status.webhook_secret_configured);
}

export type WaveIntent = {
  payment_ref: string;
  amount: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | string;
  /** Contenu du QR code : le lien de paiement Wave (montant pré-rempli), pas une image. */
  qr_code?: string | null;
  deep_link?: string | null;
  expires_at?: string | null;
  provider?: string;
  environment?: string;
  reference_id?: string;
  transaction_id?: string | null;
};

export const wave = {
  status: () => request<WaveStatus>('/wave/status'),
  updateConnection: (data: { api_key: string; webhook_secret: string }) =>
    request<WaveStatus>('/wave/connection', {
      method: 'PUT',
      body: data,
    }),
  disconnect: () =>
    request<WaveStatus>('/wave/connection', {
      method: 'DELETE',
    }),
  createPosQr: (data: { amount: number; reference_id?: string; store_name?: string }) =>
    request<WaveIntent>('/pos/wave/qr', {
      method: 'POST',
      body: data,
    }),
  getPaymentStatus: (paymentRef: string) =>
    request<WaveIntent>(`/wave/payments/${encodeURIComponent(paymentRef)}`),
};
