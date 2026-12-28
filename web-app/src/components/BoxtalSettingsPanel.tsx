'use client';

// Livraison Boxtal de la boutique : pas d'OAuth chez Boxtal, la connexion est guidée pas à pas
// (compte gratuit, paiement différé par prélèvement obligatoire pour l'API, application API v3,
// clés collées ici). Les frais de transport sont prélevés sur le compte Boxtal du commerçant.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ExternalLink, Loader2, Package, Plus, Search, Trash2 } from 'lucide-react';
import { ecommerce as ecommerceApi, type BoxtalContentCategory, type BoxtalEnvironment, type BoxtalStatus } from '../services/api';
import {
    boxtalDraftFromStatus,
    boxtalFormatEuro,
    boxtalFormatKg,
    boxtalGridBeyondNotes,
    boxtalGridWarnings,
    boxtalRateGridCell,
    BOXTAL_RATE_GRID_COLUMNS_KG,
    boxtalSettingsPayload,
    boxtalSettingsView,
    filterBoxtalCategories,
    groupBoxtalOffersForSettings,
    toggleBoxtalOffer,
    validateBoxtalSettings,
    type BoxtalMode,
    type BoxtalOfferCatalogItem,
    type BoxtalSettingsDraft,
} from '../lib/boxtalShipping';
import { useFeedback } from './ui/Feedback';
import Field, { inputClass } from './ui/Field';

