'use client';

// Marketing de la boutique : pixels du commerçant seulement, chargés après
// consentement par finalité. Aucun pixel Stockman, aucun script libre.
// Refuser est aussi facile qu'accepter, et le choix est mémorisé par boutique.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StorefrontPayload } from './types';

export type MarketingPixel = { channel: 'meta' | 'google' | 'tiktok' | 'snap'; id: string };
export type Consent = { measurement: boolean; advertising: boolean };
export type CommerceEvent = {
    type: 'site_view' | 'product_view' | 'add_to_cart' | 'checkout_started' | 'purchase';
    productId?: string | null;
    variantId?: string | null;
    quantity?: number;
    value?: number;
    orderId?: string;
};

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;

function randomId(prefix: string) {
    const bytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
    return `${prefix}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function sessionIdFor(slug: string): string {
    try {
        const key = `stockman-shop-session-${slug}`;
        const existing = window.sessionStorage.getItem(key);
        if (existing) return existing;
        const created = randomId('sess');
        window.sessionStorage.setItem(key, created);
        return created;
    } catch {
        return randomId('sess');
    }
}

export function captureAttribution(slug: string): Record<string, string | null> {
    const key = `stockman-shop-attribution-${slug}`;
    try {
        const params = new URLSearchParams(window.location.search);
        const fromUrl: Record<string, string | null> = {};
        let hasUtm = false;
        UTM_KEYS.forEach((utm) => {
            fromUrl[utm] = params.get(utm);
            if (params.get(utm)) hasUtm = true;
        });
        if (hasUtm) {
            const value = { ...fromUrl, referrer: document.referrer || null };
            window.sessionStorage.setItem(key, JSON.stringify(value));
            return value;
        }
        const stored = window.sessionStorage.getItem(key);
        if (stored) return JSON.parse(stored);
        const value = { ...fromUrl, referrer: document.referrer || null };
        window.sessionStorage.setItem(key, JSON.stringify(value));
        return value;
    } catch {
        return { referrer: typeof document !== 'undefined' ? document.referrer || null : null };
    }
}

export function orderAttribution(slug: string) {
    return { attribution: captureAttribution(slug), session_id: sessionIdFor(slug) };
}

export function trackCommerce(slug: string, event: CommerceEvent) {
    if (typeof window === 'undefined' || !slug) return;
    window.dispatchEvent(new CustomEvent('stockman-marketing', { detail: { slug, event } }));
}

function pixelPurpose(pixel: MarketingPixel): keyof Consent {
    // GA4 mesure l'audience ; Google Ads, Meta, TikTok et Snap servent la publicité.
    return pixel.channel === 'google' && pixel.id.startsWith('G-') ? 'measurement' : 'advertising';
}

const loaded = new Set<string>();

function loadScript(src: string) {
    if (loaded.has(src)) return;
    loaded.add(src);
    const script = document.createElement('script');
    script.async = true;
    script.src = src;
    document.head.appendChild(script);
}

function initPixel(pixel: MarketingPixel) {
    const w = window as any;
    const key = `${pixel.channel}:${pixel.id}`;
    if (loaded.has(key)) return;
    loaded.add(key);
    if (pixel.channel === 'meta') {
        w.fbq = w.fbq || function (...args: unknown[]) { (w.fbq.queue = w.fbq.queue || []).push(args); };
        loadScript('https://connect.facebook.net/en_US/fbevents.js');
        w.fbq('init', pixel.id);
    } else if (pixel.channel === 'google') {
        w.dataLayer = w.dataLayer || [];
        w.gtag = w.gtag || function (...args: unknown[]) { w.dataLayer.push(args); };
        loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(pixel.id)}`);
        w.gtag('js', new Date());
        w.gtag('config', pixel.id, { send_page_view: false });
    } else if (pixel.channel === 'tiktok') {
        w.ttq = w.ttq || [];
        loadScript(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(pixel.id)}&lib=ttq`);
        if (typeof w.ttq.load === 'function') w.ttq.load(pixel.id);
    } else if (pixel.channel === 'snap') {
        w.snaptr = w.snaptr || function (...args: unknown[]) { (w.snaptr.queue = w.snaptr.queue || []).push(args); };
        loadScript('https://sc-static.net/scevent.min.js');
        w.snaptr('init', pixel.id);
    }
}

const META_EVENTS: Record<CommerceEvent['type'], string> = {
    site_view: 'PageView', product_view: 'ViewContent', add_to_cart: 'AddToCart',
    checkout_started: 'InitiateCheckout', purchase: 'Purchase',
};
const GOOGLE_EVENTS: Record<CommerceEvent['type'], string> = {
    site_view: 'page_view', product_view: 'view_item', add_to_cart: 'add_to_cart',
    checkout_started: 'begin_checkout', purchase: 'purchase',
};
const TIKTOK_EVENTS: Record<CommerceEvent['type'], string> = {
    site_view: 'PageView', product_view: 'ViewContent', add_to_cart: 'AddToCart',
    checkout_started: 'InitiateCheckout', purchase: 'CompletePayment',
};
const SNAP_EVENTS: Record<CommerceEvent['type'], string> = {
    site_view: 'PAGE_VIEW', product_view: 'VIEW_CONTENT', add_to_cart: 'ADD_CART',
    checkout_started: 'START_CHECKOUT', purchase: 'PURCHASE',
};

function sendPixelEvent(pixel: MarketingPixel, event: CommerceEvent, eventId: string, currency: string) {
    const w = window as any;
    const contents = event.productId
        ? [{ id: event.productId, quantity: event.quantity || 1, item_price: event.value }]
        : undefined;
    try {
        if (pixel.channel === 'meta' && w.fbq) {
            w.fbq('track', META_EVENTS[event.type], {
                content_ids: event.productId ? [event.productId] : undefined,
                content_type: 'product', contents,
                value: event.value, currency, num_items: event.quantity,
            }, { eventID: eventId });
        } else if (pixel.channel === 'google' && w.gtag) {
            w.gtag('event', GOOGLE_EVENTS[event.type], {
                send_to: pixel.id, event_id: eventId, transaction_id: event.orderId || eventId,
                value: event.value, currency,
                items: event.productId ? [{ item_id: event.productId, quantity: event.quantity || 1, price: event.value }] : undefined,
            });
        } else if (pixel.channel === 'tiktok' && w.ttq && typeof w.ttq.track === 'function') {
            w.ttq.track(TIKTOK_EVENTS[event.type], {
                contents: contents?.map((item) => ({ content_id: item.id, quantity: item.quantity, price: item.item_price })),
                value: event.value, currency,
            }, { event_id: eventId });
        } else if (pixel.channel === 'snap' && w.snaptr) {
            w.snaptr('track', SNAP_EVENTS[event.type], {
                item_ids: event.productId ? [event.productId] : undefined,
                price: event.value, currency, client_dedup_id: eventId,
                transaction_id: event.orderId || eventId,
            });
        }
    } catch {
        // Un pixel du commerçant en échec ne bloque jamais la boutique.
    }
}

export default function StorefrontMarketing({ payload, preview }: {
    payload: StorefrontPayload | null;
    preview: boolean;
}) {
    const slug = payload?.site.slug || '';
    const pixels = useMemo<MarketingPixel[]>(() => (payload?.site.marketing?.pixels || []) as MarketingPixel[], [payload?.site.marketing?.pixels]);
    const currency = payload?.site.currency || 'XOF';
    const [consent, setConsent] = useState<Consent | null>(null);
    const [customizing, setCustomizing] = useState(false);
    const [draft, setDraft] = useState<Consent>({ measurement: false, advertising: false });
    const consentRef = useRef<Consent | null>(null);
    const sent = useRef(new Set<string>());
    const pageViewSent = useRef(false);

    const dispatch = useCallback((event: CommerceEvent) => {
        if (preview || !slug) return;
        const eventId = event.orderId ? `purchase_${event.orderId}` : randomId('evt');
        if (sent.current.has(eventId)) return;
        sent.current.add(eventId);
        // Suivi interne du commerçant (visites, panier, commande) : toujours
        // compté, sans identifiant publicitaire. Les pixels ci-dessous, eux,
        // n'envoient rien sans le consentement de leur finalité.
        if (event.type !== 'purchase') {
            fetch(`/api/public/ecommerce/${slug}/events`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    event_type: event.type, product_id: event.productId || null,
                    variant_id: event.variantId || null, quantity: event.quantity || null,
                    value: event.value ?? null, client_event_id: eventId,
                    session_id: sessionIdFor(slug), attribution: captureAttribution(slug),
                }),
            }).catch(() => null);
        }
        const current = consentRef.current;
        if (!current) return;
        pixels.filter((pixel) => current[pixelPurpose(pixel)])
            .forEach((pixel) => sendPixelEvent(pixel, event, eventId, currency));
    }, [currency, pixels, preview, slug]);

    // Choix mémorisé, sinon bandeau. Aucun script avant le choix.
    useEffect(() => {
        if (!slug || preview) return;
        try {
            const stored = window.localStorage.getItem(`stockman-shop-consent-${slug}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                const value = { measurement: Boolean(parsed.measurement), advertising: Boolean(parsed.advertising) };
                consentRef.current = value;
                setConsent(value);
            }
        } catch { /* stockage indisponible : le bandeau s'affiche */ }
    }, [preview, slug]);

    useEffect(() => {
        if (!consent) return;
        pixels.filter((pixel) => consent[pixelPurpose(pixel)]).forEach(initPixel);
        if (!pageViewSent.current) {
            pageViewSent.current = true;
            const eventId = randomId('evt');
            pixels.filter((pixel) => consent[pixelPurpose(pixel)])
                .forEach((pixel) => sendPixelEvent(pixel, { type: 'site_view' }, eventId, currency));
        }
    }, [consent, currency, pixels]);

    // Visite interne comptée une fois, consentement ou non (sans pixel).
    useEffect(() => {
        if (!payload || preview || pageViewSent.current && consentRef.current) return;
        if (!slug) return;
        const key = `site_view:${slug}`;
        if (sent.current.has(key)) return;
        sent.current.add(key);
        fetch(`/api/public/ecommerce/${slug}/events`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                event_type: 'site_view', client_event_id: randomId('evt'),
                session_id: sessionIdFor(slug), attribution: captureAttribution(slug),
            }),
        }).catch(() => null);
        // Reprise de panier depuis un lien signé de relance.
        const params = new URLSearchParams(window.location.search);
        const cartId = params.get('panier');
        const token = params.get('jeton');
        if (cartId && token) {
            fetch(`/api/public/ecommerce/${slug}/abandoned-cart/${encodeURIComponent(cartId)}?token=${encodeURIComponent(token)}`)
                .then((response) => (response.ok ? response.json() : null))
                .then((data) => {
                    if (!data?.items?.length) return;
                    const stored: Record<string, number> = {};
                    data.items.forEach((item: any) => {
                        stored[item.variant_id ? `${item.product_id}::${item.variant_id}` : item.product_id] = item.quantity;
                    });
                    window.localStorage.setItem(`stockman-shop-cart-${slug}`, JSON.stringify(stored));
                    window.location.reload();
                })
                .catch(() => null);
        }
    }, [payload, preview, slug]);

    useEffect(() => {
        const handler = (raw: Event) => {
            const detail = (raw as CustomEvent).detail;
            if (detail?.slug === slug && detail.event) dispatch(detail.event);
        };
        window.addEventListener('stockman-marketing', handler);
        return () => window.removeEventListener('stockman-marketing', handler);
    }, [dispatch, slug]);

    if (preview || !payload || pixels.length === 0 || consent) return null;

    const choose = (value: Consent) => {
        consentRef.current = value;
        setConsent(value);
        try {
            window.localStorage.setItem(`stockman-shop-consent-${slug}`,
                JSON.stringify({ ...value, at: new Date().toISOString() }));
        } catch { /* le choix vaut pour cette visite */ }
    };
    const buttonClass = 'min-h-11 flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-100';
    return (
        <div role="dialog" aria-label="Choix des traceurs" className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:inset-x-6">
            <p className="text-sm font-bold text-slate-950">Votre choix pour les traceurs de cette boutique</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">
                Cette boutique peut mesurer ses visites et ses publicités avec ses propres outils
                (Meta, Google, TikTok ou Snapchat selon ses réglages). Rien n&apos;est chargé sans votre accord,
                et refuser ne change rien à vos achats.
            </p>
            {customizing && (
                <div className="mt-3 space-y-2 text-sm text-slate-700">
                    <label className="flex items-start gap-2">
                        <input type="checkbox" checked={draft.measurement}
                            onChange={(event) => setDraft({ ...draft, measurement: event.target.checked })} className="mt-1" />
                        Mesure d&apos;audience (visites et produits consultés, Google Analytics)
                    </label>
                    <label className="flex items-start gap-2">
                        <input type="checkbox" checked={draft.advertising}
                            onChange={(event) => setDraft({ ...draft, advertising: event.target.checked })} className="mt-1" />
                        Publicité (mesurer les campagnes Meta, Google Ads, TikTok et Snapchat de la boutique)
                    </label>
                </div>
            )}
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button type="button" className={buttonClass} onClick={() => choose({ measurement: false, advertising: false })}>Tout refuser</button>
                {customizing ? (
                    <button type="button" className={buttonClass} onClick={() => choose(draft)}>Enregistrer mes choix</button>
                ) : (
                    <button type="button" className={buttonClass} onClick={() => setCustomizing(true)}>Personnaliser</button>
                )}
                <button type="button" className={buttonClass} onClick={() => choose({ measurement: true, advertising: true })}>Tout accepter</button>
            </div>
        </div>
    );
}

