'use client';

// Livraison générique et promotions de la boutique, hors Boxtal et Denkma :
// zones ordonnées par précision (code postal et ville avant pays), tarifs au
// forfait, au poids ou selon le panier, franco saisi, retrait et livraison
// locale distincts, codes et remises automatiques jugés par le serveur.
// Sections repliées avec résumé, comme le reste des réglages boutique.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { categories as categoriesApi, ecommerce as ecommerceApi, products as productsApi } from '../services/api';
import {
    emptyShippingSettings, listToText, newPromotion, newRate, newZone, numberOrNull, numberToText, textToList,
    type Promotion, type PromotionStats, type ShippingSettings,
} from '../lib/shippingPromotions';
import { inputClass } from './ui/Field';
import { trWeb } from '../lib/webText';

function Section({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
    return (
        <details className="rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer items-baseline justify-between gap-3 px-4 py-3">
                <span className="text-sm font-bold text-slate-900">{title}</span>
                <span className="text-xs text-slate-500">{summary}</span>
            </summary>
            <div className="space-y-3 border-t border-slate-100 px-4 py-4">{children}</div>
        </details>
    );
}

function NumField({ label, value, onChange }: { label: string; value: number | null; onChange: (next: number | null) => void }) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <input
                inputMode="decimal"
                value={numberToText(value)}
                onChange={(event) => onChange(numberOrNull(event.target.value))}
                className={`${inputClass} mt-1`}
            />
        </label>
    );
}

function TextField({ label, value, onChange, placeholder }: {
    label: string; value: string; onChange: (next: string) => void; placeholder?: string;
}) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1`} />
        </label>
    );
}

// Dates en langage clair : le commerçant choisit un jour et une heure,
// le serveur reçoit l'instant exact. Jamais de date technique à taper.
function toLocalInput(value?: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function fromLocalInput(value: string): string | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function ChoiceList({ label, help, options, selected, disabled, onChange }: {
    label: string; help: string;
    options: Array<{ id: string; name: string }>;
    selected: string[]; disabled: boolean;
    onChange: (next: string[]) => void;
}) {
    useTranslation();
    return (
        <fieldset className="col-span-2">
            <legend className="text-xs font-semibold text-slate-600">{label}</legend>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">{help}</p>
            {options.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">{trWeb('web_text.rien_a_choisir_pour_le_moment_245fe2', 'Rien à choisir pour le moment.')}</p>
            ) : (
                <div className="mt-1 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                    {options.map((option) => {
                        const active = selected.includes(option.id);
                        return (
                            <button key={option.id} type="button" disabled={disabled} aria-pressed={active}
                                onClick={() => onChange(active ? selected.filter((id) => id !== option.id) : [...selected, option.id])}
                                className={`min-h-[36px] rounded-full border px-3 text-xs font-bold ${active ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-700'}`}>
                                {option.name}
                            </button>
                        );
                    })}
                </div>
            )}
        </fieldset>
    );
}

