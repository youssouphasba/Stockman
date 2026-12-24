'use client';

// Achat de domaine sans friction : reprise auto depuis la landing, recherche en
// direct, récapitulatif titulaire 1-clic, suivi temps réel en 4 étapes.
import React, { useCallback, useEffect, useState } from 'react';
import { ecommerce as ecommerceApi, type DomainOwnerContact, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';
import { getActiveLocale } from '../services/i18n';
import { useTranslation } from 'react-i18next';
import { COUNTRIES } from '../data/countries';

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'GNF', 'JPY', 'KRW', 'RWF', 'UGX', 'VND', 'MGA', 'BIF', 'DJF', 'KMF', 'PYG', 'VUV']);

const formatDomainMoney = (value: number | null | undefined, currency?: string | null) => {
    if (value == null) return '—';
    const cur = (currency || 'EUR').toUpperCase();
    const locale = getActiveLocale();
    if (cur === 'XOF' || cur === 'XAF') {
        return `${Math.round(value).toLocaleString(locale)} FCFA`;
    }
    try {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: cur,
            maximumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(cur) ? 0 : 2,
        }).format(value);
    } catch {
        return `${ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(value).toLocaleString(locale) : value.toFixed(2)} ${cur}`;
    }
};

const ORDER_STATUS_META: Record<string, { labelKey: string; tone: string; step: number }> = {
    pending_payment: { labelKey: 'purchase_status_pending_payment', tone: 'text-amber-300 bg-amber-500/15 border-amber-500/30', step: 1 },
    registering: { labelKey: 'purchase_status_registering', tone: 'text-sky-300 bg-sky-500/15 border-sky-500/30', step: 2 },
    registered: { labelKey: 'purchase_status_registered', tone: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30', step: 4 },
    validation_pending: { labelKey: 'purchase_status_validation_pending', tone: 'text-amber-300 bg-amber-500/15 border-amber-500/30', step: 2 },
    validation_rejected: { labelKey: 'purchase_status_validation_rejected', tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30', step: 0 },
    refunded: { labelKey: 'purchase_status_refunded', tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30', step: 0 },
    payment_failed: { labelKey: 'purchase_status_payment_failed', tone: 'text-slate-300 bg-white/10 border-white/15', step: 0 },
};

const REQUIRED_CONTACT_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'address1', 'zipCode', 'city', 'country'] as const;

export default function DomainPurchasePanel({ onNotice, ordersOnly = false }: {
    onNotice: (tone: 'success' | 'error', message: string) => void;
    ordersOnly?: boolean;
}) {
    const { t } = useTranslation();
    const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
    const [name, setName] = useState('');
    const [results, setResults] = useState<DomainPurchaseResult[]>([]);
    const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
    const [cgv, setCgv] = useState('');
    const [busy, setBusy] = useState(false);
    const [pendingDomain, setPendingDomain] = useState<string | null>(null);
    const [editingContact, setEditingContact] = useState(false);
    const [contact, setContact] = useState<DomainOwnerContact>({
        firstName: '', lastName: '', bodyName: '', email: '', phone: '', address1: '', zipCode: '', city: '', country: '',
    });

    const isContactComplete = REQUIRED_CONTACT_FIELDS.every((f) => String(contact[f] || '').trim().length > 0);

    const runSearch = useCallback(async (query: string) => {
        const trimmed = query.trim();
        if (!trimmed) return;
        setBusy(true);
        try {
            const data = await ecommerceApi.searchDomainPurchase(trimmed);
            setResults(data.results);
            if (!data.results.length) onNotice('error', t('ecommerce_domain.purchase_not_open'));
        } catch (error: any) {
            onNotice('error', error?.message || t('ecommerce_domain.purchase_search_failed'));
        } finally { setBusy(false); }
    }, [onNotice, t]);

    useEffect(() => {
        let pendingFromLanding = '';
        if (typeof window !== 'undefined') {
            try {
                const rawPending = (sessionStorage.getItem('stockman_pending_domain') || '').trim();
                if (rawPending) {
                    sessionStorage.removeItem('stockman_pending_domain');
                    if (!rawPending.toLowerCase().endsWith('.stockman.pro')) {
                        pendingFromLanding = rawPending;
                        setName(rawPending);
                    }
                }
            } catch {
                // Ignore storage errors
            }
        }
        ecommerceApi.domainPurchaseStatus().then((data) => {
            setStatus(data);
            if (data.default_contact) {
                setContact((prev) => ({ ...prev, ...data.default_contact, country: data.default_contact?.country || data.country || prev.country }));
            }
            if (pendingFromLanding && data.enabled) {
                void runSearch(pendingFromLanding);
            }
        }).catch(() => setStatus(null));
        ecommerceApi.domainPurchaseOrders().then((data) => { setOrders(data.orders); setCgv(data.cgv_clause); }).catch(() => undefined);
    }, [runSearch]);

    // Rafraîchissement automatique tant qu'une commande est en cours de paiement ou d'enregistrement Netim.
    const hasInFlightOrder = orders.some((o) => o.status === 'pending_payment' || o.status === 'registering');
    useEffect(() => {
        if (!hasInFlightOrder) return undefined;
        const timer = window.setInterval(() => {
            ecommerceApi.domainPurchaseOrders()
                .then((data) => setOrders(data.orders))
                .catch(() => undefined);
        }, 4000);
        return () => window.clearInterval(timer);
    }, [hasInFlightOrder]);

    async function search(event: React.FormEvent) {
        event.preventDefault();
        if (!name.trim() || busy) return;
        await runSearch(name);
    }

    async function buy(domain: string, validationRequired?: boolean) {
        if (busy) return;
        if (!validationRequired && pendingDomain !== domain) {
            setPendingDomain(domain);
            setEditingContact(!isContactComplete);
            return;
        }
        if (!validationRequired && !isContactComplete) {
            setEditingContact(true);
            onNotice('error', t('ecommerce_domain.purchase_contact_complete'));
            return;
        }
        setBusy(true);
        try {
            const order = await ecommerceApi.purchaseDomain(domain, validationRequired ? undefined : contact);
            if (order.checkout_url) {
                window.location.href = order.checkout_url;
                return;
            }
            setPendingDomain(null);
            onNotice('success', order.message || t('ecommerce_domain.purchase_validation_sent'));
            const data = await ecommerceApi.domainPurchaseOrders();
            setOrders(data.orders);
        } catch (error: any) {
            onNotice('error', error?.message || t('ecommerce_domain.purchase_failed'));
        } finally { setBusy(false); }
    }

    if (ordersOnly && orders.length === 0) return null;

    return (
        <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            {!ordersOnly && (
                <>
                    <p className="text-sm font-black text-white">{t('ecommerce_domain.purchase_title')}</p>
                    {!status?.enabled ? (
                        <p className="mt-1 text-xs leading-5 text-slate-400">{t('ecommerce_domain.purchase_soon')}</p>
                    ) : (
                        <>
                            <p className="mt-1 text-xs leading-5 text-slate-400">{t('ecommerce_domain.purchase_help')}</p>
                            <form onSubmit={(event) => void search(event)} className="mt-3 flex flex-col gap-3 sm:flex-row">
                                <input value={name} onChange={(event) => setName(event.target.value)}
                                    placeholder="maboutique" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                                    aria-label={t('ecommerce_domain.purchase_name')}
                                    className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
                                <button type="submit" disabled={busy || !name.trim()}
                                    className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-primary px-5 text-sm font-black text-white disabled:opacity-50">
                                    {busy ? t('ecommerce_domain.purchase_searching') : t('ecommerce_domain.purchase_search')}
                                </button>
                            </form>
                            <div className="mt-3 space-y-2">
                                {results.map((result) => (
                                    <div key={result.domain}
                                        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 border-l-4 bg-slate-950/60 p-3 ${result.available ? 'border-l-emerald-500' : 'border-l-rose-500/80 opacity-80'}`}>
                                        <div>
                                            <p className="text-sm font-black text-white">{result.domain}</p>
                                            {result.available && result.quote ? (
                                                <p className="mt-1 text-xs leading-5 text-slate-400">
                                                    {t('ecommerce_domain.purchase_price', {
                                                        cost: formatDomainMoney(result.quote.registrar_cost, result.quote.currency),
                                                        fee: formatDomainMoney(result.quote.service_fee, result.quote.currency),
                                                        total: formatDomainMoney(result.quote.total, result.quote.currency),
                                                        renewal: formatDomainMoney(result.quote.renewal_total, result.quote.currency),
                                                    })}
                                                    {result.validation_required && <>{t('ecommerce_domain.purchase_validation_note')}</>}
                                                </p>
                                            ) : result.available && result.price_unknown ? (
                                                <p className="mt-1 text-xs text-slate-400">{t('ecommerce_domain.purchase_price_unknown')}</p>
                                            ) : (
                                                <p className="mt-1 text-xs text-rose-300">{t('ecommerce_domain.purchase_taken')}</p>
                                            )}
                                        </div>
                                        {result.available && (
                                            <button type="button" disabled={busy} onClick={() => void buy(result.domain, result.validation_required)}
                                                className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-xs font-black text-white disabled:opacity-50">
                                                {result.validation_required ? t('ecommerce_domain.purchase_request_validation') : pendingDomain === result.domain ? t('ecommerce_domain.purchase_confirm_below') : t('ecommerce_domain.purchase_buy')}
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {status?.payment_methods?.some((m) => m.checkout_ready) && (
                                <p className="mt-2 text-xs text-slate-400">
                                    {t('ecommerce_domain.purchase_payment_methods', {
                                        methods: status.payment_methods.filter((m) => m.checkout_ready)
                                            .map((m) => m.id === 'card' ? t('ecommerce_domain.purchase_method_card') : m.id === 'wave' ? 'Wave' : 'Orange Money')
                                            .join(', '),
                                    })}
                                </p>
                            )}
                            {pendingDomain && (
                                <div className="mt-3 space-y-3 rounded-2xl border border-primary/30 bg-slate-950/70 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-xs font-black text-white">{t('ecommerce_domain.purchase_contact_title', { domain: pendingDomain })}</p>
                                        <div className="flex items-center gap-3">
                                            {isContactComplete && !editingContact && (
                                                <button type="button" onClick={() => setEditingContact(true)} className="text-xs font-bold text-primary hover:underline">{t('ecommerce_domain.purchase_modify')}</button>
                                            )}
                                            <button type="button" onClick={() => setPendingDomain(null)} className="text-xs font-bold text-slate-400 hover:text-white">{t('ecommerce_domain.purchase_cancel')}</button>
                                        </div>
                                    </div>
                                    {isContactComplete && !editingContact ? (
                                        <p className="text-xs text-slate-300">
                                            {contact.firstName} {contact.lastName}{contact.bodyName ? ` (${contact.bodyName})` : ''} · {contact.email} · {contact.phone} · {contact.address1}, {contact.zipCode} {contact.city}
                                        </p>
                                    ) : (
                                        <>
                                            <p className="text-[11px] text-slate-400">{t('ecommerce_domain.purchase_contact_help')}</p>
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                <input value={contact.firstName} onChange={(e) => setContact({ ...contact, firstName: e.target.value })} placeholder={t('ecommerce_domain.purchase_first_name')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.lastName} onChange={(e) => setContact({ ...contact, lastName: e.target.value })} placeholder={t('ecommerce_domain.purchase_last_name')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.bodyName || ''} onChange={(e) => setContact({ ...contact, bodyName: e.target.value })} placeholder={t('ecommerce_domain.purchase_company_optional')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder={t('ecommerce_domain.purchase_email')} type="email" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder={t('ecommerce_domain.purchase_phone')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.address1} onChange={(e) => setContact({ ...contact, address1: e.target.value })} placeholder={t('ecommerce_domain.purchase_address')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.zipCode} onChange={(e) => setContact({ ...contact, zipCode: e.target.value })} placeholder={t('ecommerce_domain.purchase_postal_code')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} placeholder={t('ecommerce_domain.purchase_city')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <select value={contact.country || ''} onChange={(e) => setContact({ ...contact, country: e.target.value })}
                                                    aria-label={t('ecommerce_domain.purchase_country')}
                                                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-primary/50">
                                                    <option value="">{t('ecommerce_domain.purchase_country')}</option>
                                                    {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.code} · {c.dialCode})</option>)}
                                                </select>
                                            </div>
                                        </>
                                    )}
                                    <button type="button" disabled={busy} onClick={() => void buy(pendingDomain, false)}
                                        className="inline-flex min-h-10 items-center rounded-xl bg-primary px-5 text-xs font-black text-white disabled:opacity-50">
                                        {busy ? t('ecommerce_domain.purchase_opening_payment') : t('ecommerce_domain.purchase_pay_register', { domain: pendingDomain })}
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </>
            )}
            {orders.length > 0 && (
                <div className={ordersOnly ? 'space-y-2' : 'mt-4 space-y-2'}>
                    <p className="text-sm font-black text-white">{t('ecommerce_domain.purchase_orders_title')}</p>
                    {orders.map((order) => {
                        const meta = ORDER_STATUS_META[order.status] || { labelKey: '', tone: 'text-slate-300 bg-white/10 border-white/15', step: 0 };
                        return (
                            <div key={order.order_id} className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-xs leading-5 text-slate-300">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-black text-white">{order.domain}</span>
                                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.tone}`}>
                                            {meta.labelKey ? t(`ecommerce_domain.${meta.labelKey}`) : order.status}
                                        </span>
                                    </div>
                                    {order.status === 'registered' && (
                                        <a href={`https://${order.domain}`} target="_blank" rel="noopener noreferrer"
                                            className="font-bold text-primary hover:underline">
                                            {t('ecommerce_domain.purchase_open_site')} →
                                        </a>
                                    )}
                                </div>
                                {meta.step > 0 && meta.step < 4 && (
                                    <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                                        <span className={meta.step >= 1 ? 'font-bold text-emerald-400' : ''}>1. {t('ecommerce_domain.purchase_step_payment')}</span>
                                        <span>→</span>
                                        <span className={meta.step >= 2 ? 'font-bold text-sky-400' : ''}>2. {t('ecommerce_domain.purchase_step_registration')}</span>
                                        <span>→</span>
                                        <span className={meta.step >= 3 ? 'font-bold text-sky-400' : ''}>3. {t('ecommerce_domain.purchase_step_dns_https')}</span>
                                        <span>→</span>
                                        <span>4. {t('ecommerce_domain.purchase_step_online')}</span>
                                    </div>
                                )}
                                <p className="mt-1 text-slate-400">
                                    {order.expires_at && <>{t('ecommerce_domain.purchase_expires_on', { date: new Date(order.expires_at).toLocaleDateString(getActiveLocale()) })}</>}
                                    {!!order.reminders_due?.length && <> · {t('ecommerce_domain.purchase_renewal_due')}</>}
                                    {order.invoice?.number && <> · {t('ecommerce_domain.purchase_invoice', { number: order.invoice.number, total: formatDomainMoney(order.invoice.total, order.quote?.currency) })}</>}
                                </p>
                            </div>
                        );
                    })}
                </div>
            )}
            {cgv && <p className="mt-3 text-[11px] leading-4 text-slate-400">{cgv}</p>}
        </div>
    );
}