export default function BoxtalSettingsPanel({ canEdit, readOnlyMessage, onNotice, onStatusChange }: {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
    onStatusChange?: (status: BoxtalStatus | null) => void;
}) {
    const { t, i18n } = useTranslation();
    const { confirm: confirmDialog } = useFeedback();
    const [status, setStatus] = useState<BoxtalStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [accessKey, setAccessKey] = useState('');
    const [secretKey, setSecretKey] = useState('');
    const [environment, setEnvironment] = useState<BoxtalEnvironment>('production');
    const [draft, setDraft] = useState<BoxtalSettingsDraft | null>(null);
    const [categories, setCategories] = useState<BoxtalContentCategory[] | null>(null);
    const [categoriesError, setCategoriesError] = useState(false);
    const [showMissing, setShowMissing] = useState(false);
    // Écran court : sections repliées, seule la première incomplète s'ouvre.
    const [openSection, setOpenSection] = useState<string | null>(null);
    const [categoryQuery, setCategoryQuery] = useState('');
    const [showLocked, setShowLocked] = useState<Record<string, boolean>>({});
    const [showAllCosts, setShowAllCosts] = useState(false);
    const mountedRef = useRef(true);
    const draftReadyRef = useRef(false);
    const onStatusChangeRef = useRef(onStatusChange);
    onStatusChangeRef.current = onStatusChange;
    // Pilote sandbox : interrupteur global fermé, mais boutique test autorisée à se
    // connecter en test uniquement (aucune étiquette réelle).
    const sandboxPilot = Boolean(status?.sandbox_pilot) && status?.platform_enabled === false;

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const applyStatus = useCallback((next: BoxtalStatus, resetDraft: boolean) => {
        if (!mountedRef.current) return;
        setStatus(next);
        setLoadError(false);
        onStatusChangeRef.current?.(next);
        if (resetDraft || !draftReadyRef.current) {
            setDraft(boxtalDraftFromStatus(next));
            draftReadyRef.current = true;
        }
    }, []);

    const load = useCallback(async () => {
        try {
            applyStatus(await ecommerceApi.getBoxtalStatus(), false);
        } catch {
            if (!mountedRef.current) return;
            setStatus((current) => {
                if (!current) setLoadError(true);
                return current;
            });
        } finally {
            if (mountedRef.current) setLoading(false);
        }
    }, [applyStatus]);

    // Au retour de l'onglet Boxtal (inscription ou espace développeur), l'état est relu sans
    // écraser une saisie en cours.
    useEffect(() => {
        void load();
        const onFocus = () => void load();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [load]);

    // Catégories de contenu du colis, fournies par l'API Boxtal une fois le compte connecté.
    useEffect(() => {
        if (!status?.connected || categories !== null) return;
        let cancelled = false;
        ecommerceApi.getBoxtalContentCategories()
            .then((result) => { if (!cancelled && mountedRef.current) { setCategories(result.categories || []); setCategoriesError(false); } })
            .catch(() => { if (!cancelled && mountedRef.current) setCategoriesError(true); });
        return () => { cancelled = true; };
    }, [categories, status?.connected]);

    async function connect() {
        if (!accessKey.trim() || !secretKey.trim()) {
            onNotice('error', t('boxtal_settings.keys_required'));
            return;
        }
        setBusy('connect');
        try {
            const next = await ecommerceApi.connectBoxtal({ access_key: accessKey.trim(), secret_key: secretKey.trim(), environment: sandboxPilot ? 'sandbox' : environment });
            // Les clés ne restent jamais dans l'écran après la connexion.
            setAccessKey('');
            setSecretKey('');
            setCategories(null);
            applyStatus(next, true);
            onNotice('success', t('boxtal_settings.connected'));
        } catch (err: any) {
            onNotice('error', err?.message || t('boxtal_settings.connect_error'));
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    }

    const catalog = status?.offers_catalog || [];
    const missing = draft ? validateBoxtalSettings(draft, catalog) : [];
    // Écart frais client / coût Boxtal HT estimé : avertissement seulement,
    // jamais bloquant pour l'enregistrement.
    const gridWarnings = draft ? boxtalGridWarnings(draft, catalog) : [];
    const gridBeyondNotes = draft ? boxtalGridBeyondNotes(draft, catalog) : [];

    async function save(event: React.FormEvent) {
        event.preventDefault();
        if (!draft) return;
        if (missing.length > 0) {
            setShowMissing(true);
            onNotice('error', `${t('boxtal_settings.missing_title')} ${missing.map((code) => t(`boxtal_settings.missing_${code}`)).join(', ')}.`);
            return;
        }
        setBusy('save');
        try {
            applyStatus(await ecommerceApi.updateBoxtalSettings(boxtalSettingsPayload(draft)), true);
            setShowMissing(false);
            onNotice('success', t('boxtal_settings.saved'));
        } catch (err: any) {
            onNotice('error', err?.message || t('boxtal_settings.save_error'));
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    }

    function toggleEnabled(enabled: boolean) {
        if (!draft) return;
        if (enabled && missing.length > 0) {
            setShowMissing(true);
            onNotice('error', t('boxtal_settings.enabled_locked'));
            return;
        }
        setDraft({ ...draft, enabled });
    }

    async function disconnect() {
        if (!(await confirmDialog(`${t('boxtal_settings.disconnect_title')} ${t('boxtal_settings.disconnect_desc')}`))) return;
        setBusy('disconnect');
        try {
            const next = await ecommerceApi.disconnectBoxtal();
            setCategories(null);
            applyStatus(next, true);
            onNotice('success', t('boxtal_settings.disconnected'));
        } catch (err: any) {
            onNotice('error', err?.message || t('boxtal_settings.disconnect_error'));
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    }

    const view = boxtalSettingsView(status);
    // Commerce non éligible et aucun compte connecté : le panneau n'est pas proposé, comme Denkma.
    if (status && !view.visible) return null;

    const toneClass = view.tone === 'success'
        ? 'border-emerald-400/40 bg-emerald-500/10'
        : view.tone === 'warning'
            ? 'border-amber-400/40 bg-amber-500/10'
            : view.tone === 'progress'
                ? 'border-primary/40 bg-primary/10'
                : 'border-white/10 bg-white/[0.04]';

    const textField = (label: string, value: string, onChange: (value: string) => void, options: { type?: string; inputMode?: 'decimal' | 'tel' | 'email'; autoComplete?: string } = {}) => (
        <Field label={label}>
            <input
                value={value}
                onChange={(event) => onChange(event.target.value)}
                type={options.type || 'text'}
                inputMode={options.inputMode}
                autoComplete={options.autoComplete || 'off'}
                className={inputClass}
            />
        </Field>
    );

    const switchButton = (label: string, active: boolean, onToggle: () => void, disabled = false) => (
        <button
            type="button"
            role="switch"
            aria-checked={active}
            aria-label={label}
            disabled={disabled}
            onClick={onToggle}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${active ? 'bg-primary' : 'bg-white/15'}`}
        >
            <span aria-hidden="true" className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${active ? 'left-6' : 'left-1'}`} />
        </button>
    );

    const chip = (label: string, active: boolean, onPress: () => void) => (
        <button
            key={label}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={onPress}
            className={`min-h-10 rounded-full border px-4 text-sm font-bold ${active ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}
        >
            {label}
        </button>
    );

    const linkButton = (label: string, url?: string | null) => (url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-primary/40 bg-primary/10 px-5 text-sm font-black text-white hover:bg-primary/20">
            <ExternalLink size={16} aria-hidden="true" />{label}
        </a>
    ) : null);

    const gridEditor = (mode: BoxtalMode) => {
        if (!draft) return null;
        const rows = draft.grids[mode];
        const updateRows = (next: typeof rows) => setDraft({ ...draft, grids: { ...draft.grids, [mode]: next } });
        return (
            <div className="space-y-3">
                <p className="text-sm font-bold text-white">{t(mode === 'relay' ? 'boxtal_settings.grid_relay' : 'boxtal_settings.grid_home')}</p>
                {rows.map((row, index) => (
                    <div key={`${mode}-${index}`} className="flex items-end gap-3">
                        <div className="flex-1">{textField(t('boxtal_settings.grid_max_weight'), row.max_weight_kg, (value) => updateRows(rows.map((item, i) => (i === index ? { ...item, max_weight_kg: value } : item))), { inputMode: 'decimal' })}</div>
                        <div className="flex-1">{textField(t('boxtal_settings.grid_price'), row.price, (value) => updateRows(rows.map((item, i) => (i === index ? { ...item, price: value } : item))), { inputMode: 'decimal' })}</div>
                        <button type="button" aria-label={t('boxtal_settings.grid_remove')} onClick={() => updateRows(rows.filter((_, i) => i !== index))} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-rose-200 hover:bg-rose-500/10">
                            <Trash2 size={18} aria-hidden="true" />
                        </button>
                    </div>
                ))}
                <button type="button" onClick={() => updateRows([...rows, { max_weight_kg: '', price: '' }])} className="inline-flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm font-bold text-primary hover:bg-primary/10">
                    <Plus size={16} aria-hidden="true" />{t('boxtal_settings.grid_add')}
                </button>
                {gridWarnings.filter((warning) => warning.mode === mode).map((warning) => (
                    <p key={`${mode}-warning-${warning.max_weight_kg}`} role="alert" className="rounded-2xl border-l-4 border border-amber-400/40 bg-amber-500/10 p-4 text-sm font-semibold leading-6 text-amber-100">
                        {t(warning.partial ? 'boxtal_settings.grid_warning_partial' : 'boxtal_settings.grid_warning', {
                            weight: boxtalFormatKg(warning.max_weight_kg, i18n.language),
                            customer: boxtalFormatEuro(warning.customer_price, i18n.language),
                            offer: warning.offer_label,
                            cost: boxtalFormatEuro(warning.reference_price_ht, i18n.language),
                            difference: boxtalFormatEuro(warning.difference, i18n.language),
                        })}
                    </p>
                ))}
                {gridBeyondNotes.filter((note) => note.mode === mode).map((note) => (
                    <p key={`${mode}-beyond-${note.offer_code}-${note.max_weight_kg}`} className="text-xs text-slate-400">
                        {t('boxtal_settings.grid_beyond_note', {
                            weight: boxtalFormatKg(note.max_weight_kg, i18n.language),
                            last: boxtalFormatKg(note.last_public_kg, i18n.language),
                            offer: note.offer_label,
                        })}
                    </p>
                ))}
            </div>
        );
    };

    const offerGroups = draft ? groupBoxtalOffersForSettings(catalog, draft.offers) : [];
    const selectedCategory = (categories || []).find((category) => category.code === draft?.parcel.content_category);
    const categoryFilter = filterBoxtalCategories(categories || [], categoryQuery, draft?.parcel.content_category || '');
    const autoSection = missing.some((code) => code.startsWith('sender_')) ? 'sender'
        : missing.some((code) => code.startsWith('parcel_') || code === 'content_category') ? 'parcel'
        : missing.includes('offers') ? 'offers'
        : missing.some((code) => code.startsWith('grid_') || code === 'free_shipping_threshold') ? 'fees'
        : '';
    const effectiveSection = openSection ?? autoSection;

    const section = (id: string, title: string, subtitle: string, children: React.ReactNode) => {
        const open = effectiveSection === id;
        return (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${title} — ${t(open ? 'boxtal_settings.section_close' : 'boxtal_settings.section_open')}`}
                    onClick={() => setOpenSection(open ? '' : id)}
                    className="flex min-h-11 w-full items-center justify-between gap-4 text-left"
                >
                    <span>
                        <span className="block text-sm font-bold text-white">{title}</span>
                        {subtitle && <span className="mt-0.5 block text-xs text-slate-400">{subtitle}</span>}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && <div className="mt-4 space-y-4">{children}</div>}
            </div>
        );
    };

    const offerRow = (offer: BoxtalOfferCatalogItem) => {
        if (!draft) return null;
        const locked = offer.platform_enabled === false;
        return (
            <div key={offer.code} className={`flex min-h-11 items-center justify-between gap-4 ${locked ? 'opacity-55' : ''}`}>
                <p className="text-sm font-semibold text-white">{offer.label}</p>
                {switchButton(
                    locked ? `${offer.label} — ${t('boxtal_settings.offer_platform_disabled')}` : offer.label,
                    draft.offers.includes(offer.code) && !locked,
                    () => setDraft({ ...draft, offers: toggleBoxtalOffer(draft.offers, offer.code) }),
                    locked,
                )}
            </div>
        );
    };


    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-4 flex items-start gap-3">
                <Package size={22} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <div>
                    <p className="text-sm font-black text-white">{t('boxtal_settings.title')}</p>
                    <p className="mt-1 text-sm leading-6 text-slate-400">{t('boxtal_settings.intro')}</p>
                </div>
            </div>

            {loading && !status ? (
                <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{t('boxtal_settings.loading')}</p>
            ) : loadError && !status ? (
                <div className="space-y-3">
                    <p role="alert" className="text-sm font-semibold text-rose-200">{t('boxtal_settings.load_error')}</p>
                    <button type="button" onClick={() => { setLoading(true); void load(); }} className="inline-flex min-h-11 items-center rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-white hover:bg-white/10">{t('boxtal_settings.retry')}</button>
                </div>
            ) : status ? (
                <div className="space-y-4">
                    <div role="status" className={`rounded-2xl border-l-4 border p-4 ${toneClass}`}>
                        <p className="text-sm font-black text-white">
                            {status.connected && status.key_hint
                                ? t('boxtal_settings.connected_with_key', { hint: status.key_hint })
                                : t(`boxtal_settings.state_${view.stateKey}`)}
                        </p>
                        {status.connected && <p className="mt-1 text-sm font-bold text-white">{t(`boxtal_settings.state_${view.stateKey}`)}</p>}
                        <p className="mt-1 text-sm text-slate-300">{t(`boxtal_settings.state_${view.stateKey}_desc`, '')}</p>
                        {status.connected && status.environment && (
                            <p className="mt-1 text-sm text-slate-300">{t(status.environment === 'sandbox' ? 'boxtal_settings.environment_sandbox' : 'boxtal_settings.environment_production')}</p>
                        )}
                        {status.connected && !status.setup_complete && (status.missing || []).length > 0 && (
                            <p className="mt-1 text-sm text-slate-300">{t('boxtal_settings.setup_missing', { items: (status.missing || []).map((code) => t(`boxtal_settings.missing_${code}`, code)).join(', ') })}</p>
                        )}
                    </div>

                    {!canEdit && <p className="text-sm text-slate-300">{readOnlyMessage || t('boxtal_settings.read_only')}</p>}

                    {!status.connected && view.canConnect && canEdit && (
                        <div className="space-y-5">
                            <div className="space-y-2">
                                <p className="text-sm font-bold text-white">{t('boxtal_settings.step1_title')}</p>
                                <p className="text-sm leading-6 text-slate-400">{t('boxtal_settings.step1_desc')}</p>
                                {linkButton(t('boxtal_settings.step1_link'), status.signup_url)}
                            </div>
                            <div className="space-y-2">
                                <p className="text-sm font-bold text-white">{t('boxtal_settings.step2_title')}</p>
                                <p className="text-sm leading-6 text-slate-400">{t('boxtal_settings.step2_desc')}</p>
                            </div>
                            <div className="space-y-2">
                                <p className="text-sm font-bold text-white">{t('boxtal_settings.step3_title')}</p>
                                <p className="text-sm leading-6 text-slate-400">{t('boxtal_settings.step3_desc')}</p>
                                {linkButton(t('boxtal_settings.step3_link'), status.developer_url)}
                                <p role="alert" className="rounded-2xl border-l-4 border border-amber-400/40 bg-amber-500/10 p-4 text-sm font-semibold leading-6 text-amber-100">{t('boxtal_settings.step3_secret_warning')}</p>
                            </div>
                            <div className="space-y-3">
                                <p className="text-sm font-bold text-white">{t('boxtal_settings.step4_title')}</p>
                                <p className="text-sm leading-6 text-slate-400">{t('boxtal_settings.step4_desc')}</p>
                                {sandboxPilot && <p className="text-sm leading-6 text-slate-400">{t('boxtal_settings.sandbox_pilot_note')}</p>}
                                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('boxtal_settings.step4_title')}>
                                    {!sandboxPilot && chip(t('boxtal_settings.environment_production'), environment === 'production', () => setEnvironment('production'))}
                                    {chip(t('boxtal_settings.environment_sandbox'), sandboxPilot || environment === 'sandbox', () => setEnvironment('sandbox'))}
                                </div>
                                <div className="grid gap-4 md:grid-cols-2">
                                    {textField(t('boxtal_settings.access_key'), accessKey, setAccessKey)}
                                    {textField(t('boxtal_settings.secret_key'), secretKey, setSecretKey, { type: 'password' })}
                                </div>
                                <button type="button" disabled={Boolean(busy)} onClick={() => void connect()} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                                    {busy === 'connect' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                    {busy === 'connect' ? t('boxtal_settings.connecting') : t('boxtal_settings.connect')}
                                </button>
                            </div>
                        </div>
                    )}

                    {status.connected && draft && !canEdit && (
                        <div className="space-y-1 text-sm text-slate-300">
                            <p>{[draft.sender.company, `${draft.sender.first_name} ${draft.sender.last_name}`.trim(), draft.sender.city, draft.sender.country].filter(Boolean).join(' · ')}</p>
                            <p>{catalog.filter((offer) => draft.offers.includes(offer.code)).map((offer) => offer.label).join(', ')}</p>
                            <p>{t(draft.label_type === 'PDF_10x15' ? 'boxtal_settings.label_10x15' : 'boxtal_settings.label_a4')}</p>
                        </div>
                    )}

                    {status.connected && draft && canEdit && (
                        <form onSubmit={(event) => void save(event)} className="space-y-3">
                            <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4">
                                <p className="text-sm font-bold text-white">{t('boxtal_settings.summary_title')}</p>
                                <p className="mt-1 text-sm text-slate-300">
                                    {draft.offers.length > 0
                                        ? t('boxtal_settings.summary_selected', { relay: offerGroups[0]?.selectedCount || 0, home: offerGroups[1]?.selectedCount || 0 })
                                        : t('boxtal_settings.summary_none')}
                                </p>
                                {catalog.filter((offer) => draft.offers.includes(offer.code) && offer.platform_enabled !== false).length > 0 && (
                                    <p className="mt-1 text-xs text-slate-400">{catalog.filter((offer) => draft.offers.includes(offer.code) && offer.platform_enabled !== false).map((offer) => offer.label).join(' · ')}</p>
                                )}
                                {selectedCategory && <p className="mt-1 text-xs text-slate-400">{selectedCategory.label}</p>}
                            </div>

                            {section('sender', t('boxtal_settings.sender_title'),
                                [draft.sender.company || `${draft.sender.first_name} ${draft.sender.last_name}`.trim(), draft.sender.postal_code, draft.sender.city].filter(Boolean).join(' · '),
                                <>
                                    <p className="text-xs text-slate-400">{t('boxtal_settings.sender_desc')}</p>
                                    <div className="grid gap-4 md:grid-cols-2">
                                        {textField(t('boxtal_settings.first_name'), draft.sender.first_name, (value) => setDraft({ ...draft, sender: { ...draft.sender, first_name: value } }))}
                                        {textField(t('boxtal_settings.last_name'), draft.sender.last_name, (value) => setDraft({ ...draft, sender: { ...draft.sender, last_name: value } }))}
                                        {textField(t('boxtal_settings.company'), draft.sender.company, (value) => setDraft({ ...draft, sender: { ...draft.sender, company: value } }))}
                                        {textField(t('boxtal_settings.email'), draft.sender.email, (value) => setDraft({ ...draft, sender: { ...draft.sender, email: value } }), { type: 'email', inputMode: 'email' })}
                                        {textField(t('boxtal_settings.phone'), draft.sender.phone, (value) => setDraft({ ...draft, sender: { ...draft.sender, phone: value } }), { type: 'tel', inputMode: 'tel' })}
                                        {textField(t('boxtal_settings.number'), draft.sender.number, (value) => setDraft({ ...draft, sender: { ...draft.sender, number: value } }))}
                                        {textField(t('boxtal_settings.street'), draft.sender.street, (value) => setDraft({ ...draft, sender: { ...draft.sender, street: value } }))}
                                        {textField(t('boxtal_settings.postal_code'), draft.sender.postal_code, (value) => setDraft({ ...draft, sender: { ...draft.sender, postal_code: value } }))}
                                        {textField(t('boxtal_settings.city'), draft.sender.city, (value) => setDraft({ ...draft, sender: { ...draft.sender, city: value } }))}
                                        {textField(t('boxtal_settings.country'), draft.sender.country, (value) => setDraft({ ...draft, sender: { ...draft.sender, country: value.toUpperCase() } }))}
                                    </div>
                                </>)}

                            {section('parcel', t('boxtal_settings.parcel_title'),
                                [[draft.parcel.weight_kg ? `${draft.parcel.weight_kg} kg` : '', [draft.parcel.length_cm, draft.parcel.width_cm, draft.parcel.height_cm].filter(Boolean).join(' × ')].filter(Boolean).join(' · '), selectedCategory?.label].filter(Boolean).join(' · '),
                                <>
                                    <p className="text-xs text-slate-400">{t('boxtal_settings.parcel_desc')}</p>
                                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                        {textField(t('boxtal_settings.weight_kg'), draft.parcel.weight_kg, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, weight_kg: value } }), { inputMode: 'decimal' })}
                                        {textField(t('boxtal_settings.length_cm'), draft.parcel.length_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, length_cm: value } }), { inputMode: 'decimal' })}
                                        {textField(t('boxtal_settings.width_cm'), draft.parcel.width_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, width_cm: value } }), { inputMode: 'decimal' })}
                                        {textField(t('boxtal_settings.height_cm'), draft.parcel.height_cm, (value) => setDraft({ ...draft, parcel: { ...draft.parcel, height_cm: value } }), { inputMode: 'decimal' })}
                                    </div>
                                    <Field label={t('boxtal_settings.content_category')}>
                                        <div className="relative">
                                            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                            <input
                                                value={categoryQuery}
                                                onChange={(event) => setCategoryQuery(event.target.value)}
                                                placeholder={t('boxtal_settings.category_search')}
                                                aria-label={t('boxtal_settings.category_search')}
                                                className={`${inputClass} pl-9`}
                                            />
                                        </div>
                                    </Field>
                                    <div role="radiogroup" aria-label={t('boxtal_settings.content_category')}>
                                        {categoryFilter.visible.map((category) => {
                                            const active = draft.parcel.content_category === category.code;
                                            return (
                                                <button
                                                    key={category.code}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={active}
                                                    onClick={() => setDraft({ ...draft, parcel: { ...draft.parcel, content_category: category.code } })}
                                                    className={`flex min-h-11 w-full items-center gap-3 border-b border-white/5 px-2 text-left text-sm ${active ? 'font-bold text-white' : 'text-slate-300 hover:bg-white/5'}`}
                                                >
                                                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${active ? 'border-primary bg-primary text-white' : 'border-slate-500 text-transparent'}`}>
                                                        <Check size={12} aria-hidden="true" />
                                                    </span>
                                                    {category.label}
                                                </button>
                                            );
                                        })}
                                        {draft.parcel.content_category && !(categories || []).some((category) => category.code === draft.parcel.content_category) && (
                                            <p className="px-2 py-2 text-sm font-bold text-white">{draft.parcel.content_category}</p>
                                        )}
                                        {categoryFilter.visible.length === 0 && <p className="text-sm text-slate-400">{t('boxtal_settings.category_none')}</p>}
                                        {categoryFilter.hiddenCount > 0 && <p className="pt-2 text-xs text-slate-400">{t('boxtal_settings.category_more', { count: categoryFilter.hiddenCount })}</p>}
                                    </div>
                                    {categoriesError && <p role="alert" className="text-sm font-semibold text-amber-200">{t('boxtal_settings.categories_error')}</p>}
                                </>)}

                            {section('offers', t('boxtal_settings.offers_title'),
                                draft.offers.length > 0
                                    ? t('boxtal_settings.summary_selected', { relay: offerGroups[0]?.selectedCount || 0, home: offerGroups[1]?.selectedCount || 0 })
                                    : t('boxtal_settings.summary_none'),
                                <>
                                    <p className="text-xs text-slate-400">{t('boxtal_settings.offers_desc')}</p>
                                    {offerGroups.map((group) => (
                                        <div key={group.mode} className="space-y-1">
                                            <p className="text-sm font-bold text-white">
                                                {t(group.mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}
                                                {' · '}{t('boxtal_settings.offers_selected_count', { selected: group.selectedCount, total: group.available.length })}
                                            </p>
                                            {group.available.map(offerRow)}
                                            {group.locked.length > 0 && (
                                                <>
                                                    <button
                                                        type="button"
                                                        aria-expanded={Boolean(showLocked[group.mode])}
                                                        onClick={() => setShowLocked({ ...showLocked, [group.mode]: !showLocked[group.mode] })}
                                                        className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline"
                                                    >
                                                        {showLocked[group.mode] ? t('boxtal_settings.offers_locked_hide') : t('boxtal_settings.offers_locked_show', { count: group.locked.length })}
                                                    </button>
                                                    {showLocked[group.mode] && group.locked.map(offerRow)}
                                                </>
                                            )}
                                        </div>
                                    ))}
                                </>)}

                            {section('costs', t('boxtal_settings.rate_grid_title'),
                                t('boxtal_settings.costs_selected_only'),
                                <>
                                    <p className="text-xs leading-5 text-slate-400">{t('boxtal_settings.rate_grid_desc')}</p>
                                    {(['relay', 'home'] as const).map((mode) => {
                                        const rows = catalog.filter((offer) => offer.mode === mode && offer.platform_enabled !== false && (showAllCosts || draft.offers.includes(offer.code)));
                                        if (rows.length === 0) return null;
                                        return (
                                            <div key={mode} className="space-y-1">
                                                <p className="text-sm font-semibold text-white">{t(mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}</p>
                                                <div className="overflow-x-auto">
                                                    <table className="w-full min-w-[640px] border-collapse text-xs">
                                                        <thead>
                                                            <tr className="border-b border-slate-700 text-left text-slate-400">
                                                                <th className="py-1 pr-3 font-bold">{t(mode === 'relay' ? 'boxtal_settings.mode_relay' : 'boxtal_settings.mode_home')}</th>
                                                                {BOXTAL_RATE_GRID_COLUMNS_KG.map((weight) => (
                                                                    <th key={weight} className="py-1 pl-3 text-right font-bold">{t('boxtal_settings.rate_grid_weight_col', { weight: boxtalFormatKg(weight, i18n.language) })}</th>
                                                                ))}
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {rows.map((offer) => (
                                                                <tr key={offer.code} className="border-b border-slate-800 text-slate-200">
                                                                    <td className="py-1 pr-3 font-semibold text-white">{offer.label}</td>
                                                                    {BOXTAL_RATE_GRID_COLUMNS_KG.map((weight) => {
                                                                        const cell = boxtalRateGridCell(offer, weight);
                                                                        return (
                                                                            <td key={weight} className="py-1 pl-3 text-right">
                                                                                {cell === null ? '—' : boxtalFormatEuro(cell, i18n.language)}
                                                                            </td>
                                                                        );
                                                                    })}
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    <button type="button" onClick={() => setShowAllCosts(!showAllCosts)} className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline">
                                        {t(showAllCosts ? 'boxtal_settings.costs_show_selected' : 'boxtal_settings.costs_show_all')}
                                    </button>
                                    <p className="text-xs leading-5 text-slate-400">{t('boxtal_settings.rate_grid_table_note')}</p>
                                    <p className="text-xs leading-5 text-slate-400">{t('boxtal_settings.reference_note')}</p>
                                    <a
                                        href={status?.reference_rates_meta?.official_grid_pdf_url || 'https://resource.boxtal.com/documents/tarifs/tarifs-boxtal.pdf'}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-block text-sm font-bold text-emerald-300 underline"
                                    >
                                        {t('boxtal_settings.rate_grid_official')}
                                    </a>
                                </>)}

                            {section('fees', t('boxtal_settings.grids_title'), '',
                                <>
                                    <p className="text-xs text-slate-400">{t('boxtal_settings.grids_desc')}</p>
                                    {gridEditor('relay')}
                                    {gridEditor('home')}
                                    <div className="max-w-sm">
                                        {textField(t('boxtal_settings.free_shipping_threshold'), draft.free_shipping_threshold, (value) => setDraft({ ...draft, free_shipping_threshold: value }), { inputMode: 'decimal' })}
                                    </div>
                                    <p className="text-xs text-slate-400">{t('boxtal_settings.free_shipping_desc')}</p>
                                </>)}

                            {section('label', t('boxtal_settings.label_type'),
                                t(draft.label_type === 'PDF_10x15' ? 'boxtal_settings.label_10x15' : 'boxtal_settings.label_a4'),
                                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('boxtal_settings.label_type')}>
                                    {chip(t('boxtal_settings.label_a4'), draft.label_type === 'PDF_A4', () => setDraft({ ...draft, label_type: 'PDF_A4' }))}
                                    {chip(t('boxtal_settings.label_10x15'), draft.label_type === 'PDF_10x15', () => setDraft({ ...draft, label_type: 'PDF_10x15' }))}
                                </div>)}

                            <div className="flex min-h-11 items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-bold text-white">{t('boxtal_settings.enabled_title')}</p>
                                    <p className="text-xs text-slate-400">{missing.length > 0 ? t('boxtal_settings.enabled_locked') : t('boxtal_settings.enabled_desc')}</p>
                                </div>
                                {switchButton(t('boxtal_settings.enabled_title'), draft.enabled, () => toggleEnabled(!draft.enabled))}
                            </div>

                            {showMissing && missing.length > 0 && (
                                <p role="alert" className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm font-semibold leading-6 text-amber-100">
                                    {t('boxtal_settings.missing_title')} {missing.map((code) => t(`boxtal_settings.missing_${code}`)).join(', ')}.
                                </p>
                            )}

                            <div className="flex flex-wrap items-center gap-3">
                                <button type="submit" disabled={Boolean(busy)} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                                    {busy === 'save' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                    {busy === 'save' ? t('boxtal_settings.saving') : t('boxtal_settings.save')}
                                </button>
                                <button type="button" disabled={Boolean(busy)} onClick={() => void disconnect()} className="inline-flex min-h-11 items-center rounded-2xl px-4 text-sm font-bold text-rose-200 hover:bg-rose-500/10">
                                    {t('boxtal_settings.disconnect')}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            ) : null}
        </div>
    );
}
