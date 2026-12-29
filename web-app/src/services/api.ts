import { syncService } from './syncService';
import type { RestaurantPaymentOptions, RestaurantServiceMode, RestaurantServiceSettings } from '../../../shared/restaurant';
import type {
    BoxtalContentCategory as BoxtalCategory,
    BoxtalEnvironment as BoxtalEnv,
    BoxtalParcelDimensions as BoxtalDims,
    BoxtalSettingsPayload as BoxtalSettings,
    BoxtalStatus as BoxtalState,
} from '../lib/boxtalShipping';
import { trWeb } from '../lib/webText';

// In the browser, always go through the Next.js rewrite proxy so auth cookies stay same-origin.
// On the server, keep the env fallback for non-browser execution contexts.
const IS_BROWSER = typeof window !== 'undefined';
export const API_URL = IS_BROWSER ? '' : (process.env.NEXT_PUBLIC_API_URL || '');
const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'refresh_token';
const OFFLINE_CACHE_PREFIX = 'stockman_api_cache:';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const WEB_ACCESS_MODE_KEY = 'stockman_web_access_mode';
const AI_DUPLICATES_BLOCK_KEY = 'stockman_ai_detect_duplicates_blocked_until';
const AI_DUPLICATES_BLOCK_MS = 12 * 60 * 60 * 1000;
const NON_CACHEABLE_GET_PREFIXES = [
    '/ecommerce/site/onboarding',
    '/ecommerce/site/theme',
    '/ecommerce/site/media',
    '/ecommerce/stripe-connect',
    '/admin/stripe-connect',
    '/admin/boxtal',
    '/admin/whatsapp',
    '/admin/stats/activation',
    '/whatsapp/consent',
    '/ecommerce/boxtal',
    '/ecommerce/site/domain',
    '/ecommerce/denkma',
    '/orange-money',
    '/wave',
    '/pos/wave',
    '/ecommerce/marketing',
    '/admin/marketing',
    '/ai-connector',
    '/admin/ai-connector',
    '/auth/',
    '/demo/session',
    '/demo/session/',
    '/subscription/me',
    '/user/features',
    '/settings',
];

// Idempotency key generator for critical mutations (sales, payments)
const generateIdempotencyKey = () =>
    Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

const IDEMPOTENT_MUTATION_PREFIXES = ['/sales', '/payments', '/stock/movement', '/stock/transfer', '/orders'];

type ApiPerfSample = {
    method: string;
    endpoint: string;
    status: number;
    duration_ms: number;
    ts: string;
};

function isApiPerfEnabled() {
    if (!IS_BROWSER) return false;
    try {
        return localStorage.getItem('stockman_perf') === '1' || process.env.NEXT_PUBLIC_STOCKMAN_PERF === '1';
    } catch {
        return false;
    }
}

function recordApiPerf(sample: ApiPerfSample) {
    if (!IS_BROWSER || !isApiPerfEnabled()) return;
    const host = window as unknown as { __stockmanApiPerf?: ApiPerfSample[] };
    if (!host.__stockmanApiPerf) host.__stockmanApiPerf = [];
    host.__stockmanApiPerf.push(sample);
    if (host.__stockmanApiPerf.length > 500) {
        host.__stockmanApiPerf = host.__stockmanApiPerf.slice(-500);
    }
    console.info(`[API PERF][WEB] ${sample.method} ${sample.endpoint} -> ${sample.status} in ${sample.duration_ms.toFixed(1)}ms`);
}

export const getToken = () => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(TOKEN_KEY);
};
export const setToken = (token: string) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(TOKEN_KEY, token);
};
export const getRefreshToken = () => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
};
export const setRefreshToken = (token: string) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
};

function shouldBypassOfflineCache(endpoint: string) {
    return NON_CACHEABLE_GET_PREFIXES.some((prefix) => endpoint.startsWith(prefix));
}

function clearOfflineApiCache() {
    if (typeof window === 'undefined') return;
    try {
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
            const key = localStorage.key(i);
            if (key && key.startsWith(OFFLINE_CACHE_PREFIX)) {
                localStorage.removeItem(key);
            }
        }
    } catch {
        // ignore storage cleanup issues
    }
}

// Le gating web Starter/Pro (consultation) est décidé et appliqué côté serveur
// (plan + surface web, réponse 403) : aucun flag localStorage ne bloque ni n'autorise.
// Ces fonctions ne font que nettoyer l'ancien flag des navigateurs déjà passés.
export function setWebAccessMode(_mode: 'full' | 'read_only') {
    clearWebAccessMode();
}

export function clearWebAccessMode() {
    if (typeof window === 'undefined') return;
    try { localStorage.removeItem(WEB_ACCESS_MODE_KEY); } catch { /* ignore */ }
}

function getAiDuplicatesBlockedUntil() {
    if (typeof window === 'undefined') return 0;
    const raw = window.localStorage.getItem(AI_DUPLICATES_BLOCK_KEY);
    const parsed = Number(raw || '0');
    return Number.isFinite(parsed) ? parsed : 0;
}

function setAiDuplicatesBlockedUntil(ts: number) {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(AI_DUPLICATES_BLOCK_KEY, String(ts));
}

export const removeToken = () => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    clearWebAccessMode();
    clearOfflineApiCache();
};

type RequestOptions = {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    params?: Record<string, string | number | boolean | undefined>;
};

const ONLINE_ONLY_MUTATION_PREFIXES = [
    '/auth/login',
    '/auth/register',
    '/auth/refresh',
    '/auth/verify',
    '/auth/resend',
    '/auth/complete',
    '/billing',
    '/ecommerce/stripe-connect',
    '/admin/stripe-connect',
    '/admin/boxtal',
    '/admin/whatsapp',
    '/admin/stats/activation',
    '/ecommerce/boxtal',
    '/ecommerce/site/domain',
    '/ecommerce/denkma',
    '/orange-money',
    '/wave',
    '/pos/wave',
    '/ecommerce/marketing',
    '/admin/marketing',
    '/ai-connector',
    '/admin/ai-connector',
    '/subscription/sync',
    '/ai/',
];

function getOfflineCacheKey(endpoint: string) {
    return `${OFFLINE_CACHE_PREFIX}${endpoint}`;
}

interface CachedEntry { data: unknown; ts: number }

function readCachedResponse<T>(endpoint: string): T | null {
    if (shouldBypassOfflineCache(endpoint)) return null;
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(getOfflineCacheKey(endpoint));
        if (!raw) return null;
        const entry: CachedEntry = JSON.parse(raw);
        const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        if (!isOffline && entry.ts && Date.now() - entry.ts > CACHE_TTL_MS) {
            localStorage.removeItem(getOfflineCacheKey(endpoint));
            return null;
        }
        return (entry.data ?? entry) as T;
    } catch {
        return null;
    }
}

function writeCachedResponse(endpoint: string, value: unknown) {
    if (shouldBypassOfflineCache(endpoint)) return;
    if (typeof window === 'undefined') return;
    try {
        const entry: CachedEntry = { data: value, ts: Date.now() };
        localStorage.setItem(getOfflineCacheKey(endpoint), JSON.stringify(entry));
    } catch {
        // ignore cache quota issues
    }
}

function isOnlineOnlyMutation(endpoint: string) {
    return ONLINE_ONLY_MUTATION_PREFIXES.some((prefix) => endpoint.startsWith(prefix));
}

function buildOfflineMutationResponse<T>(endpoint: string, method: string, body: unknown, requestId: string): T {
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
        return {
            ...(body as Record<string, unknown>),
            status: 'pending',
            sync: true,
            offline_pending: true,
            offline_endpoint: endpoint,
            offline_method: method,
            offline_request_id: requestId,
        } as T;
    }
    return {
        status: 'pending',
        sync: true,
        offline_pending: true,
        offline_endpoint: endpoint,
        offline_method: method,
        offline_request_id: requestId,
    } as T;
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

