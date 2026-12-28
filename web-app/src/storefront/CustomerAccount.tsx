'use client';

// Compte client de la boutique : connexion sans mot de passe par code e-mail
// (comme les comptes clients Shopify actuels), commandes, adresses, favoris
// et avis. Le jeton de session est propre à cette boutique et ne voyage que
// dans l'en-tête Authorization.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Heart, LogOut, MapPin, Package, Star, Trash2, UserRound, X } from 'lucide-react';
import type { StorefrontProduct } from './types';
import { DenkmaCustomerTracking, type DenkmaCustomerDelivery } from './DenkmaCustomerTracking';
import { activeLocale, sf } from '../lib/i18nText';
function formatAmount(value: number, currency: string) {
    try {
        return new Intl.NumberFormat(activeLocale(), {
            style: 'currency', currency: currency || 'XOF',
            maximumFractionDigits: currency === 'XOF' ? 0 : 2,
        }).format(value || 0);
    } catch {
        return `${new Intl.NumberFormat(activeLocale()).format(value || 0)} ${currency || ''}`.trim();
    }
}

export type CustomerAddress = {
    address_id: string; label: string; name: string; phone: string;
    street: string; city: string; postal_code: string; country: string; is_default: boolean;
};
export type StorefrontCustomer = {
    customer_account_id: string; email: string; name: string; phone: string;
    addresses: CustomerAddress[]; favorites: string[]; created_at?: string | null;
};
type CustomerOrder = {
    order_id: string; order_number: string; status: string; created_at?: string | null;
    currency?: string; amount_due?: number; total_amount?: number;
    delivery?: { provider?: string | null; status?: string | null; tracking_code?: string | null; tracking_url?: string | null } | null;
    items: { product_id: string; product_name?: string; variant_name?: string; quantity: number; total?: number }[];
} & { delivery?: DenkmaCustomerDelivery | null };
type OwnReview = {
    review_id: string; product_id: string; product_name?: string; rating: number;
    title: string; body: string; status: string; verified_purchase: boolean;
    merchant_reply?: string | null; created_at?: string | null;
};
export type PublicReview = {
    review_id: string; author_name: string; rating: number; title: string; body: string;
    verified_purchase: boolean; merchant_reply?: string | null; created_at?: string | null;
};

const tokenKey = (slug: string) => `stockman-shop-customer-${slug}`;
const profileKey = (slug: string) => `stockman-shop-customer-profile-${slug}`;

export function customerToken(slug: string): string | null {
    try { return window.localStorage.getItem(tokenKey(slug)); } catch { return null; }
}

export function cachedCustomer(slug: string): StorefrontCustomer | null {
    try {
        const raw = window.localStorage.getItem(profileKey(slug));
        return raw ? JSON.parse(raw) as StorefrontCustomer : null;
    } catch { return null; }
}

// Favori basculé hors du contexte (fiche Basic) : synchronisé au compte si connecté.
export function syncFavoriteToAccount(slug: string, productId: string, favorite: boolean) {
    const token = customerToken(slug);
    if (!token) return;
    void fetch(`/api/public/ecommerce/${slug}/account/favorites`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ product_id: productId, favorite }),
    }).catch(() => undefined);
}

