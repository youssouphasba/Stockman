'use client';

/* eslint-disable @next/next/no-img-element -- logo d'opérateur : petit fichier statique, déjà à sa taille d'affichage. */
// Paiement d'une commande dans la boutique. Le client paie le commerçant directement, une seule
// fois (articles et livraison) : en ligne sur la page sécurisée de Stripe (compte du commerçant, moyens choisis par lui),
// sur son compte Wave ou Orange Money, ou à la livraison.
// Avant la commande : le choix du mode, le paiement en ligne en premier quand il est proposé. Après :
// pour le paiement en ligne, le bouton qui ouvre Stripe puis la confirmation automatique ; pour Wave et
// Orange Money, le montant, le numéro à copier, « J'ai payé », puis la confirmation de la boutique.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, CreditCard, ExternalLink, Loader2, QrCode, RefreshCw } from 'lucide-react';
import { DenkmaCustomerTracking, type DenkmaCustomerDelivery } from './DenkmaCustomerTracking';
import { QRCodeSVG } from 'qrcode.react';
import { activeLocale, sf } from '../lib/i18nText';

export type PaymentWallet = {
    id: string;
    label: string;
    phone?: string | null;
    name?: string | null;
    link?: string | null;
    has_qr_api?: boolean;
};
// Moyens proposés par la boutique. wallets peut être vide (boutique en zone euro, paiement en ligne seul) ;
// stripe.available dit si le paiement en ligne Stripe est proposé. Absent : pas de paiement en ligne.
export type PaymentOptions = {
    wallets: PaymentWallet[];
    // Paiement en ligne Stripe (moyens choisis par le commerçant). card est l'ancien nom,
    // gardé pour les réponses serveur antérieures.
    stripe?: { available: boolean } | null;
    card?: { available: boolean } | null;
    on_delivery: boolean;
};

export const CARD_METHOD = 'stripe';

export function cardAvailable(options: PaymentOptions | null | undefined): boolean {
    return options?.stripe?.available === true || options?.card?.available === true;
}
export type PaymentStatus = 'awaiting' | 'declared' | 'paid';

// Commande que le client vient de passer ; gardée sur son appareil pour qu'il retrouve la page de
// paiement après être passé dans l'application de son opérateur.
export type PlacedOrder = {
    orderId: string;
    orderNumber: string;
    token: string;
    amountDue: number;
    currency: string;
    method: string;
    status: PaymentStatus;
    orderStatus: string;
    // Paiement en ligne : remboursement et litige, tels que le serveur les rapporte.
    refundStatus?: string | null;
    refundedAmountMinor?: number | null;
    amountMinor?: number | null;
    disputeStatus?: string | null;
    // Stock réservé pour ce client et échéance de paiement, tels que le serveur les rapporte.
    stockReserved?: boolean;
    reservationExpiresAt?: string | null;
    cancellationReason?: string | null;
    delivery?: {
        provider?: string | null; status?: string | null; mode?: string | null;
        tracking_code?: string | null; tracking_url?: string | null;
        parcel_point?: { name?: string; street?: string; postal_code?: string; city?: string } | null;
    } | null;
    // Articles de la commande, pour restaurer le panier si le client modifie avant paiement.
    cartItems?: { key: string; product: unknown; quantity: number }[];
} & {
    // Suivi assaini renvoyé par le serveur : étape Denkma ou statut Boxtal,
    // code, lien et point relais selon le fournisseur de la commande.
    delivery?: (DenkmaCustomerDelivery & { status?: string | null }) | null;
};

const POLL_MS = 6000;

// Logo de chaque opérateur, servi depuis web-app/public/payment/ ; pour un opérateur sans fichier
// (null), une pastille à sa couleur le remplace.
const WALLET_LOGOS: Record<string, string | null> = { wave: '/payment/wave.png', orange_money: '/payment/orange_money.jpg' };
const WALLET_COLORS: Record<string, string> = { wave: '#1DC8FF', orange_money: '#FF7900' };
// Fond de la vignette : celui du logo, pour que les deux opérateurs aient une vignette carrée de même taille.
const WALLET_TILES: Record<string, string> = { wave: '#1DC8FF', orange_money: '#000000' };

export function WalletMark({ id, label, size = 44 }: { id: string; label: string; size?: number }) {
    const logo = WALLET_LOGOS[id];
    const box = { width: size, height: size, borderRadius: Math.round(size / 4) };
    if (logo) {
        return (
            <span className="inline-flex shrink-0 items-center justify-center overflow-hidden" style={{ ...box, backgroundColor: WALLET_TILES[id] || 'transparent' }}>
                <img src={logo} alt={label} width={size} height={size} className="h-full w-full object-contain" />
            </span>
        );
    }
    return <span aria-hidden="true" className="inline-block shrink-0" style={{ ...box, backgroundColor: WALLET_COLORS[id] || 'currentColor' }} />;
}
const CLOSED = ['cancelled', 'rejected'];

function storageKey(slug: string) {
    return `stockman-order-${slug}`;
}

function readStored(slug: string): PlacedOrder | null {
    try {
        const raw = window.localStorage.getItem(storageKey(slug));
        const value = raw ? JSON.parse(raw) : null;
        return value && typeof value.orderId === 'string' && typeof value.token === 'string' ? value : null;
    } catch {
        return null;
    }
}

function writeStored(slug: string, order: PlacedOrder | null) {
    try {
        if (order) window.localStorage.setItem(storageKey(slug), JSON.stringify(order));
        else window.localStorage.removeItem(storageKey(slug));
    } catch {
        // Stockage indisponible (navigation privée) : la page de paiement reste affichée tant qu'elle est ouverte.
    }
}