// Mutex: ensures only one refresh request runs at a time across all concurrent 401s
let refreshPromise: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
    try {
        const storedRefreshToken = getRefreshToken();
        const refreshRes = await fetch(`${API_URL}/api/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(storedRefreshToken ? { refresh_token: storedRefreshToken } : {}),
        });
        if (refreshRes.ok) {
            const refreshed = await refreshRes.json().catch(() => null);
            if (refreshed?.access_token) setToken(refreshed.access_token);
            if (refreshed?.refresh_token) setRefreshToken(refreshed.refresh_token);
            return true;
        }
    } catch (refreshErr) {
        console.warn('Auto-refresh failed:', refreshErr);
    }
    return false;
}

async function refreshWithMutex(): Promise<boolean> {
    if (refreshPromise) return refreshPromise;
    refreshPromise = doRefresh().finally(() => { refreshPromise = null; });
    return refreshPromise;
}

function buildEndpointWithParams(endpoint: string, params?: Record<string, string | number | boolean | undefined>) {
    if (!params) return endpoint;
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') return;
        search.set(key, String(value));
    });
    const query = search.toString();
    if (!query) return endpoint;
    return `${endpoint}${endpoint.includes('?') ? '&' : '?'}${query}`;
}

async function performRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, headers = {}, params } = options;
    const reqStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let finalStatus = 0;
    const hasJsonBody = body !== undefined && body !== null && !(body instanceof FormData);
    const finalEndpoint = buildEndpointWithParams(endpoint, params);

    // Attach idempotency key on critical mutations to prevent duplicates on retry
    const extraHeaders: Record<string, string> = {};
    if (method !== 'GET' && IDEMPOTENT_MUTATION_PREFIXES.some((p) => endpoint.startsWith(p))) {
        extraHeaders['X-Idempotency-Key'] = generateIdempotencyKey();
    }
    const bearerToken = getToken();
    if (bearerToken && !endpoint.startsWith('/admin/')) {
        extraHeaders.Authorization = `Bearer ${bearerToken}`;
    }

    const config: RequestInit = {
        method,
        credentials: 'include',
        headers: {
            ...(IS_BROWSER ? { 'X-Stockman-Surface': 'web' } : {}),
            ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
            ...extraHeaders,
            ...headers,
        },
    };

    if (body !== undefined && body !== null) {
        config.body = body instanceof FormData ? (body as any) : JSON.stringify(body);
    }

    let response = await fetch(`${API_URL}/api${finalEndpoint}`, config);
    finalStatus = response.status;

    if (response.status === 401) {
        const skipRefresh = ['/auth/login', '/auth/refresh', '/auth/web-login/exchange'];
        if (!skipRefresh.includes(endpoint)) {
            const refreshed = await refreshWithMutex();
            if (refreshed) {
                response = await fetch(`${API_URL}/api${finalEndpoint}`, config);
                finalStatus = response.status;
            }
        }
        if (response.status === 401 && !skipRefresh.includes(endpoint)) {
            const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
            recordApiPerf({
                method,
                endpoint: finalEndpoint,
                status: 401,
                duration_ms: elapsed,
                ts: new Date().toISOString(),
            });
            removeToken();
            throw new AuthError('Session expirée. Veuillez vous reconnecter.');
        }
    }

    if (!response.ok) {
        const error = await response.json().catch(() => ({ detail: 'Erreur serveur' }));
        let message = 'Erreur serveur';

        console.warn(`API ${response.status} on ${endpoint}:`, error?.detail ?? error);

        if (error.detail) {
            if (typeof error.detail === 'string') {
                message = error.detail;
            } else if (Array.isArray(error.detail)) {
                // Handle FastAPI validation errors: [{"loc": ["body", "email"], "msg": "invalid email", ...}]
                message = error.detail.map((d: any) =>
                    `${d.loc ? d.loc.join('.') + ': ' : ''}${d.msg || JSON.stringify(d)}`
                ).join('\n');
            } else if (typeof error.detail === 'object') {
                message = JSON.stringify(error.detail);
            }
        }

        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
        recordApiPerf({
            method,
            endpoint: finalEndpoint,
            status: response.status,
            duration_ms: elapsed,
            ts: new Date().toISOString(),
        });
        throw new ApiError(message, response.status);
    }

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
    recordApiPerf({
        method,
        endpoint: finalEndpoint,
        status: finalStatus || 200,
        duration_ms: elapsed,
        ts: new Date().toISOString(),
    });
    return response.json();
}

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, params } = options;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const cacheEndpoint = buildEndpointWithParams(endpoint, params);


    if (endpoint.startsWith('/ecommerce/site/onboarding')) return performRequest<T>(endpoint, options);
    // Apparence du site : jamais de cache ni de file hors ligne pour un brouillon ou une publication.
    if (endpoint.startsWith('/ecommerce/site/theme') || endpoint.startsWith('/ecommerce/site/media')) return performRequest<T>(endpoint, options);
    // Stripe Connect : état toujours frais (jamais de cache), liens éphémères et remboursement
    // jamais mis en file hors ligne — une action rejouée plus tard serait fausse ou en double.
    if (endpoint.startsWith('/ecommerce/stripe-connect') || endpoint.startsWith('/admin/stripe-connect') || endpoint.endsWith('/stripe-refund')) return performRequest<T>(endpoint, options);
    // Boxtal : clés API du commerçant, étiquettes et suivi toujours frais, jamais de cache ni de
    // file hors ligne (une étiquette rejouée plus tard serait facturée deux fois sur son compte).
    if (endpoint.startsWith('/ecommerce/boxtal') || endpoint.includes('/boxtal/')) return performRequest<T>(endpoint, options);
    // Connexions IA : consentement et révocation toujours frais, jamais rejoués hors ligne.
    if (endpoint.startsWith('/ai-connector') || endpoint.startsWith('/admin/ai-connector')) return performRequest<T>(endpoint, options);

    if (method === 'GET') {
        if (!online) {
            const cached = readCachedResponse<T>(cacheEndpoint);
            if (cached) return cached;
            throw new ApiError('Mode hors ligne : données non disponibles en cache', 503);
        }

        try {
            const data = await performRequest<T>(endpoint, options);
            writeCachedResponse(cacheEndpoint, data);
            return data;
        } catch (error) {
            if (error instanceof AuthError || shouldBypassOfflineCache(cacheEndpoint)) {
                throw error;
            }
            const cached = readCachedResponse<T>(cacheEndpoint);
            if (cached) return cached;
            throw error;
        }
    }

    try {
        return await performRequest<T>(endpoint, options);
    } catch (error) {
        const offlineNow = (typeof navigator !== 'undefined' && !navigator.onLine) || !online;
        if (!offlineNow) {
            throw error;
        }
        if (body instanceof FormData) {
            throw new ApiError('Cette action nécessite une connexion pour envoyer un fichier.', 503);
        }
        if (isOnlineOnlyMutation(endpoint)) {
            throw new ApiError('Cette action nécessite une connexion internet active.', 503);
        }

        const requestId = syncService.queueRequest({
            endpoint,
            method,
            body,
        });
        return buildOfflineMutationResponse<T>(endpoint, method, body, requestId);
    }
}

// ─── Shared Types ───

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

export type { RestaurantServiceMode, RestaurantServiceSettings };

export type UserFeatures = {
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
};

export type PermissionLevel = 'none' | 'read' | 'write';

export type UserPermissions = {
    dashboard?: PermissionLevel;
    stock?: PermissionLevel;
    accounting?: PermissionLevel;
    crm?: PermissionLevel;
    pos?: PermissionLevel;
    kitchen?: PermissionLevel;
    suppliers?: PermissionLevel;
    staff?: PermissionLevel;
};

export type StorePermissions = Record<string, Partial<UserPermissions>>;

export type VerificationChannel = 'phone' | 'email';

export type User = {
    user_id: string;
    parent_user_id?: string | null;
    name: string;
    email: string;
    store_name?: string;
    country_code?: string;
    role: string;
    permissions?: UserPermissions;
    effective_permissions?: UserPermissions;
    account_id?: string;
    account_roles?: ('billing_admin' | 'org_admin')[];
    store_permissions?: StorePermissions;
    plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
    effective_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
    subscription_plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
    subscription_status?: 'active' | 'expired' | 'cancelled';
    effective_subscription_status?: 'active' | 'expired' | 'cancelled';
    subscription_access_phase?: 'active' | 'grace' | 'restricted' | 'read_only';
    grace_until?: string | null;
    read_only_after?: string | null;
    requires_payment_attention?: boolean;
    can_write_data?: boolean;
    can_use_advanced_features?: boolean;
    currency?: string;
    business_type?: string;
    active_store_id?: string;
    staff_role_preset?: string | null;
    has_pos_pin?: boolean;
    store_ids?: string[];
    is_phone_verified?: boolean;
    is_email_verified?: boolean;
    required_verification?: VerificationChannel | null;
    verification_channel?: VerificationChannel | null;
    signup_surface?: 'mobile' | 'web' | null;
    verification_completed_at?: string | null;
    can_access_app?: boolean;
    can_access_web?: boolean;
    needs_profile_completion?: boolean;
    password_set?: boolean;
    is_demo?: boolean;
    // Modules activés par l'admin Stockman pour le compte (ex. suppliers).
    platform_modules?: Record<string, boolean>;
    demo_session_id?: string | null;
    demo_type?: string | null;
    demo_surface?: string | null;
    demo_expires_at?: string | null;
    first_login_at?: string | null;
    last_login?: string | null;
    last_login_at?: string | null;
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
    trial_ends_at?: string;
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

export type ProductTrashItem = {
    product_id: string;
    name: string;
    deleted_at?: string | null;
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

export type DemoSessionResponse = {
    access_token: string;
    refresh_token?: string;
    user: User;
    demo_session: DemoSessionInfo;
};

export type DashboardLayoutSettings = {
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

export type NotificationChannel = 'in_app' | 'push' | 'email';
export type NotificationSeverity = 'info' | 'warning' | 'critical';

export type NotificationContactMap = {
    default: string[];
    stock: string[];
    procurement: string[];
    finance: string[];
    crm: string[];
    operations: string[];
    billing: string[];
};

export type NotificationPreferences = {
    in_app: boolean;
    push: boolean;
    email: boolean;
    minimum_severity_for_push: NotificationSeverity;
    minimum_severity_for_email: NotificationSeverity;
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
    notification_channels: NotificationChannel[];
    recipient_keys: (keyof NotificationContactMap)[];
    recipient_emails: string[];
    minimum_severity?: NotificationSeverity | null;
    created_at: string;
    updated_at?: string;
};

export type AlertRuleCreate = {
    type: string;
    scope?: 'account' | 'store';
    store_id?: string | null;
    enabled?: boolean;
    threshold_percentage?: number | null;
    notification_channels?: NotificationChannel[];
    recipient_keys?: (keyof NotificationContactMap)[];
    recipient_emails?: string[];
    minimum_severity?: NotificationSeverity | null;
};

export type UserSettings = {
    user_id?: string;
    account_id?: string;
    user_name?: string;
    email?: string;
    language?: string;
    currency?: string;
    modules: Record<string, boolean>;
    simple_mode: boolean;
    push_notifications?: boolean;
    notification_preferences?: NotificationPreferences;
    notification_contacts?: NotificationContactMap;
    store_notification_contacts?: NotificationContactMap;
    tax_enabled?: boolean;
    tax_rate?: number;
    tax_mode?: 'ttc' | 'ht';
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
    billing_contact_name?: string;
    billing_contact_email?: string;
    loyalty?: {
        is_active: boolean;
        ratio: number;
        reward_threshold: number;
    };
    mobile_preferences?: {
        simple_mode: boolean;
        show_manager_zone?: boolean;
    };
    web_preferences?: {
        dashboard_layout?: DashboardLayoutSettings;
    };
    dashboard_layout?: DashboardLayoutSettings;
    reminder_rules?: Record<string, any>;
    expense_categories?: string[];
};

export type Store = {
    store_id: string;
    user_id: string;
    name: string;
    address?: string;
    currency?: string;
    store_notification_contacts?: NotificationContactMap;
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
    tax_enabled?: boolean;
    tax_rate?: number;
    tax_mode?: 'ttc' | 'ht';
    scale_barcode_config?: any;
    accounting_export_config?: any;
    thermal_printer_config?: any;
    created_at: string;
};

export type AccountingSaleHistoryItem = {
    sale_id: string;
    store_id?: string;
    created_at: string;
    total_amount: number;
    subtotal_ht?: number;
    tax_total?: number;
    tax_mode?: string;
    fiscal_seq?: number | null;
    fiscal_hash?: string | null;
    receipt_print_count?: number;
    is_training?: boolean;
    offline_occurred_at?: string | null;
    public_receipt_token?: string | null;
    discount_amount?: number;
    payment_method: string;
    payments?: { method: string; amount: number }[];
    customer_id?: string;
    customer_name?: string;
    status?: string;
    item_count: number;
    items: {
        product_id?: string;
        product_name?: string;
        quantity: number;
        selling_price?: number;
        discount_amount?: number;
        total?: number;
        sold_quantity_input?: number;
        sold_unit?: string;
        original_quantity?: number;
        returned_quantity?: number;
    }[];
    invoice_id?: string;
    invoice_number?: string;
    source?: 'physical' | 'ecommerce';
    ecommerce_order_id?: string | null;
    invoice_label?: string;
    invoice_issued_at?: string;
    cancelled_at?: string;
    cancellation_reason?: string;
    returns?: {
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
    }[];
    returned_total?: number;
    original_total_amount?: number;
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

export type AccountingTopExpenseCategory = {
    category: string;
    label: string;
    amount: number;
    ratio: number;
};

export type AccountingStats = {
    revenue: number;
    cogs: number;
    gross_profit: number;
    net_profit: number;
    total_losses: number;
    expenses: number;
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
    tax_collected: number;
    scope_label?: string;
    summary?: string;
    recommendations?: string[];
    gross_margin_pct?: number;
    net_margin_pct?: number;
    expense_ratio?: number;
    loss_ratio?: number;
    tax_ratio?: number;
    top_expense_categories?: AccountingTopExpenseCategory[];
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
    monthly_summary?: AccountingMonthlySummary[];
};

export type SalesChannel = 'all' | 'physical' | 'ecommerce';

export type AccountingMonthlySummary = {
    month: string;
    revenue: number;
    gross_profit: number;
    expenses: number;
    net_profit: number;
};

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

export type CrmAnalyticsSegment = {
    id: string;
    label: string;
    description: string;
    accent: string;
    count: number;
    examples: string[];
};

export type CrmAnalyticsOverview = {
    days: number;
    summary: string;
    recommendations: string[];
    kpis: {
        total_customers: number;
        active_customers: number;
        new_customers: number;
        inactive_customers: number;
        at_risk_customers: number;
        vip_customers: number;
        average_basket: number;
        repeat_rate: number;
        debt_customers: number;
        debt_balance: number;
        birthdays_soon: number;
    };
    segments: CrmAnalyticsSegment[];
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
    partially_delivered_count?: number;
    cancelled_count?: number;
    on_time_rate?: number;
    full_delivery_rate?: number;
    partial_delivery_rate?: number;
    cancel_rate?: number;
    price_variance_pct?: number;
    average_order_value?: number;
    order_frequency_days?: number;
    score?: number;
    score_label?: 'fiable' | 'a_surveiller' | 'risque';
    recent_incidents?: string[];
    store_breakdown?: {
        store_id?: string;
        store_name: string;
        orders_count: number;
        open_orders: number;
        delivered_orders: number;
        total_spent: number;
    }[];
};

export type SupplierPriceHistoryPoint = {
    order_id: string;
    store_id?: string;
    store_name: string;
    date?: string | null;
    unit_price: number;
    quantity: number;
    total_price: number;
};

export type SupplierCompetitorPrice = {
    supplier_id?: string;
    supplier_name: string;
    supplier_price: number;
    is_preferred?: boolean;
};

export type SupplierPriceHistoryItem = {
    product_id: string;
    product_name: string;
    unit: string;
    current_supplier_price: number;
    last_order_price: number;
    average_price_30d?: number | null;
    average_price_90d?: number | null;
    min_price_90d?: number | null;
    max_price_90d?: number | null;
    latest_change_pct: number;
    last_ordered_at?: string | null;
    points: SupplierPriceHistoryPoint[];
    competitor_prices: SupplierCompetitorPrice[];
};

export type ProcurementOverview = {
    days: number;
    scope_label: string;
    recommendations: string[];
    approval: {
        workflow_enabled: boolean;
        pending_orders: number;
    };
    kpis: {
        total_spend: number;
        open_orders: number;
        suppliers_count: number;
        average_supplier_score: number;
        group_opportunities: number;
        local_replenishment_items: number;
    };
    supplier_ranking: {
        supplier_key: string;
        supplier_id?: string;
        supplier_name: string;
        kind: 'manual' | 'marketplace';
        stores_count: number;
        orders_count: number;
        open_orders: number;
        total_spend: number;
        avg_order_value: number;
        avg_lead_time_days: number;
        on_time_rate: number;
        full_delivery_rate: number;
        partial_delivery_rate: number;
        cancel_rate: number;
        price_variance_pct: number;
        score: number;
        score_label: 'fiable' | 'a_surveiller' | 'risque';
        recent_incidents: string[];
    }[];
    store_summaries: {
        store_id: string;
        store_name: string;
        spent: number;
        open_orders: number;
        critical_replenishments: number;
        active_suppliers: number;
    }[];
    group_opportunities: {
        supplier_id?: string;
        supplier_name: string;
        stores_count: number;
        total_estimated_amount: number;
        total_recommended_quantity: number;
        stores: {
            store_id?: string;
            store_name: string;
            items_count: number;
            estimated_total: number;
            items: {
                product_id: string;
                product_name: string;
                suggested_quantity: number;
                estimated_total: number;
            }[];
        }[];
    }[];
    local_suggestions: {
        store_id: string;
        store_name: string;
        product_id: string;
        product_name: string;
        supplier_id?: string;
        supplier_name: string;
        current_quantity: number;
        min_stock: number;
        suggested_quantity: number;
        supplier_price: number;
        estimated_total: number;
    }[];
};

export type SupplierProduct = {
    link_id: string;
    supplier_id: string;
    product_id: string;
    supplier_price: number;
    supplier_sku?: string;
    is_preferred?: boolean;
    user_id?: string;
    created_at?: string;
};

export type SupplierProductCreate = {
    supplier_id: string;
    product_id: string;
    supplier_price: number;
    supplier_sku?: string;
    is_preferred?: boolean;
};

export type SupplierProductUpdate = {
    supplier_price?: number;
    supplier_sku?: string;
    is_preferred?: boolean;
};

export type SupplierProductLink = SupplierProduct & {
    product: any;
};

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
    rating_average: number;
    rating_count: number;
    is_verified: boolean;
    created_at: string;
    updated_at: string;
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
    image_url?: string;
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
    image_url?: string;
    publication_status?: string;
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

export type MarketplaceSupplier = SupplierProfileData & {
    name?: string;
    supplier_user_id?: string;
    category?: string;
    country_code?: string;
    city?: string;
    rating?: number;
    is_verified?: boolean;
    logo_url?: string;
    catalog_count: number;
};

export type MarketplaceSupplierDetail = {
    profile: SupplierProfileData;
    catalog: CatalogProductData[];
    ratings: SupplierRatingData[];
};

export type MarketplaceCatalogProduct = CatalogProductData & {
    supplier_name: string;
    supplier_city: string;
    supplier_rating: number;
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
    product?: any;
    mapped_product_id?: string;
};

export type OrderFull = Order & {
    supplier: any;
    items: OrderItem[];
};

export type SupplierOrderData = Order & {
    shopkeeper_name: string;
    shopkeeper_user_id: string;
    items_count: number;
    items: OrderItem[];
    items_preview?: string[];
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

export type SupplierClientData = {
    id: string;
    name: string;
    latest_order_at?: string;
    total_orders: number;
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
    selling_price?: number;
};

export type AnalyticsFilterOption = {
    id: string;
    label: string;
    hint?: string;
};

export type AnalyticsPeriodOption = {
    label: string;
    days: number;
};

export type AnalyticsFilterMeta = {
    stores: AnalyticsFilterOption[];
    categories: AnalyticsFilterOption[];
    suppliers: AnalyticsFilterOption[];
    periods: AnalyticsPeriodOption[];
};

export type AnalyticsFilters = {
    days?: number;
    start_date?: string;
    end_date?: string;
    store_id?: string;
    category_id?: string;
    supplier_id?: string;
};

export type AnalyticsExecutiveOverview = {
    currency: string;
    days: number;
    scope_label?: string;
    summary: string;
    recommendations: string[];
    kpis: {
        revenue: number;
        previous_revenue: number;
        revenue_delta: number;
        gross_profit: number;
        previous_gross_profit: number;
        gross_profit_delta: number;
        sales_count: number;
        previous_sales_count: number;
        sales_count_delta: number;
        average_ticket: number;
        previous_average_ticket: number;
        average_ticket_delta: number;
        stock_value: number;
        stock_turnover_ratio: number;
        low_stock_count: number;
        out_of_stock_count: number;
        dormant_products_count: number;
        total_products: number;
    };
    top_products: {
        product_id: string;
        name: string;
        revenue: number;
        quantity: number;
        gross_profit: number;
    }[];
    top_categories: {
        category_id?: string;
        name: string;
        revenue: number;
        quantity: number;
        gross_profit: number;
    }[];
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

export type AnalyticsStockProductRisk = {
    product_id: string;
    name: string;
    quantity: number;
    stock_value: number;
    store_id?: string;
    min_stock?: number;
    max_stock?: number;
    shortage?: number;
    overstock_units?: number;
    suggested_order?: number;
    expiry_date?: string;
};

export type AnalyticsStockHealth = {
    currency: string;
    days: number;
    kpis: {
        stock_value: number;
        stock_turnover_ratio: number;
        low_stock_count: number;
        out_of_stock_count: number;
        overstock_count: number;
        dormant_products_count: number;
        expiring_soon_count: number;
        total_products: number;
        replenishment_candidates_count: number;
    };
    critical_products: AnalyticsStockProductRisk[];
    overstock_products: AnalyticsStockProductRisk[];
    dormant_products: AnalyticsStockProductRisk[];
    expiring_products: AnalyticsStockProductRisk[];
    replenishment_candidates: AnalyticsStockProductRisk[];
};

export type AnalyticsStockAbcItem = {
    product_id: string;
    name: string;
    class: 'A' | 'B' | 'C';
    sales_count: number;
    revenue: number;
    quantity: number;
    unit: string;
    stock_value: number;
    share_of_revenue: number;
    gross_profit: number;
    recommendation: string;
};

export type AnalyticsStockAbc = {
    currency: string;
    days: number;
    totals: {
        revenue: number;
        product_count: number;
        class_a_count: number;
        class_b_count: number;
        class_c_count: number;
    };
    classes: {
        A: AnalyticsStockAbcItem[];
        B: AnalyticsStockAbcItem[];
        C: AnalyticsStockAbcItem[];
    };
};

export type AnalyticsKpiDetailColumn = {
    key: string;
    label: string;
};

export type AnalyticsKpiDetail = {
    title: string;
    description: string;
    export_name: string;
    columns: AnalyticsKpiDetailColumn[];
    rows: Record<string, any>[];
    total_rows: number;
};

export type AuthResponse = {
    access_token: string;
    refresh_token?: string;
    user: User;
};

export type VerificationStatus = {
    completed: boolean;
    user: User;
};

// ─── Production Types ───

export type RecipeIngredient = {
    product_id: string;
    name?: string;
    quantity: number;
    unit: string;
};

export type Recipe = {
    recipe_id: string;
    store_id?: string;
    name: string;
    category?: string;
    description?: string;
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
    suggested_price: number;
    margin_percent: number;
    is_active: boolean;
    created_at: string;
};

export type ProductionOrder = {
    order_id: string;
    recipe_id: string;
    recipe_name: string;
    batch_multiplier: number;
    planned_output: number;
    actual_output?: number;
    output_unit: string;
    status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
    planned_date?: string;
    started_at?: string;
    completed_at?: string;
    total_material_cost: number;
    waste_quantity: number;
    notes?: string;
    created_at: string;
};

export type ProductionDashboard = {
    today_productions: number;
    month_productions: number;
    month_cost: number;
    waste_percent: number;
    active_recipes: number;
    in_progress: number;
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
    paid?: boolean;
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

// Ported services (Subset for the MVP)
export const publicSettings = {
    // Durée de l'essai gratuit offert à l'inscription, réglée par l'admin.
    getTrial: () => request<{ months: number; days: number }>('/settings/trial'),
};

export const auth = {
    getRestaurantRegistration: () => request<{ enabled: boolean }>('/auth/restaurant-registration'),
    exchangeWebLogin: async (code: string) => {
        removeToken();
        const session = await performRequest<AuthResponse>('/auth/web-login/exchange', {
            method: 'POST', body: { code },
        });
        setToken(session.access_token);
        if (session.refresh_token) setRefreshToken(session.refresh_token);
        return session;
    },
    login: async (email: string, password: string) => {
        removeToken();
        const session = await request<AuthResponse>('/auth/login', {
            method: 'POST',
            body: { email, password },
        });
        setToken(session.access_token);
        if (session.refresh_token) setRefreshToken(session.refresh_token);
        return session;
    },
    requestPasswordReset: (email: string) =>
      request<{ message: string }>('/auth/password-reset/request', { method: 'POST', body: { email } }),
    confirmPasswordReset: (token: string, newPassword: string) =>
      request<{ message: string }>('/auth/password-reset/confirm', { method: 'POST', body: { token, new_password: newPassword } }),
    me: () => request<User>('/auth/me'),
    updateProfile: (data: { name?: string; currency?: string; country_code?: string; business_type?: string }) =>
        request<any>('/auth/profile', { method: 'PUT', body: data }),
    changePassword: (data: { old_password: string; new_password: string }) =>
        request<{ message: string }>('/auth/change-password', { method: 'POST', body: data }),
    setPassword: (data: { new_password: string }) =>
        request<{ message: string }>('/auth/set-password', { method: 'POST', body: data }),
    register: (data: {
        email: string; password: string; name: string; store_name?: string;
        role: string; phone?: string; business_type?: string; how_did_you_hear?: string;
        plan?: 'starter' | 'pro' | 'enterprise';
        currency?: string;
        country_code?: string;
        signup_surface?: 'mobile' | 'web';
        website?: string;
        form_started_at?: number;
        has_existing_website?: boolean;
        existing_website_url?: string;
    }) => {
        removeToken();
        return request<AuthResponse>('/auth/register', { method: 'POST', body: data }).then((session) => {
            setToken(session.access_token);
            if (session.refresh_token) setRefreshToken(session.refresh_token);
            return session;
        });
    },
    socialLogin: (firebaseIdToken: string, signupSurface: 'mobile' | 'web' = 'web') => {
        removeToken();
        return request<AuthResponse>('/auth/verify-social', { method: 'POST', body: { firebase_id_token: firebaseIdToken, signup_surface: signupSurface } }).then((session) => {
            setToken(session.access_token);
            if (session.refresh_token) setRefreshToken(session.refresh_token);
            return session;
        });
    },
    completeSocialProfile: (data: {
        name?: string;
        country_code: string;
        phone: string;
        business_type: string;
        how_did_you_hear?: string;
        new_password?: string;
        has_existing_website?: boolean;
        existing_website_url?: string;
    }) =>
        request<{ message: string; user: User }>('/auth/complete-social-profile', { method: 'PUT', body: data }),
    verifyEmail: (otp: string) =>
        request<{ message: string; user: User }>('/auth/verify-email', { method: 'POST', body: { otp } }),
    resendEmailOtp: () =>
        request<{ message: string; otp_fallback?: string }>('/auth/resend-email-otp', { method: 'POST' }),
    verificationStatus: () =>
        request<VerificationStatus>('/auth/verification-status'),
    logout: async () => {
        try {
            return await request<{ message: string }>('/auth/logout', { method: 'POST' });
        } finally {
            removeToken();
        }
    },
    deleteAccount: (password: string) => request<{ message: string }>('/profile', {
        method: 'DELETE',
        body: { password },
    }),
};

// Reprise des données d'un ancien logiciel ou d'un cahier (produits, fournisseurs, clients et dettes, ventes, dépenses).
export type MigrationKind = 'products' | 'suppliers' | 'customers' | 'sales' | 'expenses' | 'ignore';

export type MigrationAdminTarget = {
    userId: string;
    storeId?: string;
    storeName?: string;
    merchantName?: string;
};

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
    sales_ready?: number;
    already_imported?: number;
    revenue?: number;
    first_date?: string | null;
    last_date?: string | null;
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

// Jamais de file hors ligne : ces actions se font connecté, ou pas du tout (reprise des données, solde de départ).
function onlineOnlyRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    return performRequest<T>(endpoint, options);
}

const migrationBase = (adminTarget?: MigrationAdminTarget) =>
    adminTarget ? `/admin/users/${encodeURIComponent(adminTarget.userId)}/data-migration` : '/data-migration';

const withMigrationStore = (path: string, adminTarget?: MigrationAdminTarget) =>
    adminTarget?.storeId
        ? `${path}${path.includes('?') ? '&' : '?'}store_id=${encodeURIComponent(adminTarget.storeId)}`
        : path;

export const dataMigration = {
    analyze: (formData: FormData, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationDraft>(withMigrationStore(`${migrationBase(adminTarget)}/analyze`, adminTarget), { method: 'POST', body: formData }),
    analyzeText: (text: string, draftId?: string, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationDraft>(withMigrationStore(`${migrationBase(adminTarget)}/analyze-text`, adminTarget), {
            method: 'POST',
            body: { text, draft_id: draftId || undefined },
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
        onlineOnlyRequest<{ job_id: string; status: 'running'; normalized_url: string }>('/data-migration/analyze-website', {
            method: 'POST',
            body: payload,
        }),
    getWebsiteJob: (jobId: string) =>
        onlineOnlyRequest<WebsiteImportJob>(`/data-migration/website-jobs/${encodeURIComponent(jobId)}`),
    getLatestWebsiteJob: () =>
        onlineOnlyRequest<{ job: WebsiteImportJob | null }>('/data-migration/website-jobs/latest'),
    dismissWebsiteJob: (jobId: string) =>
        onlineOnlyRequest<{ ok: boolean }>(`/data-migration/website-jobs/${encodeURIComponent(jobId)}/dismiss`, { method: 'POST' }),
    append: (draftId: string, formData: FormData, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationDraft>(`${migrationBase(adminTarget)}/drafts/${draftId}/append`, { method: 'POST', body: formData }),
    updateRow: (draftId: string, index: number, rowIndex: number, values: Record<string, any>, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/rows/${rowIndex}`, { method: 'PUT', body: { values } }),
    deleteRow: (draftId: string, index: number, rowIndex: number, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/rows/${rowIndex}`, { method: 'DELETE' }),
    addRow: (draftId: string, index: number, values: Record<string, any>, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/rows`, { method: 'POST', body: { values } }),
    setKind: (draftId: string, index: number, kind: MigrationKind, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/kind`, { method: 'PUT', body: { kind } }),
    setMapping: (draftId: string, index: number, mapping: Record<string, string>, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/mapping`, { method: 'PUT', body: { mapping } }),
    setOptions: (
        draftId: string,
        index: number,
        options: { duplicate_mode?: 'skip' | 'update'; preserve_stock_on_update?: boolean; import_negative_debt_as_credit?: boolean },
        adminTarget?: MigrationAdminTarget,
    ) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/options`, { method: 'PUT', body: options }),
    getRows: (
        draftId: string,
        index: number,
        params: { offset?: number; limit?: number; errors_only?: boolean } = {},
        adminTarget?: MigrationAdminTarget,
    ) => {
        const qs = new URLSearchParams();
        if (params.offset !== undefined) qs.set('offset', String(params.offset));
        if (params.limit !== undefined) qs.set('limit', String(params.limit));
        if (params.errors_only) qs.set('errors_only', 'true');
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return onlineOnlyRequest<MigrationRowsPage>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/rows${suffix}`);
    },
    enrichBarcodes: (draftId: string, index: number, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationTable>(`${migrationBase(adminTarget)}/drafts/${draftId}/tables/${index}/enrich-barcodes`, { method: 'POST' }),
    confirm: (draftId: string, unnamedLabel?: string, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationReport>(`${migrationBase(adminTarget)}/drafts/${draftId}/confirm`, { method: 'POST', body: { unnamed_label: unnamedLabel } }),
    batches: (adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<{ batches: MigrationBatch[] }>(withMigrationStore(`${migrationBase(adminTarget)}/batches`, adminTarget)),
    undo: (batchId: string, adminTarget?: MigrationAdminTarget) =>
        onlineOnlyRequest<MigrationUndoResult>(`${migrationBase(adminTarget)}/batches/${batchId}/undo`, { method: 'POST' }),
    downloadTemplate: async (): Promise<Blob> => {
        const token = getToken();
        const res = await fetch(`${API_URL}/api/data-migration/template.xlsx`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error(trWeb('web_text.telechargement_du_modele_impossible_e4837d', 'Téléchargement du modèle impossible.'));
        return res.blob();
    },
};

export const products = {
    list: (categoryId?: string, skip = 0, limit = 50, locationId?: string, isMenuItem?: boolean, search?: string) => {
        const qs = new URLSearchParams();
        if (categoryId) qs.set('category_id', categoryId);
        if (locationId) qs.set('location_id', locationId);
        if (typeof isMenuItem === 'boolean') qs.set('is_menu_item', String(isMenuItem));
        if (search) qs.set('search', search);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<any>(`/products?${qs.toString()}`);
    },
    get: (id: string) => request<any>(`/products/${id}`),
    create: (data: any) => request<any>('/products', { method: 'POST', body: data }),
    update: (id: string, data: any) => request<any>(`/products/${id}`, { method: 'PUT', body: data }),
    bulkUpdatePrices: (updates: Array<{ product_id: string; purchase_price?: number; selling_price?: number }>) =>
        request<{ updated: number; failed: number; errors: Array<{ product_id: string; message: string }> }>('/products/bulk-update-prices', {
            method: 'POST',
            body: { updates },
        }),
    delete: (id: string) => request<any>(`/products/${id}`, { method: 'DELETE' }),
    createDeleteJob: (productIds: string[]) =>
        request<ProductDeleteJob>('/products/delete-jobs', {
            method: 'POST',
            body: { product_ids: productIds },
        }),
    getActiveDeleteJob: () =>
        request<{ job: ProductDeleteJob | null }>('/products/delete-jobs/active'),
    getDeleteJob: (jobId: string) =>
        request<ProductDeleteJob>(`/products/delete-jobs/${jobId}`),
    transferLocation: (id: string, data: { to_location_id?: string | null; note?: string | null }) =>
        request<any>(`/products/${id}/transfer-location`, { method: 'POST', body: data }),
    importParse: (file: File) => {
        const formData = new FormData();
        formData.append('file', file);
        return request<any>('/products/import/parse', { method: 'POST', body: formData });
    },
    importConfirm: (importData: any[], mapping: any) =>
        request<any>('/products/import/confirm', { method: 'POST', body: { importData, mapping } }),
    importText: (text: string, autoCreate = true) =>
        request<{ products?: any[]; created?: number; count?: number; auto_created?: boolean }>('/products/import/text', {
            method: 'POST',
            body: { text, auto_create: autoCreate },
        }),
    listTrash: (skip = 0, limit = 50) =>
        request<{ items: ProductTrashItem[]; total: number }>(`/products/trash?skip=${skip}&limit=${limit}`),
    restore: (productId: string) =>
        request<any>(`/products/${productId}/restore`, { method: 'POST' }),
    deletePermanent: (productId: string) =>
        request<any>(`/products/${productId}/permanent`, { method: 'DELETE' }),
    getPriceHistory: (id: string) => request<any[]>(`/products/${id}/price-history`),
    batchStockUpdate: (codes: string[], increment: number = 1) =>
        request<{ message: string; updated_count: number; not_found_count?: number; not_found?: string[] }>('/products/batch-stock-update', { method: 'POST', body: { codes, increment } }),
    getStats: (id: string) => request<any>(`/products/${id}/stats`),
};

export type DomainPurchaseQuote = { domain: string; extension: string; currency: string; registrar_cost: number; service_fee: number; total: number; renewal_total: number | null; validation_required: boolean };
export type DomainPurchaseResult = { domain: string; extension: string; available: boolean; validation_required: boolean; quote?: DomainPurchaseQuote };
export type DomainOwnerContact = { firstName: string; lastName: string; bodyName?: string; email: string; phone: string; address1: string; zipCode: string; city: string; country?: string };
export type DomainPurchaseStatus = { enabled: boolean; extensions: string[]; country: string; message: string | null; default_contact?: DomainOwnerContact };
export type DomainTransferRequest = { status: string; request_id: string; domain: string; direction?: 'in' | 'out'; country?: string; already_requested?: boolean; message?: string; created_at?: string };
export type DomainPurchaseOrder = { status: string; order_id: string; domain?: string; quote?: DomainPurchaseQuote; checkout_url?: string; message?: string; cgv_clause?: string; expires_at?: string | null; reminders_due?: number[]; invoice?: { number: string | null; lines: Array<{ label: string; amount: number | null }>; total: number | null; renewal_total: number | null } };
export type AdminNetimSettings = { enabled: boolean; opened: Record<string, Record<string, boolean>>; service_fees: Record<string, Record<string, number>>; low_balance_threshold: number; currency?: string; configured?: boolean; environment?: string };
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
    warning_code?: string | null;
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
    // Paiement par carte Stripe Connect : boutique éligible (France, EUR), carte proposée aux clients.
    stripe_connect_eligible?: boolean;
    stripe_available?: boolean;
    stripe_card_available?: boolean;
    // Livraison Boxtal proposée aux clients (compte du commerçant connecté, réglages complets, activée).
    boxtal_delivery?: boolean;
    show_out_of_stock_products?: boolean;
    show_stock_quantity?: boolean;
    // Checklist de mise en ligne calculée par le serveur.
    readiness?: {
        ready: boolean; done_count: number; total_count: number; missing: string[];
        items: Array<{ key: string; label: string; done: boolean; detail: string; step: string }>;
    } | null;
    // Frais Stripe chiffrés seulement là où ils sont vérifiés (France).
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
} from '../lib/boxtalShipping';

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

// ─── Stripe Connect (paiement par carte des commandes en ligne) ───
// Le client paie directement le compte Stripe Express du commerçant : Stockman ne détient
// jamais les fonds et ne prend aucune commission. Aucun SDK Stripe côté web : le serveur
// renvoie des liens hébergés par Stripe (inscription, espace commerçant, page de paiement).

export type StripeConnectRequirements = {
    counts?: Record<string, number>;
    minimum_deadline_status?: string | null;
    entries_count?: number;
};

export type StripeConnectStatus = {
    // Boutique éligible (zone euro, EUR) ; available est l'alias historique du serveur.
    eligible: boolean;
    available?: boolean;
    // Raison de l'état courant : active, not_connected, onboarding_incomplete,
    // verification_pending, action_required, restricted, rejected, unsupported, closed,
    // disconnected, disabled_by_merchant, platform_disabled, not_configured,
    // country_currency_not_eligible.
    reason_code: string;
    platform_enabled: boolean;
    // Pilote test : interrupteur fermé, boutique autorisée depuis l'admin, mode test uniquement.
    test_pilot?: boolean;
    configured: boolean;
    platform_configured?: boolean;
    livemode: boolean | null;
    country: string;
    shop_name?: string | null;
    country_code?: string;
    currency: string;
    // Commission Stockman : 0 %. Les frais Stripe restent à la charge du commerçant.
    commission_percent: number;
    fees_collector: string | null;
    losses_collector: string | null;
    connected: boolean;
    // Paiement en ligne proposé aux clients par le commerçant (interrupteur Stockman).
    enabled: boolean;
    charges_enabled: boolean;
    payouts_enabled: boolean;
    card_payments_status: string;
    onboarding_status: string;
    requirements_action_required?: boolean;
    requirements: StripeConnectRequirements;
    requirements_summary?: StripeConnectRequirements;
    dashboard_available: boolean;
    onboarding_available: boolean;
    card_available: boolean;
    stripe_available?: boolean;
    payment_methods_available?: boolean;
    last_synced_at: string | null;
    sync_error: string | null;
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

// Lien hébergé par Stripe, à ouvrir tout de suite : il expire vite et ne se réutilise pas.
export type StripeConnectLink = {
    url: string;
    expires_at?: string | number | null;
    status: StripeConnectStatus;
};

export type StripeRefundReason = 'duplicate' | 'fraudulent' | 'requested_by_customer';

export type StripeOrderRefund = {
    refund_id: string | null;
    status: string;
    amount_minor: number;
    amount: number;
    currency: string;
    failure_reason?: string | null;
    created_at?: string | null;
};

export type StripeRefundResult = {
    refund: StripeOrderRefund;
    order: any;
    idempotent: boolean;
};

export const ecommerce = {
    getSetup: () => request<import('../lib/ecommerceSetup').SetupStatus>('/ecommerce/site/onboarding'),
    claimSetup: (data: import('../lib/ecommerceSetup').SetupToken) => request<import('../lib/ecommerceSetup').SetupClaim>('/ecommerce/site/onboarding/claim', { method: 'POST', body: data }),
    respondSetup: (data: import('../lib/ecommerceSetup').SetupToken & { decision: 'configure' | 'later' }) => request('/ecommerce/site/onboarding/respond', { method: 'POST', body: data }),
    releaseSetup: (data: import('../lib/ecommerceSetup').SetupToken) => request('/ecommerce/site/onboarding/release', { method: 'POST', body: data }),
    getTheme: () => request<import('../lib/ecommerceAppearance').ThemeState>('/ecommerce/site/theme'),
    saveThemeDraft: (data: { site_slug: string; lock_version: number; document: import('../lib/ecommerceAppearance').ThemeDocument }) =>
        request<import('../lib/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/draft', { method: 'PUT', body: data }),
    discardThemeDraft: (data: { site_slug: string; lock_version: number }) =>
        request<import('../lib/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/draft/discard', { method: 'POST', body: data }),
    publishTheme: (data: { site_slug: string; lock_version: number; revision_id: string; published_fingerprint: string }) =>
        request<import('../lib/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/publish', { method: 'POST', body: data }),
    changeThemeModel: (data: { site_slug: string; lock_version: number; model_id: string }) =>
        request<import('../lib/ecommerceAppearance').ThemeState>('/ecommerce/site/theme/model', { method: 'POST', body: data }),
    listThemeRevisions: () => request<{ revisions: import('../lib/ecommerceAppearance').ThemeRevisionItem[] }>('/ecommerce/site/theme/revisions'),
    restoreThemeRevision: (revisionId: string, data: { site_slug: string; lock_version: number }) =>
        request<import('../lib/ecommerceAppearance').ThemeState>(`/ecommerce/site/theme/revisions/${encodeURIComponent(revisionId)}/restore`, { method: 'POST', body: data }),
    createThemePreview: (data: { site_slug: string; source: 'draft' | 'published' | 'model'; model_id?: string }) =>
        request<import('../lib/ecommerceAppearance').ThemePreview>('/ecommerce/site/theme/preview', { method: 'POST', body: data }),
    getAiThemeQuota: () =>
        request<{ used: number; limit: number; remaining: number; month: string }>('/ecommerce/site/theme/ai-quota'),
    generateAiTheme: (data: { site_slug: string; prompt: string; extract_logo_colors?: boolean; preferred_model_id?: string }) =>
        request<{
            state: import('../lib/ecommerceAppearance').ThemeState;
            summary: { model_id: string; color_scheme: string; font_pairing: string; brand_color: string; secondary_color: string; source: string };
            extracted_colors?: { brand_color: string; secondary_color: string } | null;
            quota: { used: number; limit: number; remaining: number; month: string };
        }>('/ecommerce/site/theme/ai-generate', { method: 'POST', body: data }),
    listMedia: (kind?: 'logo' | 'image') => request<{ media: import('../lib/ecommerceAppearance').ThemeMediaItem[]; total: number; limit: number }>(`/ecommerce/site/media${kind ? `?kind=${kind}` : ''}`),
    uploadMedia: (data: { site_slug: string; kind: 'logo' | 'image'; data: string; alt?: string }) =>
        request<import('../lib/ecommerceAppearance').ThemeMediaItem>('/ecommerce/site/media', { method: 'POST', body: data }),
    updateMediaAlt: (mediaId: string, data: { site_slug: string; alt: string }) =>
        request<import('../lib/ecommerceAppearance').ThemeMediaItem>(`/ecommerce/site/media/${encodeURIComponent(mediaId)}/alt`, { method: 'POST', body: data }),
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
    requestDomainTransfer: (domain: string, direction: 'in' | 'out') =>
        request<DomainTransferRequest>('/ecommerce/site/domain/purchase/transfer', { method: 'POST', body: { domain, direction } }),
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
        request<{ collections: import('../lib/collectionsPolicies').ShopCollection[] }>('/ecommerce/collections'),
    updateCollections: (collections: import('../lib/collectionsPolicies').ShopCollection[]) =>
        request<{ collections: import('../lib/collectionsPolicies').ShopCollection[] }>('/ecommerce/collections', { method: 'PUT', body: { collections } }),
    getPolicies: () =>
        request<{ policies: import('../lib/collectionsPolicies').ShopPolicies }>('/ecommerce/policies'),
    updatePolicies: (policies: Record<string, { title: string; body: string; enabled: boolean }>) =>
        request<{ policies: import('../lib/collectionsPolicies').ShopPolicies }>('/ecommerce/policies', { method: 'PUT', body: { policies } }),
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
    // Nombre de commandes qui attendent un geste du commerçant (pastille du menu).
    getActionCount: () => request<{ count: number }>('/ecommerce/orders/action-count'),
    getOrder: (orderId: string) => request<any>(`/ecommerce/orders/${orderId}`),
    updateOrderStatus: (orderId: string, status: string, paid?: boolean) =>
        request<{ message: string; order: any }>(`/ecommerce/orders/${orderId}/status`, { method: 'PUT', body: paid === undefined ? { status } : { status, paid } }),
    // « Paiement reçu » : le commerçant confirme que le client l'a payé (paid: false corrige une erreur).
    updateOrderPayment: (orderId: string, paid: boolean) =>
        request<{ order: any; changed: boolean }>(`/ecommerce/orders/${encodeURIComponent(orderId)}/payment`, { method: 'PUT', body: { paid } }),
    // Stripe Connect : état du compte Stripe du commerçant. refresh=true resynchronise depuis
    // Stripe (au retour de l'inscription) ; la réponse n'est jamais mise en cache.
    getStripeConnectStatus: (refresh = false) =>
        request<StripeConnectStatus>('/ecommerce/stripe-connect/status', { params: refresh ? { refresh: true } : undefined }),
    // Crée le compte Express s'il n'existe pas encore, ou reprend celui déjà créé.
    createStripeConnectAccount: () =>
        request<StripeConnectStatus>('/ecommerce/stripe-connect/account', { method: 'POST' }),
    // Lien d'inscription ou de reprise hébergé par Stripe (crée le compte au besoin).
    createStripeOnboardingLink: () =>
        request<StripeConnectLink>('/ecommerce/stripe-connect/onboarding-link', { method: 'POST', body: { origin: 'web' } }),
    // Lien vers l'espace Stripe du commerçant (versements, litiges, documents).
    createStripeDashboardLink: () =>
        request<StripeConnectLink>('/ecommerce/stripe-connect/dashboard-link', { method: 'POST', body: { origin: 'web' } }),
    // Proposer ou retirer le paiement en ligne dans la boutique, sans déconnecter le compte Stripe.
    setStripeConnectEnabled: (enabled: boolean) =>
        request<StripeConnectStatus>('/ecommerce/stripe-connect/enabled', { method: 'PUT', body: { enabled } }),
    // Déconnecte Stockman du compte Stripe : le paiement en ligne disparaît de la boutique, le compte
    // Stripe et son historique restent chez Stripe.
    disconnectStripeConnect: () =>
        request<StripeConnectStatus>('/ecommerce/stripe-connect', { method: 'DELETE' }),
    // Moyens de paiement choisis par le commerçant, dans les limites de la plateforme.
    getStripePaymentMethods: () =>
        request<StripePaymentMethods>('/ecommerce/stripe-connect/payment-methods'),
    setStripePaymentMethod: (method: string, enabled: boolean) =>
        request<StripePaymentMethods>(`/ecommerce/stripe-connect/payment-methods/${encodeURIComponent(method)}`, {
            method: 'PUT',
            body: { enabled },
        }),
    // Remboursement Stripe total (sans montant) ou partiel (amountMinor en centimes d'euro).
    // La clé d'idempotence est fournie par l'écran : un même geste rejoué ne rembourse pas deux fois.
    refundOrderWithStripe: (orderId: string, data: { amountMinor?: number; reason?: StripeRefundReason }, idempotencyKey: string) =>
        request<StripeRefundResult>(`/ecommerce/orders/${encodeURIComponent(orderId)}/stripe-refund`, {
            method: 'POST',
            body: {
                ...(data.amountMinor === undefined ? {} : { amount_minor: data.amountMinor }),
                ...(data.reason ? { reason: data.reason } : {}),
            },
            headers: { 'Idempotency-Key': idempotencyKey },
        }),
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
    allocateMaterial: (projectId: string, data: ProjectAllocatePayload) =>
        request<Project>(`/projects/${projectId}/materials`, { method: 'POST', body: data }),
    addLabor: (projectId: string, data: ProjectLaborPayload) =>
        request<Project>(`/projects/${projectId}/labor`, { method: 'POST', body: data }),
    addSituation: (projectId: string, data: ProjectSituationPayload) =>
        request<Project>(`/projects/${projectId}/situations`, { method: 'POST', body: data }),
    addDevisItem: (projectId: string, data: ProjectDevisPayload) =>
        request<Project>(`/projects/${projectId}/devis`, { method: 'POST', body: data }),
    deleteDevisItem: (projectId: string, itemId: string) =>
        request<Project>(`/projects/${projectId}/devis/${itemId}`, { method: 'DELETE' }),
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

export const locations = {
    list: () => request<any[]>('/locations'),
    create: (data: { name: string; type?: string | null; parent_id?: string | null; is_active?: boolean }) => request<any>('/locations', { method: 'POST', body: data }),
    update: (id: string, data: { name?: string | null; type?: string | null; parent_id?: string | null; is_active?: boolean | null }) => request<any>(`/locations/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<any>(`/locations/${id}`, { method: 'DELETE' }),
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

export const userFeatures = {
    get: () => request<UserFeatures>('/user/features'),
    updateRestaurantSettings: (data: Partial<RestaurantServiceSettings>) =>
        request<UserFeatures>('/user/restaurant-settings', { method: 'PUT', body: data }),
};

export const tables = {
    list: () => request<any[]>('/tables'),
    create: (data: { name: string; capacity: number; zone?: string; pos_x?: number; pos_y?: number; shape?: string }) =>
        request<any>('/tables', { method: 'POST', body: data }),
    update: (id: string, data: any) => request<any>(`/tables/${id}`, { method: 'PUT', body: data }),
    act: (id: string, action: 'reserve' | 'seat' | 'clean' | 'free' | 'bill', data?: { covers?: number; manager_pin?: string }) =>
        request<any>(`/tables/${id}/actions/${action}`, { method: 'POST', body: data || {} }),
    reserve: (id: string) => request<any>(`/tables/${id}/actions/reserve`, { method: 'POST', body: {} }),
    seat: (id: string, data?: { covers?: number }) => request<any>(`/tables/${id}/actions/seat`, { method: 'POST', body: data || {} }),
    clean: (id: string) => request<any>(`/tables/${id}/actions/clean`, { method: 'POST', body: {} }),
    free: (id: string) => request<any>(`/tables/${id}/actions/free`, { method: 'POST', body: {} }),
    requestBill: (id: string) => request<any>(`/tables/${id}/actions/bill`, { method: 'POST', body: {} }),
    transfer: (tableId: string, targetTableId: string) =>
        request<any>(`/tables/${tableId}/transfer`, { method: 'POST', body: { target_table_id: targetTableId } }),
    merge: (tableId: string, sourceTableIds: string[]) =>
        request<any>(`/tables/${tableId}/merge`, { method: 'POST', body: { source_table_ids: sourceTableIds } }),
    delete: (id: string) => request<{ message: string }>(`/tables/${id}`, { method: 'DELETE' }),
};

export type PinOperator = {
    user_id: string;
    name: string;
    role: string;
    staff_role_preset?: string | null;
};

export const staffPin = {
    operators: () => request<PinOperator[]>('/staff/pin-operators'),
    createOperator: (data: { name: string; staff_role_preset: string; pos_pin: string }) =>
        request<any>('/staff/pin-operators', { method: 'POST', body: data }),
    switchPin: async (pin: string, userId?: string) => {
        const res = await request<{ access_token: string; refresh_token?: string | null; user: User }>('/staff/pin-switch', {
            method: 'POST',
            body: { pin, ...(userId ? { user_id: userId } : {}) },
        });
        clearOfflineApiCache();
        if (res?.access_token) setToken(res.access_token);
        if (res?.refresh_token) setRefreshToken(res.refresh_token);
        return res;
    },
    setMyPin: (pin: string | null) =>
        request<{ has_pos_pin: boolean }>('/profile/pin', {
            method: 'PUT',
            body: { pin: pin ?? '' },
        }),
};

export const reservations = {
    list: (date?: string) => request<any[]>(`/reservations${date ? `?date=${date}` : ''}`),
    create: (data: any) => request<any>('/reservations', { method: 'POST', body: data }),
    update: (id: string, data: any) => request<any>(`/reservations/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<{ message: string }>(`/reservations/${id}`, { method: 'DELETE' }),
    arrive: (id: string, tableId?: string) => request<any>(`/reservations/${id}/arrive`, { method: 'PUT', body: tableId ? { table_id: tableId } : {} }),
};

export const kitchen = {
    pending: (station?: string) => request<any[]>(`/kitchen/pending${station ? `?station=${station}` : ''}`),
    ready: () => request<any[]>('/kitchen/ready'),
    pickup: (saleId: string) => request<any>(`/sales/${saleId}/pickup`, { method: 'POST' }),
    sendToKitchen: (saleId: string) => request<any>(`/sales/${saleId}/send-kitchen`, { method: 'POST' }),
    markItemReady: (saleId: string, itemIdx: number) => request<any>(`/kitchen/${saleId}/items/${itemIdx}/ready`, { method: 'PUT' }),
    serveOrder: (saleId: string) => request<any>(`/sales/${saleId}/serve`, { method: 'POST' }),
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
    openOrder: (data: { table_id?: string; covers?: number; items: any[]; notes?: string; service_type?: string; manager_pin?: string }) =>
        request<any>('/sales', { method: 'POST', body: { ...data, status: 'open', payment_method: 'cash' } }),
    addItems: (saleId: string, items: any[], managerPin?: string) => request<any>(`/sales/${saleId}/items`, { method: 'POST', body: { items, ...(managerPin ? { manager_pin: managerPin } : {}) } }),
    voidItem: (saleId: string, itemIdx: number, reason: string, managerPin?: string) =>
        request<any>(`/sales/${saleId}/items/${itemIdx}/void`, {
            method: 'POST',
            body: managerPin ? { reason, manager_pin: managerPin } : { reason },
        }),
    removeItem: (saleId: string, itemIdx: number) => request<any>(`/sales/${saleId}/items/${itemIdx}`, { method: 'DELETE' }),
    finalize: (saleId: string, data: { payment_method?: string; payments?: any[]; tip_amount?: number; packaging_fee?: number; discount_amount?: number; service_charge_percent?: number; covers?: number; manager_pin?: string }) =>
        request<any>(`/sales/${saleId}/finalize`, { method: 'POST', body: data }),
    partialPayments: (saleId: string, data: { payments: any[]; tip_amount?: number; packaging_fee?: number; discount_amount?: number; service_charge_percent?: number; covers?: number }) =>
        request<any>(`/sales/${saleId}/partial-payments`, { method: 'POST', body: data }),
    cancel: (saleId: string, reason?: string) =>
        request<any>(`/sales/${saleId}/cancel`, { method: 'POST', body: reason ? { reason } : {} }),
};

export const restaurant = {
    stats: (period?: 'today' | '7d' | '30d' | 'month') => request<{
        period?: string;
        today_revenue: number;
        today_covers: number;
        avg_ticket: number;
        avg_per_cover?: number;
        food_cost_amount?: number;
        food_cost_percent?: number;
        tips_total?: number;
        discounts_total?: number;
        voided_count?: number;
        voided_amount?: number;
        channel_breakdown?: Record<string, { count: number; revenue: number }>;
        tables_total: number;
        tables_occupied: number;
        kitchen_pending: number;
        today_reservations: any[];
        hourly_revenue: { hour: number; revenue: number }[];
        top_dishes: { name: string; qty: number }[];
    }>(`/restaurant/stats${period ? `?period=${period}` : ''}`),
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

export const production = {
    recipes: {
        list: () => request<Recipe[]>('/recipes'),
        get: (id: string) => request<Recipe>(`/recipes/${id}`),
        create: (data: any) => request<Recipe>('/recipes', { method: 'POST', body: data }),
        update: (id: string, data: any) => request<Recipe>(`/recipes/${id}`, { method: 'PUT', body: data }),
        delete: (id: string) => request<{ message: string }>(`/recipes/${id}`, { method: 'DELETE' }),
    },
    orders: {
        list: (status?: string) => request<ProductionOrder[]>(`/production/orders${status ? `?status=${status}` : ''}`),
        create: (recipeId: string, batchMultiplier = 1, notes?: string) =>
            request<ProductionOrder>('/production/orders', { method: 'POST', body: { recipe_id: recipeId, batch_multiplier: batchMultiplier, notes } }),
        start: (id: string) => request<ProductionOrder>(`/production/orders/${id}/start`, { method: 'PUT' }),
        complete: (id: string, actualOutput: number, wasteQuantity = 0) =>
            request<ProductionOrder>(`/production/orders/${id}/complete`, { method: 'PUT', body: { actual_output: actualOutput, waste_quantity: wasteQuantity } }),
        cancel: (id: string) => request<ProductionOrder>(`/production/orders/${id}/cancel`, { method: 'PUT' }),
    },
    dashboard: () => request<ProductionDashboard>('/production/dashboard'),
};

export const catalog = {
    getSectors: () => request<any[]>('/catalog/sectors'),
    browse: (params: { sector?: string; country?: string; search?: string; skip?: number; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params.sector) qs.set('sector', params.sector);
        if (params.country) qs.set('country', params.country);
        if (params.search) qs.set('search', params.search);
        qs.set('skip', (params.skip || 0).toString());
        qs.set('limit', (params.limit || 50).toString());
        return request<any>(`/catalog/browse?${qs.toString()}`);
    },
    import: (catalogIds: string[]) =>
        request<any>('/catalog/import', { method: 'POST', body: { catalog_ids: catalogIds } }),
    importAll: (sector: string, countryCode: string) =>
        request<any>('/catalog/import-all', { method: 'POST', body: { sector, country_code: countryCode } }),
    lookupBarcode: (barcode: string) => request<any>(`/catalog/barcode/${barcode}`),
};

export const dashboard = {
    get: () => request<any>('/dashboard'),
};

export const analytics = {
    getFilterMeta: () => request<AnalyticsFilterMeta>('/analytics/filters/meta'),
    getExecutiveOverview: (filters: AnalyticsFilters = {}) => {
        const qs = new URLSearchParams();
        if (filters.days) qs.set('days', filters.days.toString());
        if (filters.start_date) qs.set('start_date', filters.start_date);
        if (filters.end_date) qs.set('end_date', filters.end_date);
        if (filters.store_id) qs.set('store_id', filters.store_id);
        if (filters.category_id) qs.set('category_id', filters.category_id);
        if (filters.supplier_id) qs.set('supplier_id', filters.supplier_id);
        return request<AnalyticsExecutiveOverview>(`/analytics/executive/overview?${qs.toString()}`);
    },
    getStoreComparison: (filters: AnalyticsFilters = {}) => {
        const qs = new URLSearchParams();
        if (filters.days) qs.set('days', filters.days.toString());
        if (filters.start_date) qs.set('start_date', filters.start_date);
        if (filters.end_date) qs.set('end_date', filters.end_date);
        if (filters.store_id) qs.set('store_id', filters.store_id);
        if (filters.category_id) qs.set('category_id', filters.category_id);
        if (filters.supplier_id) qs.set('supplier_id', filters.supplier_id);
        return request<AnalyticsStoreComparison>(`/analytics/stores/compare?${qs.toString()}`);
    },
    getStockHealth: (filters: AnalyticsFilters = {}) => {
        const qs = new URLSearchParams();
        if (filters.days) qs.set('days', filters.days.toString());
        if (filters.start_date) qs.set('start_date', filters.start_date);
        if (filters.end_date) qs.set('end_date', filters.end_date);
        if (filters.store_id) qs.set('store_id', filters.store_id);
        if (filters.category_id) qs.set('category_id', filters.category_id);
        if (filters.supplier_id) qs.set('supplier_id', filters.supplier_id);
        return request<AnalyticsStockHealth>(`/analytics/stock/health?${qs.toString()}`);
    },
    getStockAbc: (filters: AnalyticsFilters = {}) => {
        const qs = new URLSearchParams();
        if (filters.days) qs.set('days', filters.days.toString());
        if (filters.start_date) qs.set('start_date', filters.start_date);
        if (filters.end_date) qs.set('end_date', filters.end_date);
        if (filters.store_id) qs.set('store_id', filters.store_id);
        if (filters.category_id) qs.set('category_id', filters.category_id);
        if (filters.supplier_id) qs.set('supplier_id', filters.supplier_id);
        return request<AnalyticsStockAbc>(`/analytics/stock/abc?${qs.toString()}`);
    },
    getKpiDetails: (
        context: 'executive' | 'multi_stores' | 'stock_health',
        metric: string,
        filters: AnalyticsFilters = {},
    ) => {
        const qs = new URLSearchParams();
        qs.set('context', context);
        qs.set('metric', metric);
        if (filters.days) qs.set('days', filters.days.toString());
        if (filters.start_date) qs.set('start_date', filters.start_date);
        if (filters.end_date) qs.set('end_date', filters.end_date);
        if (filters.store_id) qs.set('store_id', filters.store_id);
        if (filters.category_id) qs.set('category_id', filters.category_id);
        if (filters.supplier_id) qs.set('supplier_id', filters.supplier_id);
        return request<AnalyticsKpiDetail>(`/analytics/kpi-details?${qs.toString()}`);
    },
};

export const stock = {
    getMovements: (
        productId?: string,
        days?: number,
        startDate?: string,
        endDate?: string,
        skip = 0,
        limit = 50,
        storeId?: string,
        categoryId?: string,
        supplierId?: string,
    ) => {
        const qs = new URLSearchParams();
        if (productId) qs.set('product_id', productId);
        if (days) qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        if (categoryId) qs.set('category_id', categoryId);
        if (supplierId) qs.set('supplier_id', supplierId);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<any>(`/stock/movements?${qs.toString()}`);
    },
    addMovement: (data: { product_id: string; type: 'in' | 'out'; quantity: number; reason?: string; kind?: string; purchase_price?: number; selling_price?: number }) =>
        request<any>('/stock/movement', { method: 'POST', body: data }),
    reverseMovement: (movementId: string) =>
        request<any>(`/stock/movement/${movementId}/reverse`, { method: 'POST' }),
};

export const statistics = {
    get: (days?: number) => request<any>(`/statistics${days ? `?days=${days}` : ''}`),
};

export const inventory = {
    getTasks: (status: string = 'pending') => request<any[]>(`/inventory/tasks?status=${status}`),
    generateTasks: () => request<any>('/inventory/generate', { method: 'POST' }),
    submitResult: (taskId: string, count: number) => request<any>(`/inventory/tasks/${taskId}`, { method: 'PUT', body: { actual_quantity: count } }),
};

export const sales = {
    list: (skip = 0, limit = 50) =>
        request<any[]>(`/sales?skip=${skip}&limit=${limit}`),
    get: (id: string) => request<any>(`/sales/${id}`),
    create: (data: { items: any[]; total_amount: number; payment_method: string; customer_id?: string; packaging_fee?: number; [key: string]: any }) =>
        request<any>('/sales', {
            method: 'POST',
            body: data,
        }),
    cancel: (saleId: string, reason?: string) =>
        request<any>(`/sales/${saleId}/cancel`, { method: 'POST', body: reason ? { reason } : {} }),
    returnItems: (
        saleId: string,
        data: { items: { item_index: number; quantity: number }[]; restock: boolean; reason?: string },
    ) => request<any>(`/sales/${saleId}/return`, { method: 'POST', body: data }),
    recordReceiptPrint: (saleId: string) =>
        request<{ sale_id: string; print_count: number; is_duplicate: boolean; duplicate_number: number; label: string; fiscal_seq?: number; fiscal_hash_short?: string; is_training?: boolean }>(`/sales/${saleId}/receipt-print`, { method: 'POST' }),
    forecast: () => request<any>('/sales/forecast'),
    productForecast: (productId: string) => request<any>(`/sales/forecast/${productId}`),
};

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

export const tapToPay = {
    getStatus: () => request<TapToPayStatus>('/pos/tap-to-pay/status'),
    saveLocation: (payload: { display_name?: string; line1: string; postal_code: string; city: string }) =>
        request<TapToPayStatus>('/pos/tap-to-pay/location', { method: 'PUT', body: payload }),
    setEnabled: (enabled: boolean) =>
        request<TapToPayStatus>('/pos/tap-to-pay/enabled', { method: 'PUT', body: { enabled } }),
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
    getOpeningCash: () => onlineOnlyRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash'),
    setOpeningCash: (amount: number, date?: string) =>
        onlineOnlyRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash', { method: 'PUT', body: { amount, date } }),
    deleteOpeningCash: () => onlineOnlyRequest<{ opening_cash: OpeningCash }>('/accounting/opening-cash', { method: 'DELETE' }),
    getStats: (days?: number, startDate?: string, endDate?: string, channel?: SalesChannel) => {
        const qs = new URLSearchParams();
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (channel && channel !== 'all') qs.set('channel', channel);
        return request<AccountingStats>(`/accounting/stats?${qs.toString()}`);
    },
    getGrandLivre: (days?: number, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        if (days) qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        return request<any>(`/grand-livre?${qs.toString()}`);
    },
    getSalesHistory: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50, storeId?: string) => {
        const qs = new URLSearchParams();
        if (days) qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<{ items: AccountingSaleHistoryItem[]; total: number }>(`/accounting/sales-history?${qs.toString()}`);
    },
    getInvoices: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50, storeId?: string) => {
        const qs = new URLSearchParams();
        if (days) qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<{ items: CustomerInvoice[]; total: number }>(`/invoices?${qs.toString()}`);
    },
    createInvoiceFromSale: (saleId: string) =>
        request<CustomerInvoice>(`/invoices/from-sale/${saleId}`, { method: 'POST' }),
    createFreeInvoice: (data: {
        customer_name?: string;
        customer_id?: string;
        customer_address?: string;
        customer_billing_address?: string;
        customer_delivery_address?: string;
        customer_siren?: string;
        customer_vat_number?: string;
        customer_ninea?: string;
        customer_is_professional?: boolean;
        purchase_order_number?: string;
        payment_due_date?: string;
        items: { description: string; quantity: number; unit_price: number; tax_rate?: number }[];
        discount_amount?: number;
        payment_method?: string;
        paid?: boolean;
        payment_terms?: string;
        notes?: string;
    }) => request<CustomerInvoice>('/invoices/free', { method: 'POST', body: data }),
    getInvoice: (invoiceId: string) =>
        request<CustomerInvoice>(`/invoices/${invoiceId}`),
    // Facture d'une commande en ligne, depuis la commande (livraison comprise).
    createInvoiceFromOrder: (orderId: string) =>
        request<CustomerInvoice>(`/invoices/from-order/${orderId}`, { method: 'POST' }),
    // Avoir relié à la facture d'origine ; sans lignes, avoir total sur le reste.
    createCreditNote: (invoiceId: string, data: { reason?: string; items?: { line_index: number; quantity: number }[] }) =>
        request<CustomerInvoice>(`/invoices/${invoiceId}/credit-note`, { method: 'POST', body: data }),
    getKpiDetails: (metric: string, days?: number, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        qs.set('metric', metric);
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        return request<AnalyticsKpiDetail>(`/accounting/kpi-details?${qs.toString()}`);
    },
    getExportPreview: (standard?: 'fec' | 'syscohada' | 'standard', days?: number, startDate?: string, endDate?: string, storeId?: string) => {
        const qs = new URLSearchParams();
        if (standard) qs.set('standard', standard);
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        return request<any>(`/accounting/exports/preview?${qs.toString()}`);
    },
    downloadFec: async (days?: number, startDate?: string, endDate?: string, storeId?: string): Promise<string> => {
        const qs = new URLSearchParams();
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        return downloadAuthenticatedFile(`/accounting/exports/fec?${qs.toString()}`, 'FEC.txt');
    },
    downloadSyscohada: async (format: 'xlsx' | 'csv', days?: number, startDate?: string, endDate?: string, storeId?: string): Promise<string> => {
        const qs = new URLSearchParams({ format });
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        return downloadAuthenticatedFile(`/accounting/exports/syscohada?${qs.toString()}`, `SYSCOHADA.${format}`);
    },
    downloadSpreadsheet: async (format: 'xlsx' | 'csv', standard?: 'fec' | 'syscohada' | 'standard', days?: number, startDate?: string, endDate?: string, storeId?: string): Promise<string> => {
        const qs = new URLSearchParams({ format });
        if (standard) qs.set('standard', standard);
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        if (storeId) qs.set('store_id', storeId);
        return downloadAuthenticatedFile(`/accounting/exports/spreadsheet?${qs.toString()}`, `COMPTABILITE.${format}`);
    },
    getFacturxReadiness: (invoiceId: string) =>
        request<any>(`/invoices/${encodeURIComponent(invoiceId)}/facturx/check`),
    downloadFacturx: (invoiceId: string, format: 'pdf' | 'xml' = 'pdf'): Promise<string> =>
        downloadAuthenticatedFile(
            `/invoices/${encodeURIComponent(invoiceId)}/facturx?format=${format}`,
            `facture_facturx.${format}`,
        ),
};

async function downloadAuthenticatedFile(endpoint: string, fallbackFilename: string): Promise<string> {
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`${API_URL}/api${endpoint}`, {
        method: 'GET',
        headers,
        credentials: 'include',
    });
    if (!response.ok) {
        let detail = `Erreur HTTP ${response.status}`;
        try {
            const payload = await response.json();
            if (payload?.detail) detail = String(payload.detail);
        } catch {
            // ignore
        }
        throw new Error(detail);
    }
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"|filename=([^;]+)/i);
    const filename = (match?.[1] || match?.[2] || fallbackFilename).trim();
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
    return filename;
}

export const expenses = {
    list: (days?: number, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
        const qs = new URLSearchParams();
        if (days) qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<any>(`/expenses?${qs.toString()}`);
    },
    create: (data: { category: string; amount: number; description?: string; date?: string }) =>
        request<any>('/expenses', {
            method: 'POST',
            body: data,
        }),
    update: (id: string, data: { category: string; amount: number; description?: string; date?: string }) =>
        request<any>(`/expenses/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<any>(`/expenses/${id}`, { method: 'DELETE' }),
    listRecurring: (month?: string) => {
        const qs = month ? `?month=${encodeURIComponent(month)}` : '';
        return request<RecurringExpenseListResponse>(`/expenses/recurring${qs}`);
    },
    createRecurring: (data: { category: string; amount: number; description?: string; day_of_month?: number }) =>
        request<RecurringExpenseItem>('/expenses/recurring', { method: 'POST', body: data }),
    deleteRecurring: (id: string) => request<any>(`/expenses/recurring/${id}`, { method: 'DELETE' }),
    applyRecurring: (month: string, recurringIds?: string[]) =>
        request<{ created: number; month: string }>('/expenses/recurring/apply', {
            method: 'POST',
            body: { month, recurring_ids: recurringIds },
        }),
};

const listCustomersPage = (skip = 0, limit = 50, sortBy = 'name') => request<any>(`/customers?skip=${skip}&limit=${limit}&sort_by=${sortBy}`);

export const customers = {
    list: listCustomersPage,
    // Tous les clients, page par page (le serveur limite une page à 500). onPage affiche la première page sans attendre la suite.
    listAll: async (sortBy = 'name', onPage?: (items: any[], total: number) => void) => {
        const items: any[] = [];
        let total = 0;
        do {
            const response = await listCustomersPage(items.length, 500, sortBy);
            const page: any[] = response?.items ?? (Array.isArray(response) ? response : []);
            total = Number(response?.total ?? page.length);
            items.push(...page);
            onPage?.(items.slice(), total);
            if (page.length === 0) break;
        } while (items.length < total && items.length < 20000);
        return { items, total };
    },
    get: (id: string) => request<any>(`/customers/${id}`),
    getSales: (id: string) => request<any>(`/customers/${id}/sales`),
    getBirthdays: (days = 7) => request<any[]>(`/customers/birthdays?days=${days}`),
    create: (data: { name: string; email?: string; phone?: string; notes?: string; birthday?: string; category?: string }) =>
        request<any>('/customers', {
            method: 'POST',
            body: data,
        }),
    update: (id: string, data: any) =>
        request<any>(`/customers/${id}`, {
            method: 'PUT',
            body: data,
        }),
    saveNotes: (id: string, data: { content?: string | null }) =>
        request<any>(`/customers/${id}/notes`, {
            method: 'POST',
            body: data,
        }),
    delete: (id: string) => request<any>(`/customers/${id}`, { method: 'DELETE' }),
    getDebts: (id: string) => request<any>(`/customers/${id}/debt-history`),
    addDebt: (id: string, data: { amount: number; is_payment: boolean; description?: string; payment_method?: string }) =>
        request<any>(`/customers/${id}/payments`, {
            method: 'POST',
            body: {
                amount: data.amount,
                payment_method: data.payment_method || 'cash',
                notes: data.description,
            }
        }),
    cancelPayment: (customerId: string, paymentId: string, reason?: string) =>
        request<any>(`/customers/${customerId}/payments/${paymentId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, { method: 'DELETE' }),
};

export const promotions = {
    list: () => request<Promotion[]>('/promotions'),
    create: (data: Partial<Promotion>) => request<Promotion>('/promotions', { method: 'POST', body: data }),
    update: (id: string, data: Partial<Promotion>) => request<Promotion>(`/promotions/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<{ message: string }>(`/promotions/${id}`, { method: 'DELETE' }),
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

export const crmAnalytics = {
    getOverview: (days?: number, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        return request<CrmAnalyticsOverview>(`/analytics/crm/overview?${qs.toString()}`);
    },
    getKpiDetails: (metric: string, days?: number, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        qs.set('metric', metric);
        if (typeof days === 'number') qs.set('days', days.toString());
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        return request<AnalyticsKpiDetail>(`/analytics/crm/kpi-details?${qs.toString()}`);
    },
};

export const suppliers = {
    list: () => request<any[]>('/suppliers'),
    get: (id: string) => request<any>(`/suppliers/${id}`),
    create: (data: any) => request<any>('/suppliers', { method: 'POST', body: data }),
    update: (id: string, data: any) => request<any>(`/suppliers/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<any>(`/suppliers/${id}`, { method: 'DELETE' }),
    getProducts: (id: string) => request<SupplierProductLink[]>(`/suppliers/${id}/products`),
    getStats: (id: string) => request<SupplierStats>(`/suppliers/${id}/stats`),
    getPriceHistory: (id: string) => request<SupplierPriceHistoryItem[]>(`/suppliers/${id}/price-history`),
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
    duplicates: () =>
        request<{ items: SupplierDuplicate[] }>('/suppliers/duplicates'),
    merge: (id: string, duplicateId: string) =>
        request<{ message: string; supplier: any }>(`/suppliers/${id}/merge`, {
            method: 'POST', body: { duplicate_id: duplicateId },
        }),
};

// Relation fournisseur (bloc 2) : état d'invitation unique, notifications.
export type SupplierInvitationState = {
    invitation_state: 'none' | 'sent' | 'pending_verification' | 'accepted' | 'expired';
    linked?: boolean;
    link?: string;
    invitation_sent_at?: string | null;
    invitation_expires_at?: string | null;
    invitation_accepted_at?: string | null;
    email_sent?: boolean;
};

export const supplierNotifications = {
    list: (unreadOnly = false) =>
        request<{ items: any[]; unread: number }>(
            `/supplier-notifications${unreadOnly ? '?unread_only=true' : ''}`),
    markRead: (notificationId: string) =>
        request<{ message: string }>(`/supplier-notifications/${notificationId}/read`, { method: 'POST' }),
};

export const procurementAnalytics = {
    getOverview: (filtersOrDays: number | AnalyticsFilters = 90) => {
        const qs = new URLSearchParams();
        if (typeof filtersOrDays === 'number') {
            qs.set('days', filtersOrDays.toString());
        } else {
            if (typeof filtersOrDays.days === 'number') qs.set('days', filtersOrDays.days.toString());
            if (filtersOrDays.start_date) qs.set('start_date', filtersOrDays.start_date);
            if (filtersOrDays.end_date) qs.set('end_date', filtersOrDays.end_date);
            if (filtersOrDays.store_id) qs.set('store_id', filtersOrDays.store_id);
            if (filtersOrDays.supplier_id) qs.set('supplier_id', filtersOrDays.supplier_id);
        }
        if (!qs.has('days') && !qs.has('start_date') && !qs.has('end_date')) {
            qs.set('days', '90');
        }
        return request<ProcurementOverview>(`/analytics/procurement/overview?${qs.toString()}`);
    },
};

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

export const supplier_orders = {
    list: (status?: string, supplierId?: string, startDate?: string, endDate?: string, skip = 0, limit = 50) => {
        const qs = new URLSearchParams();
        if (status) qs.set('status', status);
        if (supplierId) qs.set('supplier_id', supplierId);
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        qs.set('skip', skip.toString());
        qs.set('limit', limit.toString());
        return request<any>(`/orders?${qs.toString()}`);
    },
    get: (id: string) => request<OrderFull>(`/orders/${id}`),
    create: (data: { supplier_id: string; supplier_user_id?: string; items: any[]; notes?: string; expected_delivery?: string }) =>
        request<any>('/orders', {
            method: 'POST',
            body: data,
        }),
    updateStatus: (id: string, status: string) =>
        request<any>(`/orders/${id}/status`, {
            method: 'PUT',
            body: { status },
        }),
    receivePartial: (id: string, items: Array<{ item_id: string; received_quantity: number; actual_unit_price?: number }>, notes?: string) =>
        request<any>(`/orders/${id}/receive-partial`, {
            method: 'PUT',
            body: { items, notes },
            headers: { 'X-Idempotency-Key': generateIdempotencyKey() }
        }),
    getFilterSuppliers: () => request<any[]>('/orders/filter-suppliers'),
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
        request<{ items: any[] }>(`/orders/${orderId}/credit-notes`),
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

export const replenishment = {
    getSuggestions: () => request<any[]>('/replenishment/suggestions'),
    automate: () => request<any>('/replenishment/automate', { method: 'POST' }),
};

// Alerts
export const alerts = {
    list: (skip = 0, limit = 50) =>
        request<any>(`/alerts?skip=${skip}&limit=${limit}`),
    markRead: (id: string) =>
        request<{ message: string }>(`/alerts/${id}/read`, { method: 'PUT' }),
    dismiss: (id: string) =>
        request<{ message: string }>(`/alerts/${id}/dismiss`, { method: 'PUT' }),
};

// Activity Logs
export const activityLogs = {
    list: (skip = 0, limit = 50) =>
        request<any>(`/activity-logs?skip=${skip}&limit=${limit}`),
};

// Settings
export const settings = {
    get: () => request<UserSettings>('/settings'),
    update: (data: Partial<UserSettings> & Record<string, any>) =>
        request<UserSettings>('/settings', { method: 'PUT', body: data }),
};

// Marketplace
export const marketplace = {
    searchSuppliers: (params?: { q?: string; category?: string; city?: string; country_code?: string; min_rating?: number; verified_only?: boolean }) => {
        const qs = new URLSearchParams();
        if (params?.q) qs.append('q', params.q);
        if (params?.category) qs.append('category', params.category);
        if (params?.city) qs.append('city', params.city);
        if (params?.country_code) qs.append('country_code', params.country_code);
        if (params?.min_rating) qs.append('min_rating', params.min_rating.toString());
        if (params?.verified_only) qs.append('verified_only', 'true');
        return request<MarketplaceSupplier[]>(`/marketplace/suppliers?${qs.toString()}`);
    },
    getSupplier: (supplierUserId: string) => request<MarketplaceSupplierDetail>(`/marketplace/suppliers/${supplierUserId}`),
    connectSupplier: (supplierUserId: string) =>
        request<any>(`/marketplace/suppliers/${supplierUserId}/connect`, { method: 'POST' }),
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

export const categories = {
    list: () => request<any[]>('/categories'),
    create: (data: { name: string; color: string; icon?: string }) =>
        request<any>('/categories', { method: 'POST', body: data }),
    update: (id: string, data: { name: string; color: string; icon?: string }) =>
        request<any>(`/categories/${id}`, { method: 'PUT', body: data }),
};

export const ai = {
    dailySummary: (language: string = 'fr') =>
        request<{ summary: string }>(`/ai/daily-summary?lang=${language}`),
    suggestCategory: (name: string, lang: string = 'fr') =>
        request<{ category: string; subcategory: string }>('/ai/suggest-category', {
            method: 'POST',
            body: { product_name: name, language: lang },
        }),
    generateDescription: (name: string, category?: string, subcategory?: string, lang: string = 'fr') =>
        request<{ description: string }>('/ai/generate-description', {
            method: 'POST',
            body: { product_name: name, category, subcategory, language: lang },
        }),
    suggestPrice: (productId: string, lang: string = 'fr') =>
        request<{ suggested_price: number; reasoning: string }>('/ai/suggest-price', {
            method: 'POST',
            body: { product_id: productId, language: lang },
        }),
    basketSuggestions: (productIds: string[]) =>
        request<{ suggestions: any[] }>('/ai/basket-suggestions', {
            method: 'POST',
            body: { product_ids: productIds },
        }),
    scanInvoice: (base64: string, lang: string = 'fr') =>
        request<any>('/ai/scan-invoice', {
            method: 'POST',
            body: { image: base64, language: lang },
        }),
    detectAnomalies: (language: string = 'fr') =>
        request<{ anomalies: any[] }>(`/ai/detect-anomalies?lang=${language}`),
    support: (message: string, history: any[], language: string = 'fr') =>
        request<{ response: string }>('/ai/support', {
            method: 'POST',
            body: { message, history, language, platform: 'web' },
        }),
    voiceToText: (audioBase64: string, language: string = 'fr') =>
        request<{ transcription: string }>('/ai/voice-to-text', {
            method: 'POST',
            body: { audio: audioBase64, language },
        }),
    plAnalysis: (lang: string = 'fr', days: number = 30) =>
        request<{ analysis: string; kpis: any }>(`/ai/pl-analysis?lang=${lang}&days=${days}`),
    churnPrediction: (lang: string = 'fr') =>
        request<{ at_risk: any[]; total_at_risk: number; summary: string }>(`/ai/churn-prediction?lang=${lang}`),
    monthlyReport: (lang: string = 'fr') =>
        request<{ report: string; generated_at: string }>(`/ai/monthly-report?lang=${lang}`),
    replenishmentAdvice: (lang: string = 'fr') =>
        request<{ advice: string; priority_count: number }>(`/ai/replenishment-advice?lang=${lang}`),
    // Vague 1 — algorithmic features
    businessHealthScore: (params?: {
        days?: number;
        start_date?: string;
        end_date?: string;
        store_id?: string;
        category_id?: string;
        supplier_id?: string;
    }) =>
        request<{
            score: number;
            color: string;
            grade?: string;
            has_sufficient_data?: boolean;
            sales_count?: number;
            margin_has_cost_data?: boolean;
            has_any_purchase_price?: boolean;
            has_previous_period?: boolean;
            components: { margin: number; rotation: number; debt_recovery: number; trend: number };
            breakdown?: Record<string, any>;
            revenue_30d?: number;
            previous_revenue?: number;
            stock_value?: number;
            details?: any;
        }>('/ai/business-health-score', { params }),
    dashboardPrediction: (params?: {
        store_id?: string;
        category_id?: string;
        supplier_id?: string;
    }) =>
        request<{
            projected_revenue: number;
            current_revenue: number;
            daily_pace?: number;
            days_elapsed: number;
            active_days_elapsed?: number;
            active_sale_days?: number;
            sales_count?: number;
            days_remaining?: number;
            days_in_month: number;
            prev_month_revenue?: number;
            has_prev_month?: boolean;
            has_prev_history?: boolean;
            has_sufficient_data?: boolean;
            delta_vs_last_month: number;
            confidence: string;
            method: string;
        }>('/ai/dashboard-prediction', { params }),
    salesForecast: (days: number = 7) =>
        request<{
            forecasts: Array<{
                product_id: string;
                name: string;
                current_stock: number;
                velocity_per_day: number;
                trend_coefficient: number;
                forecast_7d: number;
                forecast_30d: number;
                stock_covers_days: number | null;
                alert: string | null;
            }>;
            period_days: number;
        }>(`/ai/sales-forecast?days=${days}`),
    deadstockAnalysis: () =>
        request<any>('/ai/deadstock-analysis'),
    // Vague 2 — intelligence stock
    seasonalityAlerts: () =>
        request<any>('/ai/seasonality-alerts'),
    shrinkageAnalysis: (items: Array<{ product_id: string; counted_quantity: number }>) =>
        request<any>('/ai/shrinkage-analysis', {
            method: 'POST',
            body: { items },
        }),
    detectDuplicates: async (target: 'products' | 'suppliers' = 'products', threshold: number = 0.7) => {
        const blockedUntil = getAiDuplicatesBlockedUntil();
        if (blockedUntil > Date.now()) {
            return {
                total_found: 0,
                duplicates: [],
                blocked: true,
                blocked_until: blockedUntil,
                message: trWeb('web_text.la_limite_mensuelle_est_atteinte_pour_4df94b', 'La limite mensuelle est atteinte pour la détection des doublons.'),
            };
        }

        try {
            return await request<any>('/ai/detect-duplicates', {
                method: 'POST',
                body: { target, threshold },
            });
        } catch (error) {
            if (error instanceof ApiError && error.status === 429) {
                const nextBlockedUntil = Date.now() + AI_DUPLICATES_BLOCK_MS;
                setAiDuplicatesBlockedUntil(nextBlockedUntil);
                return {
                    total_found: 0,
                    duplicates: [],
                    blocked: true,
                    blocked_until: nextBlockedUntil,
                    message: error.message,
                };
            }
            throw error;
        }
    },
    resolveDuplicate: (target: 'products' | 'suppliers', itemAId: string, itemBId: string, status: 'ignored' | 'different') =>
        request<any>('/ai/duplicates/resolutions', {
            method: 'POST',
            body: {
                target,
                item_a_id: itemAId,
                item_b_id: itemBId,
                status,
            },
        }),
    supplierRating: (supplierId: string) =>
        request<any>(`/ai/supplier-rating/${supplierId}`),
    optimalOrderDay: (supplierId: string) =>
        request<any>(`/ai/optimal-order-day/${supplierId}`),
    autoDraftOrders: (coverageDays: number = 14) =>
        request<any>('/ai/auto-draft-orders', {
            method: 'POST',
            body: { coverage_days: coverageDays },
        }),
    // Vague 6
    contextualTips: () =>
        request<any>('/ai/contextual-tips'),
    categorizeExpense: (description: string, amount?: number) =>
        request<any>('/ai/categorize-expense', {
            method: 'POST',
            body: { description, amount: amount ?? 0 },
        }),
    // Vague 5
    productCorrelations: (minSupport?: number) =>
        request<any>(`/ai/product-correlations${minSupport ? `?min_support=${minSupport}` : ''}`),
    // Vague 4
    rebalanceSuggestions: () =>
        request<any>('/ai/rebalance-suggestions'),
    storeBenchmark: () =>
        request<any>('/ai/store-benchmark'),
    // Vague 7
    customerSummary: (customerId: string, lang?: string) =>
        request<any>(`/ai/customer-summary/${customerId}${lang ? `?lang=${lang}` : ''}`),
    generateCustomerMessage: (customerId: string, messageType: string, lang?: string, context?: string) =>
        request<any>('/ai/generate-customer-message', { method: 'POST', body: { customer_id: customerId, message_type: messageType, lang: lang ?? 'fr', context: context ?? '' } }),
    naturalQuery: (query: string, storeId?: string) =>
        request<any>('/ai/natural-query', { method: 'POST', body: { query, store_id: storeId } }),
    voiceToCart: (audioBase64: string, lang?: string, storeId?: string) =>
        request<any>('/ai/voice-to-cart', { method: 'POST', body: { audio_base64: audioBase64, lang: lang ?? 'fr', store_id: storeId } }),
};

export const returns = {
    list: () => request<any>('/returns'),
    get: (id: string) => request<any>(`/returns/${id}`),
    create: (data: any) => request<any>('/returns', { method: 'POST', body: data }),
    complete: (id: string) => request<any>(`/returns/${id}/complete`, { method: 'PUT' }),
};

export const creditNotes = {
    list: () => request<any>('/credit-notes'),
    get: (id: string) => request<any>(`/credit-notes/${id}`),
};

export const subUsers = {
    list: () => request<User[]>('/sub-users'),
    create: (data: Partial<User> & { password?: string; pos_pin?: string | null }) => request<User>('/sub-users', { method: 'POST', body: data }),
    update: (id: string, data: Partial<User> & { pos_pin?: string | null }) => request<User>(`/sub-users/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<any>(`/sub-users/${id}`, { method: 'DELETE' }),
};

export const alertRules = {
    list: () => request<AlertRule[]>('/alert-rules'),
    create: (data: AlertRuleCreate) => request<AlertRule>('/alert-rules', { method: 'POST', body: data }),
    update: (id: string, data: AlertRuleCreate) => request<AlertRule>(`/alert-rules/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<any>(`/alert-rules/${id}`, { method: 'DELETE' }),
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
    sync: () => request<{ plan: string; status: string }>('/subscription/sync', { method: 'POST' }),
    stripeCheckout: (plan: string) => request<{ checkout_url: string; session_id: string }>(`/billing/stripe-checkout?plan=${plan}`, { method: 'POST' }),
};

function detectCountryCode(): string | undefined {
    try {
        const locale = navigator.language || '';
        // e.g. "fr-FR" → "FR", "en-US" → "US"
        const parts = locale.split('-');
        if (parts.length >= 2) return parts[parts.length - 1].toUpperCase();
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

export const stores = {
    list: () => request<Store[]>('/stores'),
    create: (data: { name: string; address?: string }) =>
        request<Store>('/stores', { method: 'POST', body: data }),
    update: (id: string, data: {
        name?: string;
        address?: string;
        currency?: string;
        store_notification_contacts?: NotificationContactMap;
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
    }) =>
        request<Store>(`/stores/${id}`, { method: 'PUT', body: data }),
    setActive: (storeId: string) =>
        request<any>('/auth/active-store', { method: 'PUT', body: { store_id: storeId } }),
    getConsolidatedStats: (days = 30) =>
        request<any>(`/stores/consolidated-stats?days=${days}`),
    transferStock: (data: { product_id: string; from_store_id: string; to_store_id: string; quantity: number; note?: string }) =>
        request<any>('/stock/transfer', { method: 'POST', body: data }),
    reverseTransfer: (data: { product_id: string; from_store_id: string; to_store_id: string; quantity: number; note?: string }) =>
        request<any>('/stock/transfer/reverse', { method: 'POST', body: data }),
    getTransfers: (skip = 0, limit = 50) =>
        request<{ items: any[]; total: number }>(`/stock/transfers?skip=${skip}&limit=${limit}`),
};

function toQueryString(params?: Record<string, unknown>) {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') return;
        query.set(key, String(value));
    });
    return query.toString();
}

// Consentement WhatsApp Stockman : opt-in explicite dans Réglages → Support,
// désactivé par défaut, jamais recueilli à l'inscription.
export const whatsappConsent = {
    get: () => request<{ enabled: boolean; configured: boolean; consent: any; consent_text: string; consent_text_version: string; phone?: string | null }>('/whatsapp/consent'),
    update: (accepted: boolean, source: string) =>
        request<{ consent: any }>('/whatsapp/consent', { method: 'PUT', body: { accepted, source } }),
};

// User support tickets
export const support = {
    createTicket: (subject: string, message: string, metadata: Record<string, string> = {}) =>
        request<any>('/support/tickets', { method: 'POST', body: { subject, message, ...metadata } }),
    getMyTickets: () => request<any[]>('/support/tickets/mine'),
    replyTicket: (ticketId: string, content: string) =>
        request<any>(`/support/tickets/${ticketId}/reply`, { method: 'POST', body: { content } }),
};

// User disputes
export const disputes = {
    create: (data: { subject: string; description: string; type: string; against_user_id?: string }) =>
        request<any>('/disputes', { method: 'POST', body: data }),
    getMine: () => request<any[]>('/disputes/mine'),
};

// User notifications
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
    source?: string | null;
    linked_customer_id?: string | null;
    linked_customer_name?: string | null;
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
        request<PlannerItemsResponse>('/planner/items', { params }),
    create: (data: { title?: string; content?: string; reminder_at?: string | null; channels?: PlannerChannel[]; source?: string | null; linked_customer_id?: string | null; linked_customer_name?: string | null }) =>
        request<PlannerItem>('/planner/items', { method: 'POST', body: data }),
    update: (itemId: string, data: { title?: string; content?: string; reminder_at?: string | null; channels?: PlannerChannel[]; source?: string | null; linked_customer_id?: string | null; linked_customer_name?: string | null }) =>
        request<PlannerItem>(`/planner/items/${itemId}`, { method: 'PUT', body: data }),
    complete: (itemId: string) =>
        request<PlannerItem>(`/planner/items/${itemId}/complete`, { method: 'POST' }),
    reopen: (itemId: string) =>
        request<PlannerItem>(`/planner/items/${itemId}/reopen`, { method: 'POST' }),
    remove: (itemId: string) =>
        request<{ message: string }>(`/planner/items/${itemId}`, { method: 'DELETE' }),
};

// Legal (public, unauthenticated)
export const legal = {
    getCGU: (lang = 'fr') => request<{ content: string; updated_at?: string }>(`/cgu?lang=${encodeURIComponent(lang)}`),
    getPrivacy: (lang = 'fr') => request<{ content: string; updated_at?: string }>(`/privacy?lang=${encodeURIComponent(lang)}`),
};

export type AdminScopeInfo = { key: string; label: string; description: string };
export type AdminAccessView = { role: string; is_superadmin: boolean; scopes: string[]; sections: string[] | null; catalog: AdminScopeInfo[] };
export type AdminTeamMember = { user_id: string; name?: string; email?: string; role: 'admin' | 'superadmin'; admin_scopes?: string[]; last_login?: string; last_login_at?: string };
export type AdminTodayItem = { user_id?: string | null; name: string; email?: string; detail: string; meta?: string; urgent?: boolean; ref?: string | null; date?: string | null };
export type AdminTodayGroup = { code: string; title: string; hint: string; section: string; severity: 'critical' | 'warning' | 'info'; total: number; items: AdminTodayItem[] };
export type AdminTodayQueue = { generated_at: string; total: number; urgent: number; groups: AdminTodayGroup[] };
export type AdminSearchResult = {
    query: string;
    users: { user_id: string; name: string; email: string; phone: string; role: string; plan: string; owner_user_id: string }[];
    stores: { store_id: string; name: string; user_id: string; address?: string }[];
    tickets: { ticket_id: string; subject: string; user_id: string; user_name?: string; status: string; created_at?: string }[];
};
export type AdminAuditEntry = {
    log_id: string; created_at: string; admin_id: string; admin_name: string; admin_email: string;
    method: string; route: string; action: string; label: string; outcome: 'success' | 'error'; status_code: number;
    target_type?: string | null; target_id?: string | null; target_user_ids?: string[];
    path_params?: Record<string, string>; query_params?: Record<string, unknown>; payload?: unknown;
};

// Moyens de paiement Stripe Connect réglés au niveau plateforme (superadmin) :
// un moyen coupé ici n'est plus proposé aux boutiques de la zone euro.
export type StripePlatformPaymentMethod = {
    id: string;
    label: string;
    enabled: boolean;
    warning?: string | null;
};
export type StripePlatformPaymentMethods = {
    methods: StripePlatformPaymentMethod[];
    updated_at?: string | null;
    updated_by?: string | null;
};

// Offres Boxtal réglées au niveau plateforme (superadmin) : le commerçant ne
// peut choisir que les offres activées ici.
export type BoxtalPlatformOffer = {
    code: string;
    label: string;
    carrier: string;
    mode: 'relay' | 'home';
    enabled: boolean;
    default_enabled: boolean;
};
export type BoxtalPlatformOffers = {
    offers: BoxtalPlatformOffer[];
    updated_at?: string | null;
    updated_by?: string | null;
};

// WhatsApp Stockman Pro : numéro dédié, consentement, modèles Meta et boîte support admin.
export type WhatsAppTemplateInfo = {
    scenario: string;
    account_type?: string;
    name: string;
    category: string;
    language: string;
    body: string;
    button_label?: string | null;
    button_url_base?: string | null;
    env_var: string;
};
export type WhatsAppDeliveryItem = {
    delivery_id?: string | null;
    scenario?: string | null;
    milestone?: string | null;
    template_name?: string | null;
    language?: string | null;
    phone?: string | null;
    status?: string | null;
    meta_error_code?: number | string | null;
    meta_error_subcode?: number | string | null;
    error?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    sent_at?: string | null;
};
export type WhatsAppStatus = {
    enabled: boolean;
    configured: boolean;
    phone_number_id_configured: boolean;
    access_token_configured: boolean;
    app_secret_configured: boolean;
    verify_token_configured: boolean;
    display_number?: string | null;
    webhook_path: string;
    daily_cap: number;
    per_user_daily_cap: number;
    marketing_cap_per_user: number;
    updated_at?: string | null;
    updated_by?: string | null;
    templates: WhatsAppTemplateInfo[];
    consent_text: string;
    consent_text_version: string;
    recent_deliveries?: WhatsAppDeliveryItem[];
    counts: { conversations: number; unread: number; sent_today: number; failed_today?: number; consents: number };
};
export type WhatsAppReopenTemplate = {
    scenario: string; label: string; name: string; language: string;
    category: string; body: string; button_label?: string | null;
    deeplink_path?: string | null; manual?: boolean;
};

export type WhatsAppConversation = {
    conversation_id: string;
    phone: string;
    user_id?: string | null;
    user_name?: string | null;
    user_email?: string | null;
    profile_name?: string | null;
    status: string;
    needs_help?: boolean;
    unread_count: number;
    window_expires_at?: string | null;
    last_inbound_at?: string | null;
    last_message_at?: string | null;
    last_message_preview?: string;
    last_direction?: string | null;
    assigned_to?: string | null;
    notes?: string;
};
export type WhatsAppMedia = {
    storage_id?: string;
    filename?: string | null;
    mime_type?: string | null;
    size?: number;
    sha256?: string;
    voice?: boolean;
    caption?: string;
    status?: string;
    download_path?: string;
    download_error?: string;
};
export type WhatsAppMessage = {
    message_id: string;
    conversation_id: string;
    wa_message_id?: string | null;
    direction: 'inbound' | 'outbound';
    type: string;
    body: string;
    media?: WhatsAppMedia | null;
    media_id?: string | null;
    error?: string | null;
    scenario?: string | null;
    status: string;
    admin_name?: string | null;
    created_at: string;
};

// Connecteur IA : le commerçant autorise un client IA par OAuth, boutique par
// boutique et droit par droit. Aucun jeton n'est jamais renvoyé à cette interface.
export type AiConnectorScope = {
    scope: string;
    label_fr: string;
    label_en: string;
    write: boolean;
    available: boolean;
};
export type AiConnectorStatus = {
    enabled: boolean;
    mcp_url: string;
    authorization_server: string;
    stores: Array<{ store_id: string | null; name: string; city?: string | null; country?: string | null; currency?: string | null }>;
    active_store_id?: string | null;
    denkma_linked: boolean;
    scopes: AiConnectorScope[];
    client?: { client_id: string; client_name: string; client_uri?: string | null; logo_uri?: string | null } | null;
};
export type AiConnection = {
    connection_id: string;
    client_id: string;
    client_name: string;
    client_uri?: string | null;
    store_id?: string | null;
    store_name?: string | null;
    scopes: string[];
    status: string;
    created_at?: string | null;
    last_used_at?: string | null;
    revoked_at?: string | null;
};
export type AiConnectorActivity = {
    call_id: string;
    connection_id: string;
    client_name: string;
    store_id?: string | null;
    tool: string;
    write: boolean;
    status: string;
    object_ids: string[];
    created_at?: string | null;
};
export type AdminAiConnector = {
    enabled: boolean;
    mcp_url: string;
    authorization_server: string;
    connections_active: number;
    connections_revoked: number;
    connections_30d: number;
    calls_30d: number;
    writes_30d: number;
    errors_30d: number;
    denied_30d: number;
    top_tools_30d: Array<{ tool: string; calls: number }>;
    updated_at?: string | null;
    updated_by?: string | null;
};

export const aiConnections = {
    getStatus: (clientId?: string) =>
        request<AiConnectorStatus>(`/ai-connector/status${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ''}`),
    list: () => request<{ connections: AiConnection[] }>('/ai-connector/connections'),
    activity: (limit = 50) => request<{ activity: AiConnectorActivity[] }>(`/ai-connector/activity?limit=${limit}`),
    revoke: (connectionId: string) =>
        request<{ revoked: boolean }>(`/ai-connector/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' }),
    consent: (data: Record<string, unknown>) =>
        request<{ redirect_url: string }>('/ai-connector/oauth/consent', { method: 'POST', body: data }),
};

export const admin = {
    getHealth: () => request<any>('/admin/health'),
    getGlobalStats: () => request<any>('/admin/stats'),
    getDetailedStats: () => request<any>('/admin/stats/detailed'),
    getOnboardingStats: (days = 30) => request<any>(`/admin/stats/onboarding?days=${days}`),
    getActivationStats: (params?: { days?: number; country?: string; plan?: string; surface?: string }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<any>(`/admin/stats/activation${query ? `?${query}` : ''}`);
    },
    markActivationContacted: (userId: string, blockage?: string, note?: string) =>
        request<any>('/admin/stats/activation/contacted', {
            method: 'POST',
            body: JSON.stringify({ user_id: userId, blockage, note }),
        }),
    getOtpStats: (days = 30) => request<any>(`/admin/stats/otp?days=${days}`),
    getEnterpriseSignupStats: (days = 30) => request<any>(`/admin/stats/enterprise-signups?days=${days}`),
    getConversionStats: () => request<any>('/admin/stats/conversion'),
    getSubscriptionsOverview: (days = 30) => request<any>(`/admin/subscriptions/overview?days=${days}`),
    getDemoSessionsOverview: (days = 30) => request<any>(`/admin/demo-sessions/overview?days=${days}`),
    listDemoSessions: (params?: { search?: string; status?: string; demo_type?: string; surface?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/demo-sessions${query ? `?${query}` : ''}`);
    },
    listSubscriptionAccounts: (params?: { search?: string; status?: string; plan?: string; provider?: string; country_code?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/subscriptions/accounts${query ? `?${query}` : ''}`);
    },
    listSubscriptionEvents: (params?: { provider?: string; event_type?: string; source?: string; account_id?: string; status?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/subscriptions/events${query ? `?${query}` : ''}`);
    },
    getSubscriptionAlerts: () => request<any>('/admin/subscriptions/alerts'),
    grantSubscriptionGrace: (accountId: string, days = 7, note?: string) => request<any>(`/admin/subscriptions/${accountId}/grace?days=${days}`, { method: 'POST', body: { note } }),
    enableSubscriptionReadOnly: (accountId: string, note?: string) => request<any>(`/admin/subscriptions/${accountId}/read-only?enabled=true`, { method: 'POST', body: { note } }),
    disableSubscriptionReadOnly: (accountId: string, note?: string) => request<any>(`/admin/subscriptions/${accountId}/read-only?enabled=false`, { method: 'POST', body: { note } }),
    regenerateSubscriptionLinks: (accountId: string) => request<any>(`/admin/subscriptions/${accountId}/payment-links`, { method: 'POST' }),
    sendSubscriptionReminder: (accountId: string, daysLeft = 1) =>
        request<any>(`/admin/subscriptions/${accountId}/send-reminder?days_left=${daysLeft}`, { method: 'POST' }),
    getAppUpdateAnnouncement: () => request<{ android: string; ios: string; message: string; android_required: boolean; ios_required: boolean; min_devices: number; detected: Record<'android' | 'ios', { version: string; source: string; devices: number }> }>('/admin/app-updates/announcement'),
    announceAppUpdate: (data: { platform: 'android' | 'ios'; version: string; message: string; required: boolean }) =>
        request<{ platform: string; version: string; message: string; required: boolean }>('/admin/app-updates/announce', { method: 'POST', body: data }),
    withdrawAppUpdate: (platform: 'android' | 'ios') =>
        request<{ platform: string; version: string }>(`/admin/app-updates/announce/${platform}`, { method: 'DELETE' }),
    notifyAppUpdate: (data: { platform: 'android' | 'ios'; title: string; message: string }) =>
        request<{ platform: string; installations: number; unique_tokens: number; accepted: number; failed: number; store_url: string }>(
            '/admin/app-updates/notify',
            { method: 'POST', body: data },
        ),
    listVerificationEvents: (params?: { type?: string; provider?: string; channel?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/verification-events${query ? `?${query}` : ''}`);
    },
    listUsers: (skip = 0, limit = 100) => request<any[]>(`/admin/users?skip=${skip}&limit=${limit}`),
    listDeletedUsers: (limit = 500) => request<any[]>(`/admin/users/deleted?limit=${limit}`),
    listStores: (params: { skip?: number; limit?: number; search?: string; country?: string; plan?: string; activity?: string; billing?: string; sort?: string } = {}) => {
        const query = new URLSearchParams();
        Object.entries({ skip: 0, limit: 50, ...params }).forEach(([key, value]) => {
            if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
        });
        return request<any>(`/admin/stores?${query.toString()}`);
    },
    getStoreOverview: (storeId: string) => request<any>(`/admin/stores/${encodeURIComponent(storeId)}/overview`),
    getStoreInventory: (storeId: string, params?: { search?: string; stock_status?: string; skip?: number; limit?: number }) => {
        const qs = toQueryString(params as Record<string, unknown> | undefined);
        return request<any>(`/admin/stores/${encodeURIComponent(storeId)}/inventory${qs ? `?${qs}` : ''}`);
    },
    listAllCustomers: (params?: { search?: string; skip?: number; limit?: number }) => {
        const qs = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/customers${qs ? `?${qs}` : ''}`);
    },
    listAllProducts: (params?: { category_id?: string; min_stock?: number; store_id?: string; owner_user_id?: string; business_sector?: string; is_active?: boolean; search?: string; skip?: number; limit?: number }) => {
        const qs = toQueryString(params as Record<string, unknown> | undefined);
        return request<any>(`/admin/products${qs ? `?${qs}` : ''}`);
    },
    getCatalogStats: () => request<any>('/admin/catalog/stats'),
    listCatalogProducts: (params?: { sector?: string; country?: string; verified?: boolean; search?: string; publication_status?: string; assistant_bucket?: string; tag?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ products: any[]; total: number }>(`/admin/catalog/products${query ? `?${query}` : ''}`);
    },
    getCatalogAssistant: (catalogId?: string) =>
        request<any>(`/admin/catalog/assistant${catalogId ? `?catalog_id=${encodeURIComponent(catalogId)}` : ''}`),
    createCatalogProduct: (data: {
        display_name?: string;
        category?: string;
        sector?: string;
        barcodes?: string[];
        aliases?: string[];
        country_codes?: string[];
        image_url?: string;
        unit?: string;
        tags?: string[];
        supplier_suggestions?: string[];
        marketplace_matches?: string[];
        publication_status?: string;
        notes?: string;
        reference_price?: number;
        sale_price?: number;
        supplier_hint?: string;
        verified?: boolean;
        added_by_count?: number;
    }) => request<any>('/admin/catalog/products', { method: 'POST', body: data }),
    bulkUpsertCatalogProducts: (rows: any[]) =>
        request<any>('/admin/catalog/products/bulk', { method: 'POST', body: { rows } }),
    updateCatalogProduct: (catalogId: string, data: {
        display_name?: string;
        category?: string;
        sector?: string;
        barcodes?: string[];
        aliases?: string[];
        country_codes?: string[];
        image_url?: string;
        unit?: string;
        tags?: string[];
        supplier_suggestions?: string[];
        marketplace_matches?: string[];
        publication_status?: string;
        notes?: string;
        reference_price?: number;
        sale_price?: number;
        supplier_hint?: string;
        verified?: boolean;
        added_by_count?: number;
    }) => request<any>(`/admin/catalog/${catalogId}`, { method: 'PUT', body: data }),
    bulkUpdateCatalogProducts: (catalogIds: string[], updates: any) =>
        request<any>('/admin/catalog/bulk', { method: 'PUT', body: { catalog_ids: catalogIds, updates } }),
    duplicateCatalogProduct: (catalogId: string) =>
        request<any>('/admin/catalog/duplicate', { method: 'POST', body: { catalog_id: catalogId } }),
    verifyCatalogProduct: (catalogId: string) => request<any>(`/admin/catalog/${catalogId}/verify`, { method: 'PUT' }),
    mergeCatalogProducts: (keepId: string, mergeIds: string[]) =>
        request<any>('/admin/catalog/merge', { method: 'POST', body: { keep_id: keepId, merge_ids: mergeIds } }),
    deleteCatalogProduct: (catalogId: string) => request<any>(`/admin/catalog/${catalogId}`, { method: 'DELETE' }),
    bulkDeleteCatalogProducts: (catalogIds: string[]) =>
        request<any>('/admin/catalog/bulk-delete', { method: 'POST', body: { catalog_ids: catalogIds } }),
    toggleUser: (id: string) => request<any>(`/admin/users/${id}/toggle`, { method: 'PUT' }),
    deleteUser: (email: string) => request<any>(`/admin/users?email=${encodeURIComponent(email)}`, { method: 'DELETE' }),
    setUserPlan: (userId: string, plan: string) => request<any>(`/admin/users/${encodeURIComponent(userId)}/plan`, { method: 'PUT', body: { plan } }),
    setBoxtalSandboxPilot: (userId: string, enabled: boolean) => request<{ status: string; user_id: string; account_id: string; boxtal_sandbox_pilot_allowed: boolean }>(`/admin/users/${encodeURIComponent(userId)}/boxtal-sandbox-pilot`, { method: 'PUT', body: { enabled } }),
    setStripeTestPilot: (userId: string, enabled: boolean) => request<{ status: string; user_id: string; account_id: string; stripe_test_pilot_allowed: boolean }>(`/admin/users/${encodeURIComponent(userId)}/stripe-test-pilot`, { method: 'PUT', body: { enabled } }),
    setTapToPayPilot: (userId: string, enabled: boolean) => request<{ status: string; user_id: string; account_id: string; tap_to_pay_pilot_allowed: boolean }>(`/admin/users/${encodeURIComponent(userId)}/tap-to-pay-pilot`, { method: 'PUT', body: { enabled } }),
    getTapToPayOverview: () => request<any>('/admin/tap-to-pay/overview'),
    setTapToPayPolicy: (enabled: boolean) => request<any>('/admin/tap-to-pay/policy', { method: 'PUT', body: { enabled } }),
    setAccountPlan: (userId: string, plan: string) => request<{ status: string; user_id: string; account_id: string; previous_plan: string; plan: string; subscription_status: string }>(`/admin/users/${encodeURIComponent(userId)}/plan`, { method: 'PUT', body: { plan } }),
    bulkSetUserPlan: (userIds: string[], plan: string) => request<any>('/admin/users/bulk-plan', { method: 'POST', body: { user_ids: userIds, plan } }),
    updateUserNote: (userId: string, note: string) => request<any>(`/admin/users/${userId}/note`, { method: 'PUT', body: { note } }),
    getUserDetail: (userId: string) => request<any>(`/admin/users/${userId}/detail`),
    getTodayQueue: () => request<AdminTodayQueue>('/admin/today'),
    getMyAccess: () => request<AdminAccessView>('/admin/me/access'),
    getSignupTrial: () => request<{ months: number; days: number }>('/admin/trial-settings'),
    setSignupTrial: (months: number) => request<{ months: number; days: number }>('/admin/trial-settings', { method: 'PUT', body: { months } }),
    getStripePlatformMethods: () => request<StripePlatformPaymentMethods>('/admin/stripe-connect/payment-methods'),
    getNetimSettings: () => request<AdminNetimSettings>('/admin/domains/netim'),
    setNetimSettings: (data: AdminNetimSettings) => request<AdminNetimSettings>('/admin/domains/netim', { method: 'PUT', body: data }),
    getNetimOrders: () => request<{ orders: DomainPurchaseOrder[]; validation_queue: DomainPurchaseOrder[]; reminders_due: DomainPurchaseOrder[]; transfer_requests?: DomainTransferRequest[] }>('/admin/domains/netim/orders'),
    runNetimOteTest: () => request<{ domain: string; environment: string; ok: boolean; steps: { step: string; ok: boolean; detail?: unknown }[] }>('/admin/domains/netim/ote-test', { method: 'POST', body: {} }),
    decideNetimValidation: (orderId: string, approved: boolean) => request<{ order_id: string; status: string }>(`/admin/domains/netim/orders/${encodeURIComponent(orderId)}/validation`, { method: 'POST', body: { approved } }),
    setStripePlatformMethod: (method: string, enabled: boolean) => request<StripePlatformPaymentMethods>(`/admin/stripe-connect/payment-methods/${encodeURIComponent(method)}`, { method: 'PUT', body: { enabled } }),
    getBoxtalPlatformOffers: () => request<BoxtalPlatformOffers>('/admin/boxtal/offers'),
    setBoxtalPlatformOffer: (code: string, enabled: boolean) => request<BoxtalPlatformOffers>(`/admin/boxtal/offers/${encodeURIComponent(code)}`, { method: 'PUT', body: { enabled } }),
    getMarketingChannels: () => request<any>('/admin/marketing/channels'),
    setMarketingChannels: (channels: Record<string, boolean>) =>
        request<any>('/admin/marketing/channels', { method: 'PUT', body: { channels } }),
    getStudioModels: () => request<any>('/admin/studio/models'),
    setStudioModels: (data: { model_enabled: Record<string, boolean>; model_plans: Record<string, string[]>; premium_sales_open: boolean }) =>
        request<any>('/admin/studio/models', { method: 'PUT', body: data }),
    setStudioEntitlement: (data: { account_id: string; model_id: string; active: boolean }) =>
        request<any>('/admin/studio/entitlements', { method: 'PUT', body: data }),
    getAdsConnectionsPolicy: () => request<any>('/admin/marketing/ads-connections'),
    setAdsConnectionsPolicy: (providers: Record<string, boolean>) =>
        request<any>('/admin/marketing/ads-connections', { method: 'PUT', body: { providers } }),
    getAiConnector: () => request<AdminAiConnector>('/admin/ai-connector'),
    setAiConnector: (enabled: boolean) => request<AdminAiConnector>('/admin/ai-connector', { method: 'PUT', body: { enabled } }),
    getWhatsAppStatus: () => request<WhatsAppStatus>('/admin/whatsapp/status'),
    setWhatsAppSettings: (data: { enabled?: boolean; daily_cap?: number; per_user_daily_cap?: number; marketing_cap_per_user?: number }) =>
        request<{ settings: any; status: WhatsAppStatus }>('/admin/whatsapp/settings', { method: 'PUT', body: data }),
    listWhatsAppConversations: (status = 'all') =>
        request<{ items: WhatsAppConversation[]; total: number }>(`/admin/whatsapp/conversations?status=${encodeURIComponent(status)}&limit=100`),
    getWhatsAppConversation: (conversationId: string) =>
        request<{ conversation: WhatsAppConversation; messages: WhatsAppMessage[]; window_open: boolean; reopen_templates: WhatsAppReopenTemplate[] }>(`/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}`),
    replyWhatsAppConversation: (conversationId: string, content: string) =>
        request<{ message: WhatsAppMessage }>(`/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}/reply`, { method: 'POST', body: { content } }),
    replyWhatsAppMedia: (conversationId: string, file: File | Blob, filename: string, caption = '') => {
        const formData = new FormData();
        formData.append('file', file, filename);
        formData.append('caption', caption);
        return request<{ message: WhatsAppMessage }>(
            `/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}/reply-media`,
            { method: 'POST', body: formData },
        );
    },
    getWhatsAppMediaBlob: async (storageId: string): Promise<Blob> => {
        const mediaUrl = `${API_URL}/api/admin/whatsapp/media/${encodeURIComponent(storageId)}`;
        const fetchOpts: RequestInit = {
            credentials: 'include',
            headers: IS_BROWSER ? { 'X-Stockman-Surface': 'web' } : undefined,
        };
        let response = await fetch(mediaUrl, fetchOpts);
        if (response.status === 401) {
            const refreshed = await refreshWithMutex();
            if (refreshed) {
                response = await fetch(mediaUrl, fetchOpts);
            }
        }
        if (!response.ok) {
            const error = await response.json().catch(() => ({ detail: trWeb('web_text.media_whatsapp_illisible_fea852', 'Média WhatsApp illisible') }));
            throw new ApiError(typeof error.detail === 'string' ? error.detail : 'Média WhatsApp illisible', response.status);
        }
        return response.blob();
    },
    retryWhatsAppMedia: (messageId: string) =>
        request<{ message: WhatsAppMessage }>(`/admin/whatsapp/messages/${encodeURIComponent(messageId)}/media/retry`, { method: 'POST' }),
    reopenWhatsAppConversation: (conversationId: string, scenario: string) =>
        request<any>(`/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}`, { method: 'PATCH', body: { assigned_to: scenario } }).then(() => request<any>(`/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}/reopen`, { method: 'POST' })),
    updateWhatsAppConversation: (conversationId: string, data: { status?: string; notes?: string; assigned_to?: string | null; mark_read?: boolean }) =>
        request<{ conversation: WhatsAppConversation }>(`/admin/whatsapp/conversations/${encodeURIComponent(conversationId)}`, { method: 'PATCH', body: data }),
    undoTrialExtension: (userId: string, notify: boolean) => request<{ user_id: string; cancelled_months: number; trial_ends_at: string | null; subscription_status: string }>(`/admin/users/${userId}/trial-extension/undo`, { method: 'POST', body: { notify } }),
    extendTrial: (userId: string, months: number, note = '') => request<{ user_id: string; months: number; trial_ends_at: string; previous_trial_ends_at?: string | null }>(`/admin/users/${userId}/trial-extension`, { method: 'POST', body: { months, note } }),
    getTeam: () => request<{ items: AdminTeamMember[]; catalog: AdminScopeInfo[] }>('/admin/team'),
    setAdminAccess: (userId: string, enabled: boolean, scopes: string[]) => request<{ user_id: string; role: string; admin_scopes: string[] }>(`/admin/users/${userId}/admin-access`, { method: 'PUT', body: { enabled, scopes } }),
    search: (query: string) => request<AdminSearchResult>(`/admin/search?q=${encodeURIComponent(query)}`),
    getAuditLogs: (params: { target_user_id?: string; outcome?: 'success' | 'error'; limit?: number } = {}) => {
        const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
        return request<{ items: AdminAuditEntry[] }>(`/admin/audit-logs${search.toString() ? `?${search}` : ''}`);
    },
    relaunchOnboardingGuide: (userId: string) => request<any>(`/admin/users/${userId}/onboarding-guide/relaunch`, { method: 'POST' }),
    getModulePolicy: () => request<any>('/admin/modules'),
    getMobileMoneyPlatform: () => request<{ wave: boolean; orange_money: boolean }>('/admin/mobile-money-platform'),
    setMobileMoneyPlatform: (settings: { wave: boolean; orange_money: boolean }) => request<{ wave: boolean; orange_money: boolean }>('/admin/mobile-money-platform', { method: 'PUT', body: settings }),
    getAiHealth: () => request<any>('/admin/ai/health'),
    checkAiHealth: () => request<any>('/admin/ai/health/check', { method: 'POST' }),
    setModulePolicy: (modules: Record<string, any>) => request<any>('/admin/modules', { method: 'PUT', body: { modules } }),
    setAccountModules: (userId: string, modules: Record<string, boolean | null>) => request<any>(`/admin/users/${userId}/modules`, { method: 'PUT', body: { modules } }),
    setFeatureFlags: (userId: string, flags: Record<string, boolean>) => request<any>(`/admin/users/${userId}/feature-flags`, { method: 'PUT', body: { flags } }),
    setCustomLimits: (userId: string, limits: Record<string, number>) => request<any>(`/admin/users/${userId}/custom-limits`, { method: 'PUT', body: { limits } }),
    toggleProduct: (id: string, reason?: string) => request<any>(`/admin/products/${id}/toggle`, { method: 'PUT', body: reason ? { reason } : {} }),
    getProductsInsights: (params: { country?: string; sector?: string; refresh?: boolean } = {}) => {
        const query = new URLSearchParams();
        if (params.country) query.set('country', params.country);
        if (params.sector) query.set('sector', params.sector);
        if (params.refresh) query.set('refresh', 'true');
        return request<any>(`/admin/products/insights?${query.toString()}`);
    },
    getCatalogUsage: (refresh = false) => request<any>(`/admin/catalog/usage${refresh ? '?refresh=true' : ''}`),
    deleteProduct: (id: string) => request<any>(`/admin/products/${id}`, { method: 'DELETE' }),
    listTickets: (status?: string) => request<any[]>(`/admin/support/tickets${status ? `?status=${status}` : ''}`),
    replyTicket: (id: string, content: string) => request<any>(`/admin/support/tickets/${id}/reply`, { method: 'POST', body: { content } }),
    closeTicket: (id: string) => request<any>(`/admin/support/tickets/${id}/close`, { method: 'POST' }),
    assistTicket: (id: string) => request<AuthResponse>(`/admin/support/tickets/${id}/assist`, { method: 'POST', headers: { 'X-Stockman-Assistance-Mode': 'bearer' } }),
    listNotifications: (limit = 80) => request<{ items: any[]; total: number; unread: number; badges: Record<string, number>; totals: Record<string, number> }>(`/admin/notifications?limit=${limit}`),
    markNotificationsRead: (section = 'all') => request<any>('/admin/notifications/read', { method: 'POST', body: { section } }),
    getAdminAlertSettings: () => request<any>('/admin/alerts/settings'),
    updateAdminAlertSettings: (data: any) => request<any>('/admin/alerts/settings', { method: 'PUT', body: data }),
    testAdminAlert: () => request<any>('/admin/alerts/test', { method: 'POST' }),
    listLogs: (module?: string, skip = 0, limit = 100) => request<any[]>(`/admin/logs?${module ? `module=${module}&` : ''}skip=${skip}&limit=${limit}`),
    getUserLogs: (userId: string, limit = 50) => request<any[]>(`/admin/logs?user_id=${encodeURIComponent(userId)}&limit=${limit}`),
    getMrrStats: (months = 12) => request<any>(`/admin/stats/mrr?months=${months}`),
    getRetentionStats: (months = 12) => request<any>(`/admin/stats/retention?months=${months}`),
    getCatalogAdoption: (limit = 50) => request<any[]>(`/admin/stats/catalog-adoption?limit=${limit}`),
    getApiHealth: (days = 7) => request<any>(`/admin/stats/api-health?days=${days}`),
    // Disputes
    listDisputes: (params?: { status?: string; type?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<{ items: any[]; total: number }>(`/admin/disputes?${query}`);
    },
    replyDispute: (id: string, content: string) =>
        request<any>(`/admin/disputes/${id}/reply`, { method: 'POST', body: { content } }),
    updateDisputeStatus: (id: string, status: string, resolution?: string) =>
        request<any>(`/admin/disputes/${id}/status`, { method: 'PUT', body: { status, resolution } }),
    getDisputeStats: () => request<any>('/admin/disputes/stats'),
    // Security
    listSecurityEvents: (type?: string, skip = 0, limit = 100) => {
        const params = type ? `type=${type}&skip=${skip}&limit=${limit}` : `skip=${skip}&limit=${limit}`;
        return request<{ items: any[]; total: number }>(`/admin/security/events?${params}`);
    },
    getSecurityStats: () => request<any>('/admin/security/stats'),
    getActiveSessions: () => request<any[]>('/admin/security/sessions'),
    // Communication
    broadcast: (message: string, title?: string) =>
        request<any>('/admin/broadcast', { method: 'POST', body: { message, title } }),
    deleteMessage: (messageId: string) =>
        request<{ deleted: boolean; message_id: string }>(`/admin/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }),
    sendMessage: (data: {
        title: string;
        content: string;
        type?: string;
        target?: string;
        recipient_user_ids?: string[];
        channels?: ('in_app' | 'push' | 'email')[];
        installation_language?: string;
        installation_country_code?: string;
        installation_platform?: string;
        deeplink?: Record<string, string>;
        action_link?: AdminMessageActionLink;
    }) =>
        request<any>('/admin/messages/send', { method: 'POST', body: data }),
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
    getCGU: (lang = 'fr') => request<{ content: string; updated_at?: string }>(`/cgu?lang=${encodeURIComponent(lang)}`),
    getPrivacy: (lang = 'fr') => request<{ content: string; updated_at?: string }>(`/privacy?lang=${encodeURIComponent(lang)}`),
    updateCGU: (content: string) => request<{ message: string }>('/admin/cgu', { method: 'POST', body: { content } }),
    updatePrivacy: (content: string) => request<{ message: string }>('/admin/privacy', { method: 'POST', body: { content } }),
    getFiscalSettings: () => request<any>('/admin/fiscal/settings'),
    updateFiscalSettings: (payload: Record<string, any>) =>
        request<any>('/admin/fiscal/settings', { method: 'PUT', body: payload }),
    previewFiscalAttestationHtml: () =>
        request<string>('/admin/fiscal/attestation-preview'),
    verifyUserFiscalLedger: (userId: string, storeId?: string) =>
        request<any>(`/admin/users/${encodeURIComponent(userId)}/fiscal/verify${storeId ? `?store_id=${encodeURIComponent(storeId)}` : ''}`, { method: 'POST' }),
    getLeads: () => request<{ contacts: any[]; subscribers: any[] }>('/public/leads'),
    // AI Usage
    getAiUsageStats: (days = 30) => request<any>(`/admin/ai-usage-stats?days=${days}`),
    getAiUsageDetail: (params?: { days?: number; feature?: string; plan?: string; owner_id?: string; skip?: number; limit?: number }) => {
        const query = toQueryString(params as Record<string, unknown> | undefined);
        return request<any>(`/admin/ai-usage-detail?${query}`);
    },
};

// ── Chat / Messagerie ────────────────────────────────────────────────────────

export type ChatMessage = {
    message_id: string;
    conversation_id: string;
    sender_id: string;
    sender_name: string;
    content: string;
    created_at: string;
    read: boolean;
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
};

export const chat = {
    listConversations: () => request<Conversation[]>('/conversations'),
    createConversation: (partnerId: string, partnerName: string) =>
        request<Conversation>(`/conversations?partner_id=${partnerId}&partner_name=${encodeURIComponent(partnerName)}`, { method: 'POST' }),
    getMessages: (conversationId: string, skip = 0, limit = 100) =>
        request<{ items: ChatMessage[]; total: number }>(`/conversations/${conversationId}/messages?skip=${skip}&limit=${limit}`),
    sendMessage: (conversationId: string, content: string) =>
        request<ChatMessage>(`/conversations/${conversationId}/messages`, { method: 'POST', body: { content } }),
    getUnreadCount: () => request<{ unread: number }>('/conversations/unread-count'),
};

export const supplierProfile = {
    get: () => request<SupplierProfileData>('/supplier/profile'),
    create: (data: {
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
    }) => request<SupplierProfileData>('/supplier/profile', { method: 'POST', body: data }),
    update: (data: {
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
    }) => request<SupplierProfileData>('/supplier/profile', { method: 'PUT', body: data }),
};

export const supplierDashboard = {
    get: () => request<SupplierDashboardData>('/supplier/dashboard'),
    getRatings: () => request<SupplierRatingData[]>('/supplier/ratings'),
    onboarding: () => request<SupplierOnboarding>('/supplier/onboarding'),
};

export const supplierInvoices = {
    list: () => request<any[]>('/supplier/invoices'),
    create: (data: any) => request<any>('/supplier/invoices', { method: 'POST', body: data }),
};

export const supplierOrders = {
    list: (status?: string, shopkeeperUserId?: string, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        if (status) qs.set('status', status);
        if (shopkeeperUserId) qs.set('shopkeeper_user_id', shopkeeperUserId);
        if (startDate) qs.set('start_date', startDate);
        if (endDate) qs.set('end_date', endDate);
        return request<SupplierOrderData[]>(`/supplier/orders?${qs.toString()}`);
    },
    getClients: () => request<SupplierClientData[]>('/supplier/clients'),
    updateStatus: (id: string, status: string) => request<any>(`/supplier/orders/${id}/status`, { method: 'PUT', body: { status } }),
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

export const supplierCatalog = {
    list: () => request<CatalogProductData[]>('/supplier/catalog'),
    create: (data: CatalogProductCreate) => request<CatalogProductData>('/supplier/catalog', { method: 'POST', body: data }),
    update: (id: string, data: CatalogProductCreate) => request<CatalogProductData>(`/supplier/catalog/${id}`, { method: 'PUT', body: data }),
    delete: (id: string) => request<{ message: string }>(`/supplier/catalog/${id}`, { method: 'DELETE' }),
    // Import catalogue aligné sur le mobile : analyse puis confirmation.
    parseImport: (formData: FormData) =>
        request<any>('/supplier/catalog/import/parse', { method: 'POST', body: formData }),
    confirmImport: (data: { importData: any[]; mapping: Record<string, string>; fileName?: string; publicationStatus?: string }) =>
        request<{ message: string; count: number; errors?: any[] }>('/supplier/catalog/import/confirm', {
            method: 'POST', body: data,
        }),
};


export const academy = {
    status: () => request<any>('/academy/status'),
    publicOverview: () => request<any>('/academy/public/overview'),
    dashboard: (trackId = 'fondamentaux_commerce') =>
        request<any>(`/academy/dashboard?track_id=${encodeURIComponent(trackId)}`),
    completeLesson: (lessonId: string) =>
        request<any>(`/academy/lessons/${encodeURIComponent(lessonId)}/complete`, { method: 'POST' }),
    submitModuleQuiz: (moduleId: string, answers: Record<string, number>) =>
        request<any>(`/academy/modules/${encodeURIComponent(moduleId)}/quiz`, {
            method: 'POST',
            body: { answers },
        }),
    redeemAccessCode: (code: string, trackId = 'fondamentaux_commerce') =>
        request<any>('/academy/access-codes/redeem', {
            method: 'POST',
            body: { code, track_id: trackId },
        }),
    startExam: (trackId = 'fondamentaux_commerce') =>
        request<any>('/academy/exams/start', {
            method: 'POST',
            body: { track_id: trackId },
        }),
    submitExam: (
        attemptId: string,
        data: {
            answers: Record<string, number>;
            recipient_name?: string;
            store_name?: string;
            show_store_name?: boolean;
        },
    ) =>
        request<any>(`/academy/exams/${encodeURIComponent(attemptId)}/submit`, {
            method: 'POST',
            body: data,
        }),
    verifyCertificate: (code: string) =>
        request<any>(`/academy/certificates/verify/${encodeURIComponent(code)}`),
    certificatePdfUrl: (code: string) =>
        `${API_URL}/api/academy/certificates/${encodeURIComponent(code)}/pdf`,
    adminSummary: (limit = 100, trackId?: string) => {
        const params = new URLSearchParams({ limit: String(limit) });
        if (trackId) params.set('track_id', trackId);
        return request<any>(`/admin/academy/summary?${params.toString()}`);
    },
    adminUpdateSettings: (data: {
        enabled?: boolean;
        enabled_plans?: string[];
        exam_enabled?: boolean;
        exam_access_mode?: string;
        signatory?: string;
        passing_score_percent?: number;
        exam_duration_minutes?: number;
        partner_name?: string | null;
        partner_signatory?: string | null;
        track_settings?: Record<
            string,
            {
                enabled?: boolean;
                enabled_plans?: string[];
                exam_enabled?: boolean;
                exam_access_mode?: string;
                passing_score_percent?: number;
                exam_duration_minutes?: number;
            }
        >;
    }) =>
        request<any>('/admin/academy/settings', {
            method: 'PUT',
            body: data,
        }),
    adminCreateCode: (data: {
        code?: string;
        label: string;
        max_uses: number;
        partner_name?: string;
        partner_signatory?: string;
        allowed_tracks?: string[];
    }) =>
        request<any>('/admin/academy/access-codes', {
            method: 'POST',
            body: data,
        }),
    adminToggleCode: (code: string, active: boolean) =>
        request<any>(`/admin/academy/access-codes/${encodeURIComponent(code)}`, {
            method: 'PATCH',
            body: { active },
        }),
    adminUpdateCertificate: (code: string, status: 'valid' | 'revoked', reason?: string) =>
        request<any>(`/admin/academy/certificates/${encodeURIComponent(code)}`, {
            method: 'PATCH',
            body: { status, reason },
        }),
    adminGetCurriculum: () => request<any>('/admin/academy/curriculum'),
    adminSaveCurriculum: (trackId: string, payload: any) =>
        request<any>(`/admin/academy/curriculum/${encodeURIComponent(trackId)}`, {
            method: 'PUT',
            body: payload,
        }),
    adminResetCurriculum: (trackId: string) =>
        request<any>(`/admin/academy/curriculum/${encodeURIComponent(trackId)}`, {
            method: 'DELETE',
        }),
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
    getPaymentStatus: (paymentRef: string, token?: string) =>
        request<OrangeMoneyIntent>(
            `/orange-money/payments/${encodeURIComponent(paymentRef)}`,
            token ? { headers: { 'X-Order-Token': token } } : {}
        ),
    simulateSandboxPayment: (paymentRef: string, status: 'SUCCESS' | 'FAILED' | 'CANCELLED' = 'SUCCESS', token?: string) =>
        request<{ ok: boolean; idempotent: boolean; payment: OrangeMoneyIntent }>(
            `/orange-money/sandbox/simulate/${encodeURIComponent(paymentRef)}`,
            {
                method: 'POST',
                body: { status, ...(token ? { token } : {}) },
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
  getPaymentStatus: (paymentRef: string, token?: string) =>
    request<WaveIntent>(
      `/wave/payments/${encodeURIComponent(paymentRef)}`,
      token ? { headers: { 'X-Order-Token': token } } : {}
    ),
};