async function api<T>(slug: string, path: string, init: RequestInit = {}): Promise<T> {
    const token = customerToken(slug);
    const response = await fetch(`/api/public/ecommerce/${slug}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(init.headers || {}),
        },
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : sf('account.error_retry'));
    }
    return data as T;
}

type ContextValue = {
    slug: string;
    enabled: boolean;
    reviewsEnabled: boolean;
    reviewsRequireVerified: boolean;
    customer: StorefrontCustomer | null;
    openAccount: () => void;
    setCustomer: (customer: StorefrontCustomer | null) => void;
};

const CustomerContext = createContext<ContextValue>({
    slug: '', enabled: false, reviewsEnabled: false, reviewsRequireVerified: false,
    customer: null, openAccount: () => undefined, setCustomer: () => undefined,
});

export const useCustomerAccount = () => useContext(CustomerContext);

const fieldClass = 'w-full rounded-[var(--sf-radius,0.75rem)] border border-[var(--sf-border,#e2e8f0)] bg-[var(--sf-bg,#fff)] px-4 py-3 text-sm text-[var(--sf-text,#0f172a)] outline-none placeholder:text-[var(--sf-muted,#64748b)]';
const primaryClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--sf-radius-pill,999px)] bg-[var(--sf-accent,#047857)] px-5 text-sm font-semibold text-[var(--sf-on-accent,#fff)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const ghostClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--sf-radius-pill,999px)] border border-[var(--sf-border,#e2e8f0)] px-4 text-sm font-medium text-[var(--sf-text,#0f172a)] transition hover:opacity-80 disabled:opacity-50';

const ORDER_STATUS_KEYS: Record<string, string> = {
    pending: 'account.status_pending_confirmation', confirmed: 'account.status_confirmed',
    preparing: 'account.status_preparing', ready: 'account.status_ready',
    delivered: 'account.status_delivered', cancelled: 'account.status_cancelled',
    rejected: 'account.status_refused',
};
const REVIEW_STATUS_KEYS: Record<string, string> = {
    pending: 'account.review_status_pending', approved: 'account.review_published',
    rejected: 'account.review_unpublished',
};
const orderStatusLabel = (status: string) => ORDER_STATUS_KEYS[status] ? sf(ORDER_STATUS_KEYS[status]) : status;
const reviewStatusLabel = (status: string) => REVIEW_STATUS_KEYS[status] ? sf(REVIEW_STATUS_KEYS[status]) : status;

export function RatingStars({ rating, size = 'h-4 w-4' }: { rating: number; size?: string }) {
    return (
        <span className="inline-flex items-center gap-0.5" role="img" aria-label={sf('account.rating_of_5', { rating })}>
            {[1, 2, 3, 4, 5].map((star) => (
                <Star key={star} aria-hidden="true"
                    className={`${size} ${star <= Math.round(rating) ? 'fill-amber-400 text-amber-400' : 'text-[var(--sf-muted,#94a3b8)]'}`} />
            ))}
        </span>
    );
}

export function RatingSummary({ product }: { product: StorefrontProduct }) {
    const reviews = product.reviews;
    if (!reviews || !reviews.count || reviews.average == null) return null;
    return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sf-muted,#64748b)]">
            <RatingStars rating={reviews.average} size="h-3.5 w-3.5" />
            {reviews.average.toLocaleString(activeLocale())} ({sf('account.reviews_count', { count: reviews.count })})
        </span>
    );
}

export function CustomerAccountProvider({ slug, settings, preview, products, currency, onOpenProduct, children }: {
    slug: string;
    settings?: { enabled: boolean; reviews_enabled: boolean; reviews_require_verified?: boolean } | null;
    preview: boolean;
    products: StorefrontProduct[];
    currency: string;
    onOpenProduct?: (product: StorefrontProduct) => void;
    children: React.ReactNode;
}) {
    const enabled = Boolean(settings?.enabled) && !preview;
    const [customer, setCustomerState] = useState<StorefrontCustomer | null>(null);
    const [open, setOpen] = useState(false);

    const setCustomer = useCallback((next: StorefrontCustomer | null) => {
        setCustomerState(next);
        try {
            if (next) window.localStorage.setItem(profileKey(slug), JSON.stringify(next));
            else window.localStorage.removeItem(profileKey(slug));
            window.dispatchEvent(new CustomEvent('stockman-customer', { detail: { slug } }));
        } catch { /* stockage indisponible : la session reste en mémoire */ }
    }, [slug]);

    useEffect(() => {
        if (!enabled || !customerToken(slug)) return;
        let cancelled = false;
        api<{ customer: StorefrontCustomer }>(slug, '/account/me')
            .then((data) => { if (!cancelled) setCustomer(data.customer); })
            .catch(() => {
                try { window.localStorage.removeItem(tokenKey(slug)); } catch { /* ignore */ }
                if (!cancelled) setCustomer(null);
            });
        return () => { cancelled = true; };
    }, [enabled, slug, setCustomer]);

    // Lien « compte client » des e-mails de livraison : ?compte=1 ouvre le compte.
    useEffect(() => {
        if (!enabled) return;
        try {
            if (new URLSearchParams(window.location.search).get('compte') === '1') setOpen(true);
        } catch { /* ignore */ }
    }, [enabled]);

    const value = useMemo<ContextValue>(() => ({
        slug,
        enabled,
        reviewsEnabled: enabled && Boolean(settings?.reviews_enabled),
        reviewsRequireVerified: Boolean(settings?.reviews_require_verified),
        customer,
        openAccount: () => setOpen(true),
        setCustomer,
    }), [slug, enabled, settings?.reviews_enabled, settings?.reviews_require_verified, customer, setCustomer]);

    return (
        <CustomerContext.Provider value={value}>
            {children}
            {open && enabled && (
                <AccountDialog
                    slug={slug} customer={customer} products={products} currency={currency}
                    onClose={() => setOpen(false)} setCustomer={setCustomer}
                    onOpenProduct={(product) => { setOpen(false); onOpenProduct?.(product); }}
                />
            )}
        </CustomerContext.Provider>
    );
}

export function AccountButton({ className }: { className?: string }) {
    const { enabled, customer, openAccount } = useCustomerAccount();
    if (!enabled) return null;
    return (
        <button type="button" onClick={openAccount}
            aria-label={customer ? sf('account.open_my_account') : sf('account.sign_in_my_account')}
            className={className || 'relative inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--sf-text,#0f172a)] hover:bg-[var(--sf-surface,#f1f5f9)]'}>
            <UserRound className="h-5 w-5" aria-hidden="true" />
            {customer && <span aria-hidden="true" className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--sf-bg,#fff)]" />}
        </button>
    );
}

function AccountDialog({ slug, customer, products, currency, onClose, setCustomer, onOpenProduct }: {
    slug: string;
    customer: StorefrontCustomer | null;
    products: StorefrontProduct[];
    currency: string;
    onClose: () => void;
    setCustomer: (customer: StorefrontCustomer | null) => void;
    onOpenProduct: (product: StorefrontProduct) => void;
}) {
    const [tab, setTab] = useState<'orders' | 'addresses' | 'favorites' | 'reviews' | 'profile'>('orders');
    const [orders, setOrders] = useState<CustomerOrder[] | null>(null);
    const [reviews, setReviews] = useState<OwnReview[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const handle = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handle);
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { window.removeEventListener('keydown', handle); document.body.style.overflow = previous; };
    }, [onClose]);

    useEffect(() => {
        if (!customer) return;
        let cancelled = false;
        api<{ orders: CustomerOrder[] }>(slug, '/account/orders')
            .then((data) => { if (!cancelled) setOrders(data.orders); })
            .catch((err) => { if (!cancelled) setError(err.message); });
        api<{ reviews: OwnReview[] }>(slug, '/account/reviews')
            .then((data) => { if (!cancelled) setReviews(data.reviews); })
            .catch(() => { if (!cancelled) setReviews([]); });
        return () => { cancelled = true; };
    }, [customer, slug]);

    const act = async (run: () => Promise<void>, message?: string) => {
        setBusy(true); setError(null);
        try { await run(); if (message) setNotice(message); }
        catch (err) { setError(err instanceof Error ? err.message : sf('account.error')); }
        finally { setBusy(false); }
    };

    const favoriteProducts = (customer?.favorites || [])
        .map((id) => products.find((product) => product.product_id === id))
        .filter((product): product is StorefrontProduct => Boolean(product));

    return (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
            <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-labelledby="sf-account-title"
                className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[var(--sf-bg,#fff)] p-6 text-[var(--sf-text,#0f172a)] shadow-2xl sm:rounded-3xl sm:p-8">
                <div className="flex items-start justify-between gap-4">
                    <h2 id="sf-account-title" className="text-xl font-semibold [font-family:var(--sf-font-heading,inherit)]">
                        {customer ? sf('account.my_account') : sf('account.customer_account')}
                    </h2>
                    <button type="button" onClick={onClose} aria-label={sf('common.close')}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--sf-surface,#f1f5f9)]">
                        <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                </div>
                {error && <p role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
                {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">{notice}</p>}
                {!customer ? (
                    <LoginForm slug={slug} busy={busy} act={act} setCustomer={setCustomer} />
                ) : (
                    <>
                        <p className="mt-1 text-sm text-[var(--sf-muted,#64748b)]">
                            {customer.name ? `${customer.name} · ` : ''}{customer.email}
                        </p>
                        <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label={sf('account.my_account')}>
                            {([['orders', sf('account.tab_orders')], ['addresses', sf('account.tab_addresses')], ['favorites', sf('account.tab_favorites')], ['reviews', sf('account.tab_reviews')], ['profile', sf('account.tab_profile')]] as const).map(([key, label]) => (
                                <button key={key} type="button" role="tab" aria-selected={tab === key}
                                    onClick={() => setTab(key)}
                                    className={`min-h-11 rounded-full px-4 text-sm font-semibold ${tab === key ? 'bg-[var(--sf-accent,#047857)] text-[var(--sf-on-accent,#fff)]' : 'border border-[var(--sf-border,#e2e8f0)]'}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        <div className="mt-6">
                            {tab === 'orders' && (
                                orders === null ? <p className="text-sm text-[var(--sf-muted,#64748b)]">{sf('account.loading_orders')}</p>
                                : orders.length === 0 ? <p className="text-sm text-[var(--sf-muted,#64748b)]">{sf('account.no_orders')}</p>
                                : <ul className="space-y-3">{orders.map((order) => (
                                    <li key={order.order_id} className="rounded-2xl border border-[var(--sf-border,#e2e8f0)] p-4">
                                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                                            <p className="font-semibold">{order.order_number}</p>
                                            <p className="text-sm font-medium">{formatAmount(order.amount_due ?? order.total_amount ?? 0, order.currency || currency)}</p>
                                        </div>
                                        <p className="mt-1 text-sm text-[var(--sf-muted,#64748b)]">
                                            {orderStatusLabel(order.status)}
                                            {order.created_at ? ` · ${new Date(order.created_at).toLocaleDateString(activeLocale())}` : ''}
                                        </p>
                                        <ul className="mt-2 space-y-1 text-sm">
                                            {order.items.map((item, index) => (
                                                <li key={`${item.product_id}-${index}`} className="flex justify-between gap-3">
                                                    <span>{item.product_name || sf('common.product')}{item.variant_name ? ` — ${item.variant_name}` : ''} × {item.quantity}</span>
                                                    {item.total != null && <span>{formatAmount(item.total, order.currency || currency)}</span>}
                                                </li>
                                            ))}
                                        </ul>
                                        {order.delivery?.provider !== 'denkma' && (order.delivery?.tracking_code || order.delivery?.tracking_url) && (
                                            <p className="mt-3 text-sm">
                                                {order.delivery.status === 'available_pickup' ? sf('account.parcel_at_pickup_note') : order.delivery.status === 'in_transit' ? sf('account.parcel_on_way_note') : ''}
                                                {order.delivery.tracking_code && <>{sf('payment.tracking_number')} <strong>{order.delivery.tracking_code}</strong>{' '}</>}
                                                {order.delivery.tracking_url && <a href={order.delivery.tracking_url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">{sf('payment.track_parcel')}</a>}
                                            </p>
                                        )}
                                        <DenkmaCustomerTracking delivery={order.delivery} compact />
                                        {order.status === 'delivered' && (
                                            <p className="mt-3 text-sm text-[var(--sf-muted,#64748b)]">
                                                {sf('account.delivered_leave_review')}
                                            </p>
                                        )}
                                    </li>
                                ))}</ul>
                            )}
                            {tab === 'addresses' && (
                                <AddressBook slug={slug} customer={customer} busy={busy} act={act} setCustomer={setCustomer} />
                            )}
                            {tab === 'favorites' && (
                                favoriteProducts.length === 0
                                    ? <p className="text-sm text-[var(--sf-muted,#64748b)]">{sf('account.no_favorites')}</p>
                                    : <ul className="space-y-3">{favoriteProducts.map((product) => (
                                        <li key={product.product_id} className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--sf-border,#e2e8f0)] p-4">
                                            <button type="button" onClick={() => onOpenProduct(product)} className="min-w-0 text-left">
                                                <span className="block truncate font-semibold">{product.name}</span>
                                                <span className="text-sm text-[var(--sf-muted,#64748b)]">{formatAmount(product.selling_price, currency)}{product.available ? '' : sf('account.unavailable_suffix')}</span>
                                            </button>
                                            <button type="button" disabled={busy} aria-label={sf('account.remove_favorite_named', { name: product.name })}
                                                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--sf-border,#e2e8f0)]"
                                                onClick={() => void act(async () => {
                                                    const data = await api<{ customer: StorefrontCustomer }>(slug, '/account/favorites', {
                                                        method: 'PUT', body: JSON.stringify({ product_id: product.product_id, favorite: false }),
                                                    });
                                                    setCustomer(data.customer);
                                                })}>
                                                <Heart className="h-5 w-5 fill-rose-500 text-rose-500" aria-hidden="true" />
                                            </button>
                                        </li>
                                    ))}</ul>
                            )}
                            {tab === 'reviews' && (
                                reviews === null ? <p className="text-sm text-[var(--sf-muted,#64748b)]">{sf('account.loading_reviews')}</p>
                                : reviews.length === 0 ? <p className="text-sm text-[var(--sf-muted,#64748b)]">{sf('account.no_reviews_yet')}</p>
                                : <ul className="space-y-3">{reviews.map((review) => (
                                    <li key={review.review_id} className="rounded-2xl border border-[var(--sf-border,#e2e8f0)] p-4">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <RatingStars rating={review.rating} />
                                            <span className="font-semibold">{review.product_name || sf('common.product')}</span>
                                            {review.verified_purchase && <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{sf('account.verified_purchase')}</span>}
                                            <span className="text-xs font-medium text-[var(--sf-muted,#64748b)]">{reviewStatusLabel(review.status)}</span>
                                        </div>
                                        {review.title && <p className="mt-2 font-medium">{review.title}</p>}
                                        <p className="mt-1 whitespace-pre-line text-sm leading-6">{review.body}</p>
                                        {review.merchant_reply && <p className="mt-3 rounded-xl bg-[var(--sf-surface,#f8fafc)] p-3 text-sm"><span className="font-semibold">{sf('account.shop_reply')} </span>{review.merchant_reply}</p>}
                                    </li>
                                ))}</ul>
                            )}
                            {tab === 'profile' && (
                                <ProfileForm slug={slug} customer={customer} busy={busy} act={act}
                                    setCustomer={setCustomer} onClose={onClose} />
                            )}
                        </div>
                        <button type="button" disabled={busy}
                            className={`${ghostClass} mt-8`}
                            onClick={() => void act(async () => {
                                await api(slug, '/account/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
                                try { window.localStorage.removeItem(tokenKey(slug)); } catch { /* ignore */ }
                                setCustomer(null);
                                onClose();
                            })}>
                            <LogOut className="h-4 w-4" aria-hidden="true" /> {sf('account.sign_out')}
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}

function LoginForm({ slug, busy, act, setCustomer }: {
    slug: string; busy: boolean;
    act: (run: () => Promise<void>, message?: string) => Promise<void>;
    setCustomer: (customer: StorefrontCustomer | null) => void;
}) {
    const [email, setEmail] = useState('');
    const [name, setName] = useState('');
    const [code, setCode] = useState('');
    const [sent, setSent] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    const requestCode = () => act(async () => {
        const data = await api<{ message: string }>(slug, '/account/request-code', {
            method: 'POST', body: JSON.stringify({ email: email.trim(), name: name.trim() || null }),
        });
        setSent(true);
        setMessage(data.message);
    });

    const verify = () => act(async () => {
        const data = await api<{ token: string; customer: StorefrontCustomer }>(slug, '/account/verify', {
            method: 'POST',
            body: JSON.stringify({ email: email.trim(), code: code.trim(), name: name.trim() || null }),
        });
        try { window.localStorage.setItem(tokenKey(slug), data.token); } catch { /* ignore */ }
        // Les favoris gardés sur l'appareil rejoignent le compte.
        let merged = data.customer;
        try {
            const local = JSON.parse(window.localStorage.getItem(`stockman-shop-favorites-${slug}`) || '[]');
            if (Array.isArray(local) && local.length) {
                const result = await api<{ customer: StorefrontCustomer }>(slug, '/account/favorites/merge', {
                    method: 'POST', body: JSON.stringify({ product_ids: local }),
                });
                merged = result.customer;
            }
        } catch { /* les favoris locaux restent sur l'appareil */ }
        setCustomer(merged);
    }, sf('account.welcome_signed_in'));

    return (
        <div className="mt-4">
            <p className="text-sm leading-6 text-[var(--sf-muted,#64748b)]">
                {sf('account.sign_in_passwordless')}
            </p>
            {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">{message}</p>}
            <form className="mt-5 space-y-3" onSubmit={(event) => { event.preventDefault(); void (sent ? verify() : requestCode()); }}>
                <label className="block text-sm font-medium" htmlFor="sf-account-email">{sf('common.email')}</label>
                <input id="sf-account-email" type="email" required autoComplete="email" value={email}
                    onChange={(event) => setEmail(event.target.value)} className={fieldClass}
                    placeholder={sf('account.email_placeholder')} />
                {!sent && (
                    <>
                        <label className="block text-sm font-medium" htmlFor="sf-account-name">{sf('account.name_first_sign_in')}</label>
                        <input id="sf-account-name" autoComplete="name" value={name}
                            onChange={(event) => setName(event.target.value)} className={fieldClass} />
                    </>
                )}
                {sent && (
                    <>
                        <label className="block text-sm font-medium" htmlFor="sf-account-code">{sf('account.code_received')}</label>
                        <input id="sf-account-code" required inputMode="numeric" autoComplete="one-time-code"
                            pattern="[0-9]{6}" maxLength={6} value={code}
                            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                            className={`${fieldClass} text-center text-xl font-bold tracking-[0.4em]`} placeholder="000000" />
                    </>
                )}
                <button type="submit" disabled={busy || !email.trim() || (sent && code.length !== 6)} className={`${primaryClass} w-full`}>
                    {busy ? sf('checkout.sending') : sent ? sf('reviews.sign_in') : sf('account.receive_code')}
                </button>
                {sent && (
                    <button type="button" disabled={busy} onClick={() => void requestCode()} className={`${ghostClass} w-full`}>
                        {sf('account.resend_code')}
                    </button>
                )}
            </form>
        </div>
    );
}

function AddressBook({ slug, customer, busy, act, setCustomer }: {
    slug: string; customer: StorefrontCustomer; busy: boolean;
    act: (run: () => Promise<void>, message?: string) => Promise<void>;
    setCustomer: (customer: StorefrontCustomer | null) => void;
}) {
    const empty = { label: '', name: customer.name || '', phone: customer.phone || '', street: '', city: '', postal_code: '', country: '', is_default: false };
    const [form, setForm] = useState(empty);
    const update = (key: keyof typeof empty) => (event: React.ChangeEvent<HTMLInputElement>) =>
        setForm((current) => ({ ...current, [key]: event.target.value }));
    return (
        <div>
            {customer.addresses.length > 0 && (
                <ul className="mb-5 space-y-3">
                    {customer.addresses.map((address) => (
                        <li key={address.address_id} className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--sf-border,#e2e8f0)] p-4">
                            <div className="text-sm leading-6">
                                <p className="font-semibold">
                                    <MapPin className="mr-1 inline h-4 w-4" aria-hidden="true" />
                                    {address.label || sf('common.address')}{address.is_default ? sf('account.default_suffix') : ''}
                                </p>
                                <p>{[address.name, address.street, [address.postal_code, address.city].filter(Boolean).join(' '), address.country].filter(Boolean).join(', ')}</p>
                                {address.phone && <p>{address.phone}</p>}
                            </div>
                            <button type="button" disabled={busy} aria-label={sf('account.delete_address')}
                                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--sf-border,#e2e8f0)]"
                                onClick={() => void act(async () => {
                                    const data = await api<{ customer: StorefrontCustomer }>(
                                        slug, `/account/addresses/${address.address_id}`, { method: 'DELETE' });
                                    setCustomer(data.customer);
                                }, sf('account.address_deleted'))}>
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <form className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                    const data = await api<{ customer: StorefrontCustomer }>(slug, '/account/addresses', {
                        method: 'POST', body: JSON.stringify(form),
                    });
                    setCustomer(data.customer);
                    setForm(empty);
                }, sf('account.address_saved'));
            }}>
                <p className="font-semibold">{sf('account.add_address')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                    <input aria-label={sf('account.address_label')} placeholder={sf('account.address_label_placeholder')} value={form.label} onChange={update('label')} className={fieldClass} />
                    <input aria-label={sf('checkout.full_name')} placeholder={sf('checkout.full_name')} autoComplete="name" value={form.name} onChange={update('name')} className={fieldClass} />
                    <input aria-label={sf('common.phone')} placeholder={sf('common.phone')} type="tel" autoComplete="tel" value={form.phone} onChange={update('phone')} className={fieldClass} />
                    <input aria-label={sf('account.street_number')} placeholder={sf('account.street_number')} autoComplete="street-address" value={form.street} onChange={update('street')} className={fieldClass} />
                    <input aria-label={sf('common.city')} placeholder={sf('common.city')} autoComplete="address-level2" value={form.city} onChange={update('city')} className={fieldClass} />
                    <div className="grid grid-cols-2 gap-3">
                        <input aria-label={sf('common.postal_code')} placeholder={sf('common.postal_code')} autoComplete="postal-code" value={form.postal_code} onChange={update('postal_code')} className={fieldClass} />
                        <input aria-label={sf('account.country_code_example')} placeholder={sf('account.country_code_short')} maxLength={2} value={form.country}
                            onChange={(event) => setForm((current) => ({ ...current, country: event.target.value.toUpperCase() }))} className={fieldClass} />
                    </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.is_default}
                        onChange={(event) => setForm((current) => ({ ...current, is_default: event.target.checked }))} />
                    {sf('account.default_address')}
                </label>
                <button type="submit" disabled={busy || (!form.street.trim() && !form.city.trim())} className={primaryClass}>
                    {sf('account.save_address')}
                </button>
            </form>
        </div>
    );
}

function ProfileForm({ slug, customer, busy, act, setCustomer, onClose }: {
    slug: string; customer: StorefrontCustomer; busy: boolean;
    act: (run: () => Promise<void>, message?: string) => Promise<void>;
    setCustomer: (customer: StorefrontCustomer | null) => void;
    onClose: () => void;
}) {
    const [name, setName] = useState(customer.name || '');
    const [phone, setPhone] = useState(customer.phone || '');
    const [confirmDelete, setConfirmDelete] = useState(false);
    return (
        <div>
            <form className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                    const data = await api<{ customer: StorefrontCustomer }>(slug, '/account/profile', {
                        method: 'PUT', body: JSON.stringify({ name, phone }),
                    });
                    setCustomer(data.customer);
                }, sf('account.profile_saved'));
            }}>
                <label className="block text-sm font-medium" htmlFor="sf-profile-email">{sf('account.email_sign_in_id')}</label>
                <input id="sf-profile-email" value={customer.email} disabled className={`${fieldClass} opacity-60`} />
                <label className="block text-sm font-medium" htmlFor="sf-profile-name">{sf('common.name')}</label>
                <input id="sf-profile-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} />
                <label className="block text-sm font-medium" htmlFor="sf-profile-phone">{sf('common.phone')}</label>
                <input id="sf-profile-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldClass} />
                <button type="submit" disabled={busy} className={primaryClass}>{sf('common.save')}</button>
            </form>
            <div className="mt-8 rounded-2xl border border-red-200 p-4">
                <p className="font-semibold text-red-800">{sf('account.delete_my_account')}</p>
                <p className="mt-1 text-sm leading-6 text-[var(--sf-muted,#64748b)]">
                    {sf('account.delete_account_warning')}
                </p>
                {!confirmDelete ? (
                    <button type="button" onClick={() => setConfirmDelete(true)}
                        className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-red-300 px-4 text-sm font-semibold text-red-700">
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> {sf('account.delete_my_account_short')}
                    </button>
                ) : (
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" disabled={busy}
                            className="inline-flex min-h-11 items-center rounded-full bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                            onClick={() => void act(async () => {
                                await api(slug, '/account', { method: 'DELETE' });
                                try { window.localStorage.removeItem(tokenKey(slug)); } catch { /* ignore */ }
                                setCustomer(null);
                                onClose();
                            })}>
                            {sf('account.confirm_permanent_deletion')}
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(false)} className={ghostClass}>{sf('common.cancel')}</button>
                    </div>
                )}
            </div>
        </div>
    );
}