// Une commande livrée par Denkma ou en point relais se paie avant son départ :
// personne n'encaisse pour la boutique à la réception.
export function paymentOptionsFor(options: PaymentOptions | null | undefined, noOnDelivery: boolean): PaymentOptions | null {
    if (!options) return null;
    return noOnDelivery ? { ...options, on_delivery: false } : options;
}

// Mode choisi s'il est encore proposé, sinon le premier proposé.
export function offeredPaymentMethod(options: PaymentOptions | null | undefined, chosen: string | null): string | null {
    if (!options) return null;
    const offered = chosen === CARD_METHOD
        ? cardAvailable(options)
        : chosen === 'on_delivery'
            ? options.on_delivery
            : options.wallets.some((wallet) => wallet.id === chosen);
    return offered ? chosen : defaultPaymentMethod(options);
}

// Le paiement en ligne d'abord quand il est proposé (boutiques de la zone euro), puis Wave et Orange Money,
// puis le paiement à la livraison.
export function defaultPaymentMethod(options: PaymentOptions | null | undefined): string | null {
    if (!options) return null;
    if (cardAvailable(options)) return CARD_METHOD;
    return options.wallets[0]?.id || (options.on_delivery ? 'on_delivery' : null);
}

// Numéro lisible : +221 77 123 45 67.
export function displayPhone(phone?: string | null): string {
    if (!phone) return '';
    const match = /^\+221(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
    return match ? `+221 ${match[1]} ${match[2]} ${match[3]} ${match[4]}` : phone;
}

// Numéro tel qu'on le saisit dans l'application de l'opérateur au Sénégal : sans indicatif.
export function localPhone(phone?: string | null): string {
    if (!phone) return '';
    return phone.startsWith('+221') ? phone.slice(4) : phone;
}

export type StripeCheckoutReturn = 'return' | 'cancelled' | null;

export function usePlacedOrder(slug: string, enabled: boolean) {
    const [placed, setPlaced] = useState<PlacedOrder | null>(null);
    const [declaring, setDeclaring] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Retour de la page de paiement Stripe (?stripe_checkout=return|cancelled). Ce paramètre
    // ne prouve rien : seul l'état relu auprès du serveur dit si la commande est payée.
    const [stripeReturn, setStripeReturn] = useState<StripeCheckoutReturn>(null);
    const [omReturn, setOmReturn] = useState<'success' | 'cancelled' | null>(null);
    const [startingCheckout, setStartingCheckout] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [checkoutError, setCheckoutError] = useState<string | null>(null);
    const [trackingLinkOpened, setTrackingLinkOpened] = useState(false);

    useEffect(() => {
        if (enabled && slug) setPlaced(readStored(slug));
    }, [enabled, slug]);

    useEffect(() => {
        if (!enabled) return;
        const params = new URLSearchParams(window.location.search);
        const value = params.get('stripe_checkout');
        if (value !== 'return' && value !== 'cancelled') return;
        setStripeReturn(value);
        // Le paramètre a servi : on le retire de l'adresse pour qu'un rechargement ou un
        // partage de lien ne rejoue pas un faux retour de paiement.
        params.delete('stripe_checkout');
        const query = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }, [enabled]);

    useEffect(() => {
        if (!enabled) return;
        const params = new URLSearchParams(window.location.search);
        const value = params.get('om_status');
        if (value !== 'success' && value !== 'cancelled') return;
        setOmReturn(value);
        params.delete('om_status'); params.delete('om_order');
        const query = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }, [enabled]);

    const save = useCallback((order: PlacedOrder | null) => {
        setPlaced(order);
        if (slug) writeStored(slug, order);
    }, [slug]);

    // Lien de suivi reçu par e-mail ou WhatsApp : le jeton voyage dans le
    // fragment, jamais envoyé au serveur ni gardé dans l'adresse après
    // lecture. Aucun compte requis, Boxtal comme Denkma.
    useEffect(() => {
        if (!enabled || !slug) return;
        const match = /^#suivi=([^.]+)\.(.+)$/.exec(window.location.hash);
        if (!match) return;
        const [, linkedOrderId, linkedToken] = match;
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        let stopped = false;
        void (async () => {
            try {
                const response = await fetch(`/api/public/ecommerce/${slug}/orders/${linkedOrderId}/payment`, {
                    headers: { 'X-Order-Token': linkedToken },
                });
                if (!response.ok || stopped) return;
                const state = await response.json();
                save({
                    orderId: linkedOrderId,
                    orderNumber: state.order_number || '',
                    token: linkedToken,
                    amountDue: typeof state.amount_due === 'number' ? state.amount_due : 0,
                    currency: state.currency || 'XOF',
                    method: state.method || 'other',
                    status: state.status || 'awaiting',
                    orderStatus: state.order_status || 'pending',
                    refundStatus: state.refund_status ?? null,
                    refundedAmountMinor: state.refunded_amount_minor ?? null,
                    amountMinor: state.amount_minor ?? null,
                    disputeStatus: state.dispute_status ?? null,
                    stockReserved: state.stock_reserved ?? false,
                    reservationExpiresAt: state.reservation_expires_at ?? null,
                    cancellationReason: state.cancellation_reason ?? null,
                    delivery: state.delivery ?? null,
                });
                setTrackingLinkOpened(true);
            } catch {
                // Lien illisible ou réseau instable : la boutique reste affichée normalement.
            }
        })();
        return () => { stopped = true; };
    }, [enabled, save, slug]);

    const merge = useCallback((state: {
        order_number?: string;
        status?: string;
        order_status?: string;
        amount_due?: number;
        method?: string;
        refund_status?: string | null;
        refunded_amount_minor?: number | null;
        amount_minor?: number | null;
        dispute_status?: string | null;
        stock_reserved?: boolean;
        reservation_expires_at?: string | null;
        cancellation_reason?: string | null;
        delivery?: PlacedOrder['delivery'];
    }) => {
        setPlaced((current) => {
            if (!current) return current;
            const next: PlacedOrder = {
                ...current,
                orderNumber: state.order_number || current.orderNumber,
                status: (state.status as PaymentStatus) || current.status,
                orderStatus: state.order_status || current.orderStatus,
                amountDue: typeof state.amount_due === 'number' ? state.amount_due : current.amountDue,
                method: state.method || current.method,
                refundStatus: state.refund_status ?? current.refundStatus,
                refundedAmountMinor: state.refunded_amount_minor ?? current.refundedAmountMinor,
                amountMinor: state.amount_minor ?? current.amountMinor,
                disputeStatus: state.dispute_status ?? current.disputeStatus,
                stockReserved: state.stock_reserved ?? current.stockReserved,
                reservationExpiresAt: state.reservation_expires_at ?? current.reservationExpiresAt,
                cancellationReason: state.cancellation_reason ?? current.cancellationReason,
                delivery: state.delivery ?? current.delivery,
            };
            writeStored(slug, next);
            return next;
        });
    }, [slug]);

    const orderId = placed?.orderId;
    const token = placed?.token;
    const deliveryDone = !placed?.delivery
        || ['delivered', 'cancelled'].includes(placed.delivery.stage || placed.delivery.status || '');
    const settled = !placed || CLOSED.includes(placed.orderStatus) || (placed.status === 'paid' && deliveryDone);

    // La confirmation de la boutique arrive toute seule ; rien n'est demandé tant que l'onglet est caché.
    useEffect(() => {
        if (!orderId || !token || settled) return undefined;
        let stopped = false;
        const refresh = async () => {
            if (document.visibilityState !== 'visible') return;
            try {
                const response = await fetch(`/api/public/ecommerce/${slug}/orders/${orderId}/payment`, { headers: { 'X-Order-Token': token } });
                if (stopped) return;
                if (response.status === 404) {
                    save(null);
                    return;
                }
                if (response.ok) merge(await response.json());
            } catch {
                // Réseau instable : le prochain passage réessaiera.
            }
        };
        void refresh();
        const timer = window.setInterval(refresh, (stripeReturn === 'return' || omReturn === 'success') ? 3000 : POLL_MS);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            stopped = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [merge, orderId, save, settled, slug, stripeReturn, omReturn, token]);

    const declare = useCallback(async () => {
        // Une commande payée en ligne se confirme chez Stripe, jamais par une déclaration du client.
        if (!orderId || !token || placed?.method === CARD_METHOD) return;
        setDeclaring(true);
        setError(null);
        try {
            const response = await fetch(`/api/public/ecommerce/${slug}/orders/${orderId}/payment/declared`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.cannot_notify_shop'));
            merge(data);
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : sf('payment.cannot_notify_shop'));
        } finally {
            setDeclaring(false);
        }
    }, [merge, orderId, placed?.method, slug, token]);

    const refresh = useCallback(async () => {
        if (!orderId || !token || !slug) return;
        try {
            const response = await fetch(`/api/public/ecommerce/${slug}/orders/${orderId}/payment`, { headers: { 'X-Order-Token': token } });
            if (response.status === 404) {
                save(null);
                return;
            }
            if (response.ok) merge(await response.json());
        } catch {
            // Réseau instable : le prochain passage réessaiera.
        }
    }, [merge, orderId, save, slug, token]);

    // Ouvre la page de paiement Stripe de cette commande. Le serveur crée (ou réutilise) la
    // session et renvoie son adresse ; le jeton de la commande voyage en en-tête, jamais dans
    // une adresse. Dans l'aperçu privé, aucune session n'est créée.
    const startStripeCheckout = useCallback(async (override?: { orderId: string; token: string }) => {
        if (!enabled) {
            setCheckoutError(sf('payment.preview_online_disabled'));
            return;
        }
        const checkoutOrderId = override?.orderId || orderId;
        const checkoutToken = override?.token || token;
        if (!checkoutOrderId || !checkoutToken || !slug || startingCheckout) return;
        setStartingCheckout(true);
        setCheckoutError(null);
        try {
            const response = await fetch(
                `/api/public/ecommerce/${encodeURIComponent(slug)}/orders/${encodeURIComponent(checkoutOrderId)}/stripe-checkout`,
                { method: 'POST', headers: { 'X-Order-Token': checkoutToken } },
            );
            const data = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.cannot_open_online'));
            }
            const url = typeof data?.url === 'string' ? data.url : typeof data?.checkout_url === 'string' ? data.checkout_url : '';
            let parsed: URL | null = null;
            try { parsed = new URL(url); } catch { parsed = null; }
            if (!parsed || parsed.protocol !== 'https:' || !(parsed.hostname === 'stripe.com' || parsed.hostname.endsWith('.stripe.com'))) {
                throw new Error(sf('payment.no_secure_address'));
            }
            window.location.assign(parsed.toString());
        } catch (err) {
            setCheckoutError(err instanceof Error && err.message ? err.message : sf('payment.cannot_open_online'));
            // L'état a pu changer entre-temps (déjà payée, annulée) : le relire avant de réessayer.
            void refresh();
            setStartingCheckout(false);
        }
    }, [enabled, orderId, refresh, slug, startingCheckout, token]);

    // Modifier le panier : annule la commande impayée côté serveur (stock libéré)
    // puis rend les articles à restaurer. Échec : la commande reste affichée.
    const cancelToModify = useCallback(async () => {
        if (!orderId || !token || cancelling) return null;
        setCancelling(true);
        setError(null);
        try {
            const response = await fetch(`/api/public/ecommerce/${slug}/orders/${orderId}/cancel`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.cannot_edit_cart'));
            const items = placed?.cartItems || [];
            save(null);
            return items;
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : sf('payment.cannot_edit_cart'));
            void refresh();
            return null;
        } finally {
            setCancelling(false);
        }
    }, [cancelling, orderId, placed?.cartItems, refresh, save, slug, token]);

    return {
        placed,
        cancelToModify,
        cancelling,
        place: save,
        dismiss: () => save(null),
        declare,
        declaring,
        error,
        slug,
        refresh,
        // Aperçu privé : la commande gardée sur l'appareil n'est ni lue ni payée.
        preview: !enabled,
        stripeReturn,
        omReturn,
        trackingLinkOpened,
        startStripeCheckout,
        startingCheckout,
        checkoutError,
    };
}

export type PlacedOrderState = ReturnType<typeof usePlacedOrder>;

const STYLES = {
    theme: {
        title: 'text-sm font-medium',
        option: 'flex w-full items-center gap-3 rounded-[var(--sf-radius)] border bg-[var(--sf-bg)] p-4 text-left text-sm transition',
        optionOn: 'border-[var(--sf-accent)] ring-1 ring-[var(--sf-accent)]',
        optionOff: 'border-[var(--sf-border)] hover:border-[var(--sf-accent)]',
        muted: 'text-[var(--sf-muted)]',
        panel: 'space-y-4 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 text-sm leading-6',
        amount: 'text-3xl font-semibold [font-family:var(--sf-font-heading)]',
        box: 'rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-4',
        number: 'text-2xl font-semibold tracking-wide',
        button: 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--sf-radius-pill)] bg-[var(--sf-accent)] px-6 text-sm font-semibold text-[var(--sf-on-accent)] disabled:opacity-60',
        ghost: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] px-4 text-sm font-semibold',
        link: 'text-sm font-semibold underline underline-offset-4',
        good: 'rounded-[var(--sf-radius)] bg-[var(--sf-accent-soft)] p-4 font-medium',
        error: 'rounded-[var(--sf-radius)] border border-[var(--sf-text)] p-3 text-sm font-medium',
        step: 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sf-text)] text-xs font-semibold text-[var(--sf-bg)]',
    },
    basic: {
        title: 'text-sm font-black text-slate-950',
        option: 'flex w-full items-center gap-3 rounded-xl border bg-white p-4 text-left text-sm transition',
        optionOn: 'border-emerald-500 ring-1 ring-emerald-500',
        optionOff: 'border-slate-200 hover:border-emerald-500',
        muted: 'text-slate-500',
        panel: 'space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm leading-6 text-slate-800',
        amount: 'text-3xl font-black text-slate-950',
        box: 'rounded-xl border border-slate-200 bg-white p-4',
        number: 'text-2xl font-black tracking-wide text-slate-950',
        button: 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-black text-white disabled:opacity-60',
        ghost: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-800',
        link: 'text-sm font-bold text-emerald-700 underline underline-offset-4',
        good: 'rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-900',
        error: 'rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700',
        step: 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white',
    },
};