export default function ShippingPromotionsPanel({ canEdit, readOnlyMessage, onNotice, section = 'all' }: {
    // 'shipping' : livraison seule (étape Livraison) ; 'promotions' : promotions
    // seules (leur propre entrée, comme chez Shopify) ; 'all' : les deux.
    section?: 'all' | 'shipping' | 'promotions';
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
}) {
    const { t } = useTranslation();
    const [settings, setSettings] = useState<ShippingSettings>(emptyShippingSettings());
    const [promotions, setPromotions] = useState<Promotion[]>([]);
    const [stats, setStats] = useState<PromotionStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [savedSettings, setSavedSettings] = useState('');
    const [savedPromotions, setSavedPromotions] = useState('');
    const [saving, setSaving] = useState<string | null>(null);
    const [productChoices, setProductChoices] = useState<Array<{ id: string; name: string }>>([]);
    const [categoryChoices, setCategoryChoices] = useState<Array<{ id: string; name: string }>>([]);
    const onNoticeRef = useRef(onNotice);
    onNoticeRef.current = onNotice;
    const tRef = useRef(t);
    tRef.current = t;
    const mountedRef = useRef(true);
    const catalogLoadedRef = useRef(false);

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(false);
        try {
            if (section === 'shipping') {
                const shipping = await ecommerceApi.getShippingSettings();
                if (!mountedRef.current) return;
                const loadedSettings = { ...emptyShippingSettings(), ...(shipping.settings || {}) };
                setSettings(loadedSettings);
                setSavedSettings(JSON.stringify(loadedSettings));
            } else if (section === 'promotions') {
                const promos = await ecommerceApi.getPromotions();
                if (!mountedRef.current) return;
                setPromotions(promos.promotions || []);
                setSavedPromotions(JSON.stringify(promos.promotions || []));
                ecommerceApi.getPromotionStats()
                    .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
                    .catch(() => null);
            } else {
                const [shipping, promos] = await Promise.all([
                    ecommerceApi.getShippingSettings(),
                    ecommerceApi.getPromotions(),
                ]);
                if (!mountedRef.current) return;
                const loadedSettings = { ...emptyShippingSettings(), ...(shipping.settings || {}) };
                setSettings(loadedSettings);
                setSavedSettings(JSON.stringify(loadedSettings));
                setPromotions(promos.promotions || []);
                setSavedPromotions(JSON.stringify(promos.promotions || []));
                ecommerceApi.getPromotionStats()
                    .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
                    .catch(() => null);
            }
        } catch {
            if (!mountedRef.current) return;
            setLoadError(true);
            onNoticeRef.current('error', tRef.current('shipping_promos.load_error'));
        } finally {
            if (mountedRef.current) setLoading(false);
        }
    }, [section]);

    useEffect(() => { void load(); }, [load]);

    // Produits et catégories chargés seulement quand au moins une promotion existe,
    // en arrière-plan pour ne jamais bloquer l'affichage initial.
    useEffect(() => {
        if (section === 'shipping' || promotions.length === 0 || catalogLoadedRef.current) return;
        catalogLoadedRef.current = true;
        Promise.all([
            productsApi.list(undefined, 0, 200).catch(() => null),
            categoriesApi.list().catch(() => []),
        ]).then(([productList, categoryList]) => {
            if (!mountedRef.current) return;
            const items = Array.isArray(productList) ? productList : (productList?.items || []);
            setProductChoices(items.map((item: any) => ({ id: item.product_id, name: item.name })).filter((item: any) => item.id && item.name));
            setCategoryChoices((categoryList || []).map((item: any) => ({ id: item.category_id, name: item.name })).filter((item: any) => item.id && item.name));
        }).catch(() => undefined);
    }, [section, promotions.length]);

    async function saveShipping() {
        setSaving('shipping');
        try {
            const result = await ecommerceApi.updateShippingSettings(settings);
            const saved = { ...emptyShippingSettings(), ...(result.settings || {}) };
            setSettings(saved);
            setSavedSettings(JSON.stringify(saved));
            onNoticeRef.current('success', tRef.current('shipping_promos.shipping_saved'));
        } catch (error: any) {
            onNoticeRef.current('error', error?.message || tRef.current('shipping_promos.save_error'));
        } finally {
            setSaving(null);
        }
    }

    async function savePromotions() {
        setSaving('promotions');
        try {
            const result = await ecommerceApi.updatePromotions(promotions);
            setPromotions(result.promotions || []);
            setSavedPromotions(JSON.stringify(result.promotions || []));
            onNoticeRef.current('success', tRef.current('shipping_promos.promotions_saved'));
            ecommerceApi.getPromotionStats()
                .then((promoStats) => { if (mountedRef.current) setStats(promoStats); })
                .catch(() => null);
        } catch (error: any) {
            onNoticeRef.current('error', error?.message || tRef.current('shipping_promos.save_error'));
        } finally {
            setSaving(null);
        }
    }

    if (loading) {
        return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{t('shipping_promos.loading')}</p>;
    }
    if (loadError) {
        return (
            <div className="space-y-3">
                <p className="text-sm text-slate-500">{t('shipping_promos.load_error')}</p>
                <button type="button" onClick={() => void load()} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
            </div>
        );
    }

    const disabled = !canEdit;
    return (
        <div className="space-y-3">
            {disabled && readOnlyMessage && <p className="text-sm text-slate-500">{readOnlyMessage}</p>}
            {section !== 'promotions' && <Section
                title={t('shipping_promos.shipping_title')}
                summary={settings.enabled
                    ? t('shipping_promos.shipping_summary_on', { zones: settings.zones.length, rates: settings.rates.length })
                    : t('shipping_promos.off')}
            >
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <input type="checkbox" disabled={disabled} checked={settings.enabled}
                        onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
                    {t('shipping_promos.shipping_enabled')}
                </label>
                <p className="text-xs leading-5 text-slate-500">{t('shipping_promos.shipping_help')}</p>

                {settings.zones.map((zone, zoneIndex) => (
                    <div key={zone.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-2">
                            <TextField label={t('shipping_promos.zone_name')} value={zone.name}
                                onChange={(name) => setSettings({ ...settings, zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, name } : item) })} />
                            <button type="button" disabled={disabled} aria-label={t('shipping_promos.remove_zone')}
                                onClick={() => setSettings({
                                    ...settings,
                                    zones: settings.zones.filter((_, index) => index !== zoneIndex),
                                    rates: settings.rates.filter((rate) => rate.zone_id !== zone.id),
                                })}
                                className="mt-4 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <TextField label={t('shipping_promos.countries')} value={listToText(zone.countries)} placeholder="FR, SN"
                                onChange={(value) => setSettings({ ...settings, zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, countries: textToList(value).map((code) => code.toUpperCase()) } : item) })} />
                            <TextField label={t('shipping_promos.regions')} value={listToText(zone.regions)}
                                onChange={(value) => setSettings({ ...settings, zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, regions: textToList(value) } : item) })} />
                            <TextField label={t('shipping_promos.cities')} value={listToText(zone.cities)} placeholder="Dakar, Paris"
                                onChange={(value) => setSettings({ ...settings, zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, cities: textToList(value) } : item) })} />
                            <TextField label={t('shipping_promos.postal_prefixes')} value={listToText(zone.postal_prefixes)} placeholder="75, 69"
                                onChange={(value) => setSettings({ ...settings, zones: settings.zones.map((item, index) => index === zoneIndex ? { ...item, postal_prefixes: textToList(value) } : item) })} />
                        </div>
                        {settings.rates.filter((rate) => rate.zone_id === zone.id).map((rate) => {
                            const rateIndex = settings.rates.findIndex((item) => item.id === rate.id);
                            const patch = (changes: Partial<typeof rate>) => setSettings({
                                ...settings,
                                rates: settings.rates.map((item, index) => index === rateIndex ? { ...item, ...changes } : item),
                            });
                            return (
                                <div key={rate.id} className="space-y-2 rounded-lg bg-slate-50 p-3">
                                    <div className="flex items-end gap-2">
                                        <TextField label={t('shipping_promos.rate_name')} value={rate.name} onChange={(name) => patch({ name })} />
                                        <label className="block text-xs font-semibold text-slate-600">
                                            {t('shipping_promos.rate_kind')}
                                            <select value={rate.kind} disabled={disabled}
                                                onChange={(event) => patch({ kind: event.target.value as typeof rate.kind })}
                                                className={`${inputClass} mt-1`}>
                                                <option value="flat">{t('shipping_promos.kind_flat')}</option>
                                                <option value="weight">{t('shipping_promos.kind_weight')}</option>
                                                <option value="cart">{t('shipping_promos.kind_cart')}</option>
                                            </select>
                                        </label>
                                        <button type="button" disabled={disabled} aria-label={t('shipping_promos.remove_rate')}
                                            onClick={() => setSettings({ ...settings, rates: settings.rates.filter((item) => item.id !== rate.id) })}
                                            className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <NumField label={t('shipping_promos.price')} value={rate.price} onChange={(price) => patch({ price })} />
                                        <NumField label={t('shipping_promos.free_over')} value={rate.free_over} onChange={(free_over) => patch({ free_over })} />
                                        {rate.kind === 'weight' && (
                                            <>
                                                <NumField label={t('shipping_promos.min_weight')} value={rate.min_weight_kg} onChange={(min_weight_kg) => patch({ min_weight_kg })} />
                                                <NumField label={t('shipping_promos.max_weight')} value={rate.max_weight_kg} onChange={(max_weight_kg) => patch({ max_weight_kg })} />
                                            </>
                                        )}
                                        {rate.kind === 'cart' && (
                                            <>
                                                <NumField label={t('shipping_promos.min_cart')} value={rate.min_cart} onChange={(min_cart) => patch({ min_cart })} />
                                                <NumField label={t('shipping_promos.max_cart')} value={rate.max_cart} onChange={(max_cart) => patch({ max_cart })} />
                                            </>
                                        )}
                                        <TextField label={t('shipping_promos.estimate')} value={rate.estimate || ''} onChange={(estimate) => patch({ estimate })} />
                                    </div>
                                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                                        <input type="checkbox" disabled={disabled} checked={rate.enabled}
                                            onChange={(event) => patch({ enabled: event.target.checked })} />
                                        {t('shipping_promos.rate_enabled')}
                                    </label>
                                </div>
                            );
                        })}
                        <button type="button" disabled={disabled}
                            onClick={() => setSettings({ ...settings, rates: [...settings.rates, newRate(zone.id)] })}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 disabled:opacity-40">
                            <Plus className="h-4 w-4" />{t('shipping_promos.add_rate')}
                        </button>
                    </div>
                ))}
                <button type="button" disabled={disabled}
                    onClick={() => setSettings({ ...settings, zones: [...settings.zones, newZone()] })}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 disabled:opacity-40">
                    <Plus className="h-4 w-4" />{t('shipping_promos.add_zone')}
                </button>

                <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <input type="checkbox" disabled={disabled} checked={settings.pickup.enabled}
                            onChange={(event) => setSettings({ ...settings, pickup: { ...settings.pickup, enabled: event.target.checked } })} />
                        {t('shipping_promos.pickup')}
                    </label>
                    {settings.pickup.enabled && (
                        <div className="grid grid-cols-2 gap-2">
                            <TextField label={t('shipping_promos.display_name')} value={settings.pickup.name}
                                onChange={(name) => setSettings({ ...settings, pickup: { ...settings.pickup, name } })} />
                            <NumField label={t('shipping_promos.fee')} value={settings.pickup.fee}
                                onChange={(fee) => setSettings({ ...settings, pickup: { ...settings.pickup, fee } })} />
                            <TextField label={t('shipping_promos.address')} value={settings.pickup.address}
                                onChange={(address) => setSettings({ ...settings, pickup: { ...settings.pickup, address } })} />
                            <TextField label={t('shipping_promos.instructions')} value={settings.pickup.instructions}
                                onChange={(instructions) => setSettings({ ...settings, pickup: { ...settings.pickup, instructions } })} />
                        </div>
                    )}
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <input type="checkbox" disabled={disabled} checked={settings.local.enabled}
                            onChange={(event) => setSettings({ ...settings, local: { ...settings.local, enabled: event.target.checked } })} />
                        {t('shipping_promos.local')}
                    </label>
                    {settings.local.enabled && (
                        <div className="grid grid-cols-2 gap-2">
                            <TextField label={t('shipping_promos.display_name')} value={settings.local.name}
                                onChange={(name) => setSettings({ ...settings, local: { ...settings.local, name } })} />
                            <NumField label={t('shipping_promos.price')} value={settings.local.fee}
                                onChange={(fee) => setSettings({ ...settings, local: { ...settings.local, fee } })} />
                            <TextField label={t('shipping_promos.cities')} value={listToText(settings.local.cities)}
                                onChange={(value) => setSettings({ ...settings, local: { ...settings.local, cities: textToList(value) } })} />
                            <TextField label={t('shipping_promos.postal_prefixes')} value={listToText(settings.local.postal_prefixes)}
                                onChange={(value) => setSettings({ ...settings, local: { ...settings.local, postal_prefixes: textToList(value) } })} />
                            <NumField label={t('shipping_promos.free_over')} value={settings.local.free_over}
                                onChange={(free_over) => setSettings({ ...settings, local: { ...settings.local, free_over } })} />
                            <NumField label={t('shipping_promos.min_cart')} value={settings.local.min_cart}
                                onChange={(min_cart) => setSettings({ ...settings, local: { ...settings.local, min_cart } })} />
                        </div>
                    )}
                </div>

                <button type="button" disabled={disabled || saving === 'shipping' || JSON.stringify(settings) === savedSettings} onClick={() => void saveShipping()}
                    className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                    {saving === 'shipping' ? t('shipping_promos.saving') : t('shipping_promos.save_shipping')}
                </button>
            </Section>}

            {section !== 'shipping' && <Section
                title={t('shipping_promos.promotions_title')}
                summary={promotions.length
                    ? t('shipping_promos.promotions_summary', { count: promotions.length })
                    : t('shipping_promos.none')}
            >
                <p className="text-xs leading-5 text-slate-500">{t('shipping_promos.promotions_help')}</p>
                {promotions.map((promo, promoIndex) => {
                    const patch = (changes: Partial<Promotion>) => setPromotions(
                        promotions.map((item, index) => index === promoIndex ? { ...item, ...changes } : item),
                    );
                    return (
                        <div key={promo.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
                            <div className="flex items-end gap-2">
                                <TextField label={t('shipping_promos.promo_title')} value={promo.title} onChange={(title) => patch({ title })} />
                                <button type="button" disabled={disabled} aria-label={t('shipping_promos.remove_promotion')}
                                    onClick={() => setPromotions(promotions.filter((_, index) => index !== promoIndex))}
                                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                            <p className="text-xs leading-5 text-slate-600">
                                {promo.kind === 'free_shipping' ? trWeb('web_text.livraison_offerte_4b41a5', 'Livraison offerte')
                                    : promo.kind === 'percent' ? trWeb('web_text.sur_les_produits_concernes_d83fde', '-{{v0}} % sur les produits concernés', { v0: (promo.value ?? '…') })
                                    : trWeb('web_text.sur_les_produits_concernes_82ebab', '-{{v0}} sur les produits concernés', { v0: (promo.value ?? '…') })}
                                {promo.automatic ? trWeb('web_text.appliquee_automatiquement_au_panier_c10abc', ', appliquée automatiquement au panier.') : promo.code ? trWeb('web_text.avec_le_code_a40858', ', avec le code {{v0}}.', { v0: (promo.code) }) : trWeb('web_text.code_a_choisir_fdd431', ', code à choisir.')}
                                {promo.enabled ? '' : trWeb('web_text.promotion_eteinte_vos_clients_ne_la_5bb802', 'Promotion éteinte : vos clients ne la voient pas.')}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                                <label className="block text-xs font-semibold text-slate-600">
                                    {t('shipping_promos.promo_kind')}
                                    <select value={promo.kind} disabled={disabled}
                                        onChange={(event) => patch({ kind: event.target.value as Promotion['kind'] })}
                                        className={`${inputClass} mt-1`}>
                                        <option value="percent">{t('shipping_promos.promo_percent')}</option>
                                        <option value="fixed">{t('shipping_promos.promo_fixed')}</option>
                                        <option value="free_shipping">{t('shipping_promos.promo_free_shipping')}</option>
                                    </select>
                                </label>
                                {promo.kind !== 'free_shipping' && (
                                    <NumField label={promo.kind === 'percent' ? t('shipping_promos.percent') : t('shipping_promos.amount')}
                                        value={promo.value} onChange={(value) => patch({ value })} />
                                )}
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                                    <input type="checkbox" disabled={disabled} checked={promo.automatic}
                                        onChange={(event) => patch({ automatic: event.target.checked, code: event.target.checked ? null : promo.code || '' })} />
                                    {t('shipping_promos.automatic')}
                                </label>
                                {!promo.automatic && (
                                    <TextField label={t('shipping_promos.code')} value={promo.code || ''}
                                        onChange={(code) => patch({ code: code.toUpperCase() })} />
                                )}
                                <label className="block text-xs font-semibold text-slate-600">
                                    {trWeb('web_text.commence_le_vide_tout_de_suite_f08c69', 'Commence le (vide = tout de suite)')} <input type="datetime-local" disabled={disabled} value={toLocalInput(promo.starts_at)}
                                        onChange={(event) => patch({ starts_at: fromLocalInput(event.target.value) })}
                                        className={`${inputClass} mt-1`} />
                                </label>
                                <label className="block text-xs font-semibold text-slate-600">
                                    {trWeb('web_text.se_termine_le_vide_sans_fin_f47803', 'Se termine le (vide = sans fin)')} <input type="datetime-local" disabled={disabled} value={toLocalInput(promo.ends_at)}
                                        onChange={(event) => patch({ ends_at: fromLocalInput(event.target.value) })}
                                        className={`${inputClass} mt-1`} />
                                </label>
                                <NumField label={t('shipping_promos.min_subtotal')} value={promo.min_subtotal} onChange={(min_subtotal) => patch({ min_subtotal })} />
                                <NumField label={t('shipping_promos.min_quantity')} value={promo.min_quantity} onChange={(min_quantity) => patch({ min_quantity })} />
                                <NumField label={t('shipping_promos.usage_limit_total')} value={promo.usage_limit_total} onChange={(usage_limit_total) => patch({ usage_limit_total })} />
                                <NumField label={t('shipping_promos.usage_limit_customer')} value={promo.usage_limit_per_customer} onChange={(usage_limit_per_customer) => patch({ usage_limit_per_customer })} />
                                <ChoiceList label={trWeb('web_text.produits_concernes_70ba3d', 'Produits concernés')} help="Aucun produit coché et aucune catégorie cochée = toute la boutique."
                                    options={productChoices} selected={promo.product_ids} disabled={disabled}
                                    onChange={(product_ids) => patch({ product_ids })} />
                                <ChoiceList label={trWeb('web_text.categories_concernees_a40ee5', 'Catégories concernées')} help="Tous les produits de la catégorie sont concernés."
                                    options={categoryChoices} selected={promo.category_ids} disabled={disabled}
                                    onChange={(category_ids) => patch({ category_ids })} />
                            </div>
                            <div className="flex flex-wrap gap-4">
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                                    <input type="checkbox" disabled={disabled} checked={promo.combinable}
                                        onChange={(event) => patch({ combinable: event.target.checked })} />
                                    {t('shipping_promos.combinable')}
                                </label>
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                                    <input type="checkbox" disabled={disabled} checked={promo.enabled}
                                        onChange={(event) => patch({ enabled: event.target.checked })} />
                                    {t('shipping_promos.rate_enabled')}
                                </label>
                                {promo.usage_count != null && (
                                    <span className="text-xs text-slate-500">{t('shipping_promos.usage_count', { count: promo.usage_count })}</span>
                                )}
                            </div>
                        </div>
                    );
                })}
                <button type="button" disabled={disabled}
                    onClick={() => setPromotions([...promotions, newPromotion()])}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 disabled:opacity-40">
                    <Plus className="h-4 w-4" />{t('shipping_promos.add_promotion')}
                </button>
                <div>
                    <button type="button" disabled={disabled || saving === 'promotions' || JSON.stringify(promotions) === savedPromotions} onClick={() => void savePromotions()}
                        className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                        {saving === 'promotions' ? t('shipping_promos.saving') : t('shipping_promos.save_promotions')}
                    </button>
                </div>
                {stats && (
                    <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                        <p className="font-bold">{t('shipping_promos.stats_title')}</p>
                        <p className="mt-1 text-xs leading-5">
                            {t('shipping_promos.stats_line', {
                                orders: stats.orders,
                                promoOrders: stats.promo_orders,
                                discount: stats.discount_total,
                                average: stats.average_cart ?? '—',
                                averagePromo: stats.average_cart_with_promo ?? '—',
                            })}
                        </p>
                        {stats.promotions.map((row) => (
                            <p key={row.promotion_id || row.title} className="text-xs">
                                {row.title}{row.code ? ` (${row.code})` : ''} : {row.usage_count} · -{row.discount_total}
                            </p>
                        ))}
                        {stats.delivery_modes.map((row) => (
                            <p key={row.mode} className="text-xs">{row.mode} : {row.orders}</p>
                        ))}
                    </div>
                )}
            </Section>}
        </div>
    );
}