export function AbandonedConsent({ slug, enabled, items, name, email, phone, variant = 'basic' }: {
    slug: string;
    enabled: boolean;
    items: { product_id: string; variant_id?: string | null; quantity: number }[];
    name: string;
    email: string;
    phone: string;
    variant?: 'basic' | 'theme';
}) {
    const [consentEmail, setConsentEmail] = useState(false);
    const [consentWhatsapp, setConsentWhatsapp] = useState(false);
    const itemsKey = JSON.stringify(items);
    useEffect(() => {
        if (!enabled || (!consentEmail && !consentWhatsapp) || items.length === 0) return undefined;
        if ((consentEmail && !email.trim()) && (consentWhatsapp && !phone.trim())) return undefined;
        const timer = window.setTimeout(() => {
            fetch(`/api/public/ecommerce/${slug}/abandoned-cart`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    session_id: sessionIdFor(slug), items: JSON.parse(itemsKey),
                    customer_name: name.trim() || null,
                    customer_email: email.trim() || null, customer_phone: phone.trim() || null,
                    consent_email: consentEmail, consent_whatsapp: consentWhatsapp,
                    attribution: captureAttribution(slug),
                }),
            }).catch(() => null);
        }, 800);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consentEmail, consentWhatsapp, email, enabled, itemsKey, name, phone, slug]);
    if (!enabled) return null;
    const textClass = variant === 'theme' ? 'text-sm text-[var(--sf-muted)]' : 'text-sm text-slate-600';
    return (
        <fieldset className="space-y-2">
            <legend className={textClass}>Si je ne termine pas ma commande, la boutique peut me rappeler mon panier :</legend>
            <label className={`flex items-start gap-2 ${textClass}`}>
                <input type="checkbox" checked={consentEmail} onChange={(event) => setConsentEmail(event.target.checked)} className="mt-1" />
                par e-mail (désinscription en un clic dans chaque message)
            </label>
            <label className={`flex items-start gap-2 ${textClass}`}>
                <input type="checkbox" checked={consentWhatsapp} onChange={(event) => setConsentWhatsapp(event.target.checked)} className="mt-1" />
                par WhatsApp (répondez STOP pour arrêter)
            </label>
        </fieldset>
    );
}