type Variant = keyof typeof STYLES;

export function PaymentChoice({ options, value, onChange, variant }: {
    options: PaymentOptions;
    value: string | null;
    onChange: (method: string) => void;
    variant: Variant;
}) {
    const s = STYLES[variant];
    // Le paiement en ligne en premier quand la boutique le propose, y compris sans aucun compte Wave ou
    // Orange Money.
    const choices = [
        ...(cardAvailable(options) ? [{
            id: CARD_METHOD,
            wallet: null as string | null,
            label: sf('payment.pay_online_stripe'),
            text: sf('payment.stripe_description'),
        }] : []),
        ...options.wallets.map((wallet) => ({
            id: wallet.id,
            wallet: wallet.label as string | null,
            label: sf('payment.pay_with', { method: wallet.label }),
            text: wallet.has_qr_api
                ? wallet.id === 'wave'
                    ? sf('payment.wave_qr_description')
                    : sf('payment.orange_qr_description')
                : sf('payment.wallet_description'),
        })),
        ...(options.on_delivery ? [{ id: 'on_delivery', wallet: null as string | null, label: sf('payment.pay_on_delivery'), text: sf('payment.pay_on_delivery_description') }] : []),
    ];
    return (
        <div className="space-y-3" role="radiogroup" aria-labelledby="sf-payment-title">
            <p id="sf-payment-title" className={s.title}>{sf('common.payment')} <span aria-hidden="true">*</span></p>
            {choices.map((choice) => {
                const selected = value === choice.id;
                return (
                    <button key={choice.id} type="button" role="radio" aria-checked={selected} onClick={() => onChange(choice.id)} className={`${s.option} ${selected ? s.optionOn : s.optionOff}`}>
                        <span aria-hidden="true" className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-current' : 'border-current opacity-40'}`}>
                            {selected && <span className="h-2.5 w-2.5 rounded-full bg-current" />}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="font-semibold">{choice.label}</span>
                            <span className={s.muted}>{choice.text}</span>
                        </span>
                        {choice.wallet
                            ? <WalletMark id={choice.id} label={choice.wallet} />
                            : choice.id === CARD_METHOD
                                ? <span aria-hidden="true" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-current opacity-70"><CreditCard className="h-5 w-5" /></span>
                                : null}
                    </button>
                );
            })}
            <p className={`text-xs leading-5 ${s.muted}`}>{sf('payment.single_payment')}</p>
        </div>
    );
}