export function ProductReviews({ slug, product }: { slug: string; product: StorefrontProduct }) {
    const { enabled, reviewsEnabled, reviewsRequireVerified, customer, openAccount } = useCustomerAccount();
    const [data, setData] = useState<{ summary: { count: number; average: number | null }; reviews: PublicReview[] } | null>(null);
    const [rating, setRating] = useState(0);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const load = useCallback(() => {
        if (!reviewsEnabled) return;
        api<{ summary: { count: number; average: number | null }; reviews: PublicReview[] }>(
            slug, `/products/${product.product_id}/reviews`)
            .then(setData)
            .catch(() => setData({ summary: { count: 0, average: null }, reviews: [] }));
    }, [reviewsEnabled, slug, product.product_id]);

    useEffect(() => { load(); }, [load]);

    if (!enabled || !reviewsEnabled) return null;
    const summary = data?.summary;

    const submit = async () => {
        setBusy(true); setError(null); setNotice(null);
        try {
            const result = await api<{ message: string }>(slug, `/products/${product.product_id}/reviews`, {
                method: 'POST', body: JSON.stringify({ rating, title: title.trim(), body: body.trim() }),
            });
            setNotice(result.message);
            setTitle(''); setBody(''); setRating(0);
            load();
        } catch (err) {
            setError(err instanceof Error ? err.message : sf('account.send_failed'));
        } finally { setBusy(false); }
    };

    return (
        <section aria-label={sf('reviews.on_product', { name: product.name })} className="mt-8 border-t border-[var(--sf-border,#e2e8f0)] pt-6">
            <h3 className="text-base font-semibold [font-family:var(--sf-font-heading,inherit)]">{sf('reviews.customer_reviews')}</h3>
            {summary && summary.count > 0 && summary.average != null ? (
                <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium">
                    <RatingStars rating={summary.average} />
                    {sf('reviews.average_summary', { average: summary.average.toLocaleString(activeLocale()), count: summary.count })}
                </p>
            ) : (
                <p className="mt-2 text-sm text-[var(--sf-muted,#64748b)]">{sf('reviews.none_published')}</p>
            )}
            {data && data.reviews.length > 0 && (
                <ul className="mt-4 space-y-4">
                    {data.reviews.map((review) => (
                        <li key={review.review_id} className="rounded-2xl border border-[var(--sf-border,#e2e8f0)] p-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <RatingStars rating={review.rating} />
                                <span className="text-sm font-semibold">{review.author_name}</span>
                                {review.verified_purchase && (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                        <BadgeCheck className="h-4 w-4" aria-hidden="true" />{sf('account.verified_purchase')}
                                    </span>
                                )}
                                {review.created_at && (
                                    <span className="text-xs text-[var(--sf-muted,#64748b)]">
                                        {new Date(review.created_at).toLocaleDateString(activeLocale())}
                                    </span>
                                )}
                            </div>
                            {review.title && <p className="mt-2 font-medium">{review.title}</p>}
                            <p className="mt-1 whitespace-pre-line text-sm leading-6">{review.body}</p>
                            {review.merchant_reply && (
                                <p className="mt-3 rounded-xl bg-[var(--sf-surface,#f8fafc)] p-3 text-sm">
                                    <span className="font-semibold">{sf('account.shop_reply')} </span>{review.merchant_reply}
                                </p>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <div className="mt-6 rounded-2xl bg-[var(--sf-surface,#f8fafc)] p-4">
                <p className="font-semibold">{sf('reviews.give_review')}</p>
                {!customer ? (
                    <>
                        <p className="mt-1 text-sm leading-6 text-[var(--sf-muted,#64748b)]">
                            {sf('reviews.sign_in_to_review')}
                            {reviewsRequireVerified ? sf('reviews.only_received_can_review') : ''}
                        </p>
                        <button type="button" onClick={openAccount} className={`${primaryClass} mt-3`}>
                            <UserRound className="h-4 w-4" aria-hidden="true" /> {sf('reviews.sign_in')}
                        </button>
                    </>
                ) : (
                    <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                        <div className="flex items-center gap-1" role="radiogroup" aria-label={sf('reviews.your_rating')}>
                            {[1, 2, 3, 4, 5].map((star) => (
                                <button key={star} type="button" role="radio" aria-checked={rating === star}
                                    aria-label={sf(star > 1 ? 'reviews.stars_other' : 'reviews.stars_one', { count: star })}
                                    onClick={() => setRating(star)}
                                    className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--sf-bg,#fff)]">
                                    <Star aria-hidden="true" className={`h-6 w-6 ${star <= rating ? 'fill-amber-400 text-amber-400' : 'text-[var(--sf-muted,#94a3b8)]'}`} />
                                </button>
                            ))}
                        </div>
                        <input aria-label={sf('reviews.review_title')} placeholder={sf('reviews.title_placeholder')} maxLength={120}
                            value={title} onChange={(event) => setTitle(event.target.value)} className={fieldClass} />
                        <textarea aria-label={sf('reviews.your_review')} required minLength={3} maxLength={1000} rows={3}
                            placeholder={sf('reviews.what_did_you_think')}
                            value={body} onChange={(event) => setBody(event.target.value)}
                            className={`${fieldClass} resize-none`} />
                        <p className="text-xs leading-5 text-[var(--sf-muted,#64748b)]">
                            {sf('reviews.moderation_note')}
                        </p>
                        {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
                        {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">{notice}</p>}
                        <button type="submit" disabled={busy || rating === 0 || body.trim().length < 3} className={primaryClass}>
                            <Package className="h-4 w-4" aria-hidden="true" />
                            {busy ? sf('checkout.sending') : sf('reviews.send_review')}
                        </button>
                    </form>
                )}
            </div>
        </section>
    );
}