function OrangeMoneyQrSection({
    slug,
    placed,
    amount,
    variant,
    onRefreshOrder,
}: {
    slug: string;
    placed: PlacedOrder;
    amount: string;
    variant: Variant;
    onRefreshOrder: () => Promise<void>;
}) {
    const s = STYLES[variant];
    const [loading, setLoading] = useState(false);
    const [simulating, setSimulating] = useState(false);
    const [qrError, setQrError] = useState<string | null>(null);
    const [intent, setIntent] = useState<{
        payment_ref: string;
        qr_code?: string | null;
        deep_link?: string | null;
        deep_links?: { MAXIT?: string; OM?: string } | null;
        merchant_code?: string;
        status: string;
        environment?: string;
    } | null>(null);

    const generateQr = useCallback(async () => {
        if (!slug || !placed.orderId || !placed.token) return;
        setLoading(true);
        setQrError(null);
        try {
            const response = await fetch(
                `/api/public/ecommerce/${encodeURIComponent(slug)}/orders/${encodeURIComponent(placed.orderId)}/orange-money-qr`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token: placed.token }),
                }
            );
            const data = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.cannot_generate_orange_qr'));
            }
            setIntent(data);
        } catch (err) {
            setQrError(err instanceof Error && err.message ? err.message : sf('payment.cannot_generate_orange_qr'));
        } finally {
            setLoading(false);
        }
    }, [placed.orderId, placed.token, slug]);

    useEffect(() => {
        void generateQr();
    }, [generateQr]);

    useEffect(() => {
        if (!intent || intent.status !== 'pending') return undefined;
        let stopped = false;
        const timer = window.setInterval(async () => {
            try {
                const res = await fetch(
                    `/api/orange-money/payments/${encodeURIComponent(intent.payment_ref)}`,
                    { headers: { 'X-Order-Token': placed.token } }
                );
                if (!res.ok || stopped) return;
                const data = await res.json();
                setIntent(data);
                if (data.status === 'paid') {
                    await onRefreshOrder();
                }
            } catch {
                // Retry next interval
            }
        }, 3000);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [intent?.payment_ref, intent?.status, onRefreshOrder, placed.token]);

    const simulateSandbox = async () => {
        if (!intent || intent.environment !== 'sandbox' || simulating) return;
        setSimulating(true);
        setQrError(null);
        try {
            const res = await fetch(
                `/api/orange-money/sandbox/simulate/${encodeURIComponent(intent.payment_ref)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: 'SUCCESS', token: placed.token }),
                }
            );
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.simulation_failed'));
            }
            if (data?.payment) setIntent(data.payment);
            await onRefreshOrder();
        } catch (err) {
            setQrError(err instanceof Error ? err.message : sf('payment.simulation_failed'));
        } finally {
            setSimulating(false);
        }
    };

    return (
        <div className={s.box}>
            <div className="flex items-center justify-between gap-2">
                <p className={`flex items-center gap-2 font-semibold`}>
                    <WalletMark id="orange_money" label="Orange Money" size={32} />
                    {sf('payment.pay_by_orange_qr', { amount })}
                </p>
                <button type="button" onClick={() => void generateQr()} disabled={loading} className={s.ghost}>
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {sf('common.refresh')}
                </button>
            </div>

            {loading && !intent && (
                <div className="mt-4 flex items-center gap-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{sf('payment.generating_orange_qr')}</span>
                </div>
            )}

            {qrError && <p className={`mt-3 ${s.error}`}>{qrError}</p>}

            {intent && (
                <div className="mt-4 space-y-3">
                    {intent.qr_code && (
                        <div className="flex flex-col items-center gap-2 rounded-xl bg-white p-4">
                            <img
                                src={`data:image/png;base64,${intent.qr_code}`}
                                alt="QR Code Orange Money"
                                className="h-48 w-48 object-contain"
                            />
                            {intent.merchant_code && (
                                <p className="text-xs text-slate-600">
                                    {sf('payment.merchant_code')} <span className="font-mono font-semibold">{intent.merchant_code}</span>
                                </p>
                            )}
                        </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {(intent.deep_links?.MAXIT || intent.deep_link) && (
                            <a
                                href={intent.deep_links?.MAXIT || intent.deep_link || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={s.button}
                            >
                                <QrCode className="h-4 w-4" aria-hidden="true" />
                                {sf('payment.open_max_it')}
                            </a>
                        )}
                        {intent.status === 'expired' && (
                            <button type="button" onClick={() => void generateQr()} className={s.ghost}>
                                {sf('payment.generate_new_qr')}
                            </button>
                        )}
                        {intent.environment === 'sandbox' && intent.status === 'pending' && (
                            <button
                                type="button"
                                onClick={() => void simulateSandbox()}
                                disabled={simulating}
                                className={s.ghost}
                            >
                                {simulating ? sf('payment.simulation_in_progress') : sf('payment.simulate_sandbox')}
                            </button>
                        )}
                    </div>
                    <p className={`text-xs ${s.muted}`}>
                        {intent.status === 'pending'
                            ? sf('payment.waiting_orange_confirmation')
                            : sf('payment.status_label', { status: intent.status })}
                    </p>
                </div>
            )}
        </div>
    );
}

function WaveQrSection({
    slug,
    placed,
    amount,
    variant,
    onRefreshOrder,
}: {
    slug: string;
    placed: PlacedOrder;
    amount: string;
    variant: Variant;
    onRefreshOrder: () => Promise<void>;
}) {
    const s = STYLES[variant];
    const [loading, setLoading] = useState(false);
    const [qrError, setQrError] = useState<string | null>(null);
    const [intent, setIntent] = useState<{
        payment_ref: string;
        amount?: number;
        currency?: string;
        status: string;
        // Contenu du QR code : le lien de paiement Wave (montant pré-rempli), pas une image.
        qr_code?: string | null;
        deep_link?: string | null;
        expires_at?: string | null;
        provider?: string;
    } | null>(null);

    const generateQr = useCallback(async () => {
        if (!slug || !placed.orderId || !placed.token) return;
        setLoading(true);
        setQrError(null);
        try {
            const response = await fetch(
                `/api/public/shop/${encodeURIComponent(slug)}/orders/${encodeURIComponent(placed.orderId)}/wave-qr`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token: placed.token }),
                }
            );
            const data = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(typeof data?.detail === 'string' ? data.detail : sf('payment.cannot_generate_wave_qr'));
            }
            setIntent(data);
        } catch (err) {
            setQrError(err instanceof Error && err.message ? err.message : sf('payment.cannot_generate_wave_qr'));
        } finally {
            setLoading(false);
        }
    }, [placed.orderId, placed.token, slug]);

    useEffect(() => {
        void generateQr();
    }, [generateQr]);

    useEffect(() => {
        if (!intent || intent.status !== 'pending') return undefined;
        let stopped = false;
        const timer = window.setInterval(async () => {
            try {
                const res = await fetch(
                    `/api/wave/payments/${encodeURIComponent(intent.payment_ref)}`,
                    { headers: { 'X-Order-Token': placed.token } }
                );
                if (!res.ok || stopped) return;
                const data = await res.json();
                setIntent(data);
                if (data.status === 'paid') {
                    await onRefreshOrder();
                }
            } catch {
                // Retry next interval
            }
        }, 3000);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [intent?.payment_ref, intent?.status, onRefreshOrder, placed.token]);

    const payLink = intent?.deep_link || intent?.qr_code || null;

    return (
        <div className={s.box}>
            <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-semibold">
                    <WalletMark id="wave" label="Wave" size={32} />
                    {sf('payment.pay_by_wave_qr', { amount })}
                </p>
                <button type="button" onClick={() => void generateQr()} disabled={loading} className={s.ghost}>
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {sf('common.refresh')}
                </button>
            </div>

            {loading && !intent && (
                <div className="mt-4 flex items-center gap-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{sf('payment.generating_wave_qr')}</span>
                </div>
            )}

            {qrError && <p className={`mt-3 ${s.error}`}>{qrError}</p>}

            {intent && (
                <div className="mt-4 space-y-3">
                    {payLink && (
                        <div className="flex flex-col items-center gap-2 rounded-xl bg-white p-4">
                            <QRCodeSVG value={payLink} size={192} />
                            <p className="text-xs text-slate-600">{sf('payment.amount_prefilled_wave')}</p>
                        </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {payLink && intent.status === 'pending' && (
                            <a
                                href={payLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={s.button}
                            >
                                <QrCode className="h-4 w-4" aria-hidden="true" />
                                {sf('payment.open_wave_pay_amount', { amount })}
                            </a>
                        )}
                        {(intent.status === 'expired' || intent.status === 'failed' || intent.status === 'cancelled') && (
                            <button type="button" onClick={() => void generateQr()} className={s.ghost}>
                                {sf('payment.generate_new_qr')}
                            </button>
                        )}
                    </div>
                    <p className={`text-xs ${s.muted}`}>
                        {intent.status === 'pending'
                            ? sf('payment.waiting_wave_confirmation')
                            : intent.status === 'paid'
                                ? sf('payment.wave_confirmed')
                                : intent.status === 'expired'
                                    ? sf('payment.qr_expired')
                                    : sf('payment.status_label', { status: intent.status })}
                        {intent.expires_at && intent.status === 'pending'
                            ? sf('payment.expires_at', { time: new Date(intent.expires_at).toLocaleTimeString(activeLocale(), { hour: '2-digit', minute: '2-digit' }) })
                            : ''}
                    </p>
                </div>
            )}
        </div>
    );
}

function WalletDetails({ wallet, amount, variant }: { wallet: PaymentWallet; amount: string; variant: Variant }) {
    const s = STYLES[variant];
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        if (!wallet.phone) return;
        try {
            await navigator.clipboard.writeText(localPhone(wallet.phone));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2500);
        } catch {
            setCopied(false);
        }
    };
    if (!wallet.phone) return null;
    return (
        <div className={s.box}>
            <p className={`flex items-center gap-3 ${s.muted}`}><WalletMark id={wallet.id} label={wallet.label} size={36} />{sf('payment.shop_number', { method: wallet.label })}</p>
            <p className={s.number}>{displayPhone(wallet.phone)}</p>
            {wallet.name && <p className={s.muted}>{sf('payment.in_name_of', { name: wallet.name })}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void copy()} className={s.ghost}>
                    {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                    <span aria-live="polite">{copied ? sf('payment.number_copied') : sf('payment.copy_number')}</span>
                </button>
                {wallet.link && (
                    <a href={wallet.link} target="_blank" rel="noopener noreferrer" className={s.ghost}>
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        {sf('payment.open_method', { method: wallet.label })}
                    </a>
                )}
            </div>
            <p className={`mt-3 ${s.muted}`}>{sf('payment.amount_to_enter')} <span className="font-semibold">{amount}</span></p>
        </div>
    );
}

export function OrderPaymentPanel({ state, options, variant, format, preview, onRestoreCart }: {
    state: PlacedOrderState;
    options: PaymentOptions | null | undefined;
    variant: Variant;
    format: (amount: number, currency: string) => string;
    // Aperçu privé : aucun paiement ne démarre, même si une commande est gardée sur l'appareil.
    preview?: boolean;
    // Restaure les articles dans le panier après annulation de la commande impayée.
    onRestoreCart?: (items: { key: string; product: unknown; quantity: number }[]) => void;
}) {
    const s = STYLES[variant];
    const { placed } = state;
    const [payNow, setPayNow] = useState<string | null>(null);
    const [confirmModify, setConfirmModify] = useState(false);
    if (!placed) return null;
    const amount = format(placed.amountDue, placed.currency);
    const wallets = options?.wallets || [];
    const isCard = placed.method === CARD_METHOD;
    const chosen = isCard ? null : wallets.find((wallet) => wallet.id === (payNow || placed.method)) || null;
    const cancelled = CLOSED.includes(placed.orderStatus);
    const inPreview = preview ?? state.preview;
    const refundedMinor = typeof placed.refundedAmountMinor === 'number' ? placed.refundedAmountMinor : 0;

    const cardSection = (
        <div className="space-y-3">
            {state.stripeReturn === 'return' ? (
                <div role="status" className={s.good}>
                    <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{sf('payment.confirming')}</p>
                    <p className={`mt-1 font-normal ${s.muted}`}>{sf('payment.stripe_returned')}</p>
                </div>
            ) : state.stripeReturn === 'cancelled' ? (
                <p role="status" className={s.box}>{sf('payment.stripe_abandoned')}</p>
            ) : (
                <p className={s.muted}>{sf('payment.pay_on_stripe', { amount })}</p>
            )}
            <button
                type="button"
                onClick={() => void state.startStripeCheckout()}
                disabled={inPreview || state.startingCheckout}
                className={s.button}
            >
                {state.startingCheckout ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />}
                {inPreview
                    ? sf('payment.disabled_preview')
                    : state.startingCheckout
                        ? sf('payment.opening_secure')
                        : state.stripeReturn === 'return'
                            ? sf('payment.stripe_failed_retry')
                            : state.stripeReturn === 'cancelled'
                                ? sf('payment.retry_pay_online', { amount })
                                : sf('payment.pay_amount_online', { amount })}
            </button>
            {state.checkoutError && <p role="alert" className={s.error}>{state.checkoutError}</p>}
            <p className={`text-xs leading-5 ${s.muted}`}>{sf('payment.stripe_processed')}</p>
        </div>
    );

    return (
        <section className={s.panel} aria-labelledby="sf-placed-title">
            <div>
                <p id="sf-placed-title" className="font-semibold">{isCard && placed.status !== 'paid' && !cancelled ? sf('payment.order_awaiting_payment', { reference: placed.orderNumber }) : sf('payment.order_sent_title', { reference: placed.orderNumber })}</p>
                <p className={s.muted}>{sf('payment.total_including_delivery')}</p>
                <p className={s.amount}>{amount}</p>
            </div>

            {state.omReturn === 'success' && placed.status !== 'paid' ? (
                <p role="status" className={s.box}>{sf('payment.orange_returned')}</p>
            ) : state.omReturn === 'cancelled' ? (
                <p role="status" className={s.box}>{sf('payment.orange_cancelled')}</p>
            ) : null}
            <DenkmaCustomerTracking delivery={placed.delivery} />
            {placed.delivery?.provider !== 'denkma' && (placed.delivery?.tracking_code || placed.delivery?.tracking_url) ? (
                <div role="status" className={s.box}>
                    <p className="font-semibold">{placed.delivery.status === 'available_pickup'
                        ? sf('payment.parcel_at_pickup')
                        : placed.delivery.status === 'delivered'
                            ? sf('payment.parcel_delivered')
                            : placed.delivery.status === 'in_transit'
                                ? sf('payment.parcel_on_way')
                                : sf('payment.order_shipped')}</p>
                    {placed.delivery.tracking_code && <p className={`mt-1 ${s.muted}`}>{sf('payment.tracking_number')} <span className="font-semibold">{placed.delivery.tracking_code}</span></p>}
                    {placed.delivery.status === 'available_pickup' && placed.delivery.parcel_point && (
                        <p className={`mt-1 ${s.muted}`}>{[placed.delivery.parcel_point.name, placed.delivery.parcel_point.street, placed.delivery.parcel_point.postal_code, placed.delivery.parcel_point.city].filter(Boolean).join(' ')}</p>
                    )}
                    {placed.delivery.tracking_url && (
                        <a href={placed.delivery.tracking_url} target="_blank" rel="noopener noreferrer" className={`mt-3 ${s.ghost}`}>
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />{sf('payment.track_parcel')}
                        </a>
                    )}
                    <p className={`mt-2 text-xs ${s.muted}`}>{sf('payment.tracking_email_note')}</p>
                </div>
            ) : null}
            {cancelled ? (
                <p role="status" className={s.error}>{placed.cancellationReason === 'unpaid_expired'
                    ? sf('payment.order_cancelled_unpaid')
                    : sf('payment.order_cancelled_by_shop')}</p>
            ) : placed.status === 'paid' ? (
                <div role="status" className={s.good}>
                    <p><Check className="mr-2 inline h-4 w-4" aria-hidden="true" />{isCard ? sf('payment.online_confirmed_preparing') : sf('payment.confirmed_by_shop_preparing')}</p>
                    {refundedMinor > 0 && (
                        <p className={`mt-1 font-normal ${s.muted}`}>
                            {placed.refundStatus === 'full'
                                ? sf('payment.refunded_full', { amount: format(refundedMinor / 100, placed.currency) })
                                : sf('payment.refunded', { amount: format(refundedMinor / 100, placed.currency) })}
                        </p>
                    )}
                </div>
            ) : isCard ? cardSection : placed.status === 'declared' ? (
                <div role="status" className={s.good}>
                    <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{sf('payment.shop_checking')}</p>
                    <p className={`mt-1 font-normal ${s.muted}`}>{sf('payment.keep_page_open')}</p>
                </div>
            ) : chosen ? (
                <>
                    <ol className="space-y-4">
                        <li className="flex gap-3">
                            <span className={s.step} aria-hidden="true">1</span>
                            <div className="min-w-0 flex-1 space-y-3">
                                <p className="font-semibold">
                                    {(chosen.id === 'orange_money' || chosen.id === 'wave') && chosen.has_qr_api
                                        ? sf('payment.pay_amount_with', { amount, method: chosen.label })
                                        : sf('payment.send_amount_with', { amount, method: chosen.label })}
                                </p>
                                {chosen.id === 'orange_money' && chosen.has_qr_api && (
                                    <OrangeMoneyQrSection
                                        slug={state.slug}
                                        placed={placed}
                                        amount={amount}
                                        variant={variant}
                                        onRefreshOrder={state.refresh}
                                    />
                                )}
                                {chosen.id === 'wave' && chosen.has_qr_api && (
                                    <WaveQrSection
                                        slug={state.slug}
                                        placed={placed}
                                        amount={amount}
                                        variant={variant}
                                        onRefreshOrder={state.refresh}
                                    />
                                )}
                                <WalletDetails wallet={chosen} amount={amount} variant={variant} />
                            </div>
                        </li>
                        {chosen.phone && (
                        <li className="flex gap-3">
                            <span className={s.step} aria-hidden="true">2</span>
                            <div className="min-w-0 flex-1 space-y-3">
                                <p className="font-semibold">{sf('payment.come_back_notify')}</p>
                                <button type="button" onClick={() => void state.declare()} disabled={state.declaring} className={s.button}>
                                    {state.declaring ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                                    {state.declaring ? sf('checkout.sending') : sf('payment.i_paid')}
                                </button>
                            </div>
                        </li>
                        )}
                    </ol>
                    {wallets.length > 1 && (
                        <p className={s.muted}>
                            {sf('payment.other_method_prefix')} {wallets.filter((wallet) => wallet.id !== chosen.id).map((wallet) => (
                                <button key={wallet.id} type="button" onClick={() => setPayNow(wallet.id)} className={s.link}>{sf('payment.pay_with_lower', { method: wallet.label })}</button>
                            ))}
                        </p>
                    )}
                </>
            ) : (
                <div className="space-y-3">
                    <p role="status" className={s.good}>{sf('payment.pay_on_receipt')}</p>
                    {wallets.length > 0 && (
                        <p className={s.muted}>
                            {sf('payment.prefer_pay_now')} {wallets.map((wallet, index) => (
                                <React.Fragment key={wallet.id}>
                                    {index > 0 && sf('payment.or_word')}
                                    <button type="button" onClick={() => setPayNow(wallet.id)} className={s.link}>{sf('payment.with_method', { method: wallet.label })}</button>
                                </React.Fragment>
                            ))}
                        </p>
                    )}
                </div>
            )}

            {!cancelled && placed.status === 'awaiting' && placed.reservationExpiresAt && (
                <p role="status" className={s.box}>
                    {sf('payment.reserved_until', { date: new Date(placed.reservationExpiresAt).toLocaleString(activeLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })}
                </p>
            )}
            {!cancelled && placed.status === 'awaiting' && !inPreview && onRestoreCart && (
                confirmModify ? (
                    <div className={s.box}>
                        <p>{sf('payment.edit_cart_cancels')}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" disabled={state.cancelling} onClick={() => { void state.cancelToModify().then((items) => { if (items) onRestoreCart(items); }); }} className={s.ghost}>
                                {state.cancelling ? sf('payment.cancelling') : sf('payment.yes_edit_cart')}
                            </button>
                            <button type="button" onClick={() => setConfirmModify(false)} className={s.link}>{sf('payment.keep_order')}</button>
                        </div>
                    </div>
                ) : (
                    <button type="button" onClick={() => setConfirmModify(true)} className={s.link}>{sf('payment.edit_cart')}</button>
                )
            )}
            {state.error && <p role="alert" className={s.error}>{state.error}</p>}
            {/* Tant qu'un paiement est attendu, la page reste : le client doit pouvoir y revenir. */}
            {(placed.status === 'paid' || cancelled || (!isCard && !chosen)) && <button type="button" onClick={state.dismiss} className={s.link}>{sf('common.close')}</button>}
        </section>
    );
}
