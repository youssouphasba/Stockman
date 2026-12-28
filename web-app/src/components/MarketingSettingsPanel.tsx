'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';
import AdsCampaignsPanel from './AdsCampaignsPanel';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const CHANNEL_USE: Record<string, string> = {
    meta: 'Publicités Facebook et Instagram vers votre boutique ou WhatsApp.',
    google: 'Publicités Google et mesure de vos visites.',
    tiktok: 'Publicités TikTok vers votre boutique.',
    snap: 'Publicités Snapchat vers votre boutique.',
    whatsapp: 'Vendre et relancer depuis votre numéro WhatsApp.',
};

export const validPixelId = (channel: string, value: any) => {
    const text = String(value || '').trim();
    if (!text) return false;
    if (channel === 'google') return /^G-[A-Z0-9]{4,20}$/i.test(text) || /^AW-\d{6,15}$/i.test(text);
    if (channel === 'meta') return /^\d{5,25}$/.test(text);
    if (channel === 'tiktok') return /^[A-Za-z0-9]{10,40}$/.test(text);
    if (channel === 'snap') return /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(text);
    return false;
};

const TARGET_COUNTRIES = [
    { code: 'SN', label: 'Sénégal' },
    { code: 'FR', label: 'France' },
];

const ASSET_LABELS: Record<string, string> = {
    ad_account: 'Compte publicitaire',
    page: 'Page Facebook (diffuseur)',
    instagram_account: 'Compte Instagram lié',
    pixel: 'Pixel de suivi',
    catalog: 'Catalogue produits',
    business: 'Portefeuille Business',
    ga4_property: 'Propriété GA4',
    ga4_account: 'Compte GA4',
    google_ads_account: 'Compte Google Ads',
    merchant_account: 'Compte Merchant Center',
};

const inputClass = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary';

export default function MarketingSettingsPanel({ canEdit, readOnlyMessage, onNotice }: Props) {
    useTranslation();
    const [report, setReport] = useState<any>(null);
    const [draft, setDraft] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    const [activeTab, setActiveTab] = useState<'campaigns' | 'connections' | 'abandoned'>('campaigns');
    const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});
    const [openChannel, setOpenChannel] = useState<string | null>(null);
    const [loadError, setLoadError] = useState(false);
    const savedDraftRef = useRef('');

    const load = useCallback(async () => {
        try {
            const data = await ecommerceApi.getMarketingAnalytics(30);
            setReport(data);
            setLoadError(false);
            setDraft((current: any) => {
                if (!current || JSON.stringify(current) === savedDraftRef.current) {
                    savedDraftRef.current = JSON.stringify(data.settings);
                    return JSON.parse(JSON.stringify(data.settings));
                }
                return current;
            });
        } catch (error: any) {
            setLoadError(true);
            onNotice('error', error?.message || trWeb('web_text.marketing_indisponible_eb267a', 'Marketing indisponible.'));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { void load(); }, [load]);

    if (!report || !draft) {
        return loadError ? (
            <div className="space-y-3">
                <p className="text-sm text-slate-300">{trWeb('web_text.marketing_indisponible_eb267a', 'Marketing indisponible.')}</p>
                <button
                    type="button"
                    onClick={() => void load()}
                    className="min-h-11 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-bold text-white"
                >
                    {trWeb('web_text.reessayer_3187a6', 'Réessayer')}
                </button>
            </div>
        ) : (
            <p className="text-sm text-slate-300">{trWeb('web_text.chargement_e2003a', 'Chargement…')}</p>
        );
    }

    const patchChannel = (channel: string, patch: any) => setDraft((current: any) => ({
        ...current,
        channels: current.channels.map((item: any) => item.channel === channel ? { ...item, ...patch } : item),
    }));

    const channelDraft = (channel: string) => draft.channels.find((item: any) => item.channel === channel) || {};

    const act = async (run: () => Promise<any>, message: string) => {
        setBusy(true);
        try { await run(); onNotice('success', message); await load(); }
        catch (error: any) { onNotice('error', error?.message || 'Action impossible.'); }
        finally { setBusy(false); }
    };

    const save = () => {
        const invalid = draft.channels.find((item: any) => item.channel !== 'whatsapp' && item.id && !validPixelId(item.channel, item.id));
        if (invalid) {
            onNotice('error', `Code ${invalid.label_fr} invalide : ${invalid.manual_guide?.format_fr || 'vérifiez le code, ce n’est pas un pseudo.'}`);
            return;
        }
        void act(async () => {
            const channels: Record<string, any> = {};
            draft.channels.forEach((item: any) => {
                if (item.channel === 'whatsapp') return;
                channels[item.channel] = {
                    enabled: Boolean(item.enabled),
                    id: item.id || null,
                    target_countries: String(item.target_countries_text ?? (item.target_countries || []).join(','))
                        .split(',').map((code: string) => code.trim().toUpperCase()).filter(Boolean),
                };
            });
            await ecommerceApi.updateMarketing({ channels, abandoned: draft.abandoned });
        }, 'Réglages marketing enregistrés.');
    };

    const connections = report.settings.connections || [];
    const openCarts = (report.abandoned_carts || []).filter((cart: any) => cart.status === 'open');
    const connectedCount = draft.channels.filter((item: any) => {
        const conn = connections.find((entry: any) => entry.provider === item.channel);
        return conn?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id));
    }).length;

    const channelState = (item: any, connection: any) => {
        if (!item.platform_enabled) return { text: 'Indisponible', className: 'text-slate-400' };
        if (item.availability?.status === 'unavailable') return { text: 'Indisponible dans votre pays', className: 'text-slate-400' };
        if (connection?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id))) return { text: 'Connecté', className: 'text-emerald-300' };
        if (connection?.status === 'needs_selection') return { text: 'Choix du compte à terminer', className: 'text-amber-300' };
        if (connection?.status === 'needs_reconnect') return { text: 'À reconnecter', className: 'text-amber-300' };
        return { text: 'Non connecté', className: 'text-slate-400' };
    };

    const cardClass = 'rounded-2xl border border-white/10 bg-white/[0.03] p-4';
    const primaryClass = 'min-h-10 rounded-xl bg-primary px-4 py-2 text-xs font-black text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
    const secondaryClass = 'min-h-10 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

    return (
        <div className="space-y-4">
            {!canEdit && readOnlyMessage && <p className="text-sm font-semibold text-amber-200">{readOnlyMessage}</p>}

            {/* Navigation par onglets compacts */}
            <div role="tablist" className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-1">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'campaigns'}
                    onClick={() => setActiveTab('campaigns')}
                    className={`rounded-xl px-3 py-2.5 text-xs font-black transition-colors ${activeTab === 'campaigns' ? 'bg-primary text-white' : 'text-slate-300 hover:bg-white/[0.06]'}`}
                >
                    Publicités
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'connections'}
                    onClick={() => setActiveTab('connections')}
                    className={`rounded-xl px-3 py-2.5 text-xs font-black transition-colors ${activeTab === 'connections' ? 'bg-primary text-white' : 'text-slate-300 hover:bg-white/[0.06]'}`}
                >
                    Comptes & Pixels{connectedCount > 0 ? ` (${connectedCount})` : ''}
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'abandoned'}
                    onClick={() => setActiveTab('abandoned')}
                    className={`rounded-xl px-3 py-2.5 text-xs font-black transition-colors ${activeTab === 'abandoned' ? 'bg-primary text-white' : 'text-slate-300 hover:bg-white/[0.06]'}`}
                >
                    Relances{openCarts.length > 0 ? ` (${openCarts.length})` : ''}
                </button>
            </div>

            {/* ONGLET 1 : PUBLICITÉS */}
            {activeTab === 'campaigns' && (
                <AdsCampaignsPanel
                    canEdit={canEdit}
                    onNotice={onNotice}
                    onOpenConnections={(providerKey) => {
                        setActiveTab('connections');
                        setOpenChannel(providerKey || 'meta');
                    }}
                />
            )}

            {/* ONGLET 2 : COMPTES & PIXELS */}
            {activeTab === 'connections' && (
                <div className="space-y-4">
                    <div className="grid gap-3 lg:grid-cols-2">
                        {draft.channels.map((item: any) => {
                            const connection = connections.find((entry: any) => entry.provider === item.channel);
                            const state = channelState(item, connection);
                            const unavailable = item.availability?.status === 'unavailable' || !item.platform_enabled;
                            const open = openChannel === item.channel;
                            const types = connection
                                ? Array.from(new Set((connection.candidates || []).map((entry: any) => entry.type))) as string[]
                                : [];
                            const chosen = (() => {
                                if (!connection) return {};
                                const base = { ...(connection.selected || {}), ...(assetDraft[connection.provider] || {}) };
                                types.forEach((type) => {
                                    const candidates = (connection.candidates || []).filter((entry: any) => entry.type === type);
                                    if (!base[type] && candidates.length === 1) base[type] = candidates[0].id;
                                });
                                return base;
                            })();
                            const manual = channelDraft(item.channel);

                            return (
                                <section key={item.channel} aria-label={item.label_fr} className={`${cardClass} ${open ? 'lg:col-span-2' : ''}`}>
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h4 className="text-sm font-black text-white">{item.label_fr}</h4>
                                            <p className="mt-0.5 text-xs text-slate-300">{CHANNEL_USE[item.channel] || ''}</p>
                                        </div>
                                        <span className={`shrink-0 text-xs font-black ${state.className}`}>{state.text}</span>
                                    </div>

                                    {!unavailable && (
                                        <button
                                            type="button"
                                            aria-expanded={open}
                                            onClick={() => setOpenChannel(open ? null : item.channel)}
                                            className={`mt-3 ${open ? secondaryClass : primaryClass}`}
                                        >
                                            {open ? 'Fermer' : state.text === 'Connecté' ? 'Gérer' : 'Connecter'}
                                        </button>
                                    )}

                                    {open && (
                                        <div className="mt-4 space-y-3 border-t border-white/10 pt-3">
                                            {(item.journey_fr || []).length > 0 && (
                                                <p className="text-xs font-semibold text-slate-400">{(item.journey_fr || []).join(' · ')}</p>
                                            )}
                                            {item.availability?.note_fr && (
                                                <p className="text-xs leading-5 text-slate-300">{item.availability.note_fr}</p>
                                            )}

                                            {connection && (
                                                <div className="space-y-3">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {connection.can_connect ? (
                                                            <button
                                                                type="button"
                                                                disabled={!canEdit || busy}
                                                                onClick={() => void act(async () => {
                                                                    const result = await ecommerceApi.startAdsConnection(connection.provider, 'web');
                                                                    window.location.assign(result.authorization_url);
                                                                }, 'Redirection vers la plateforme…')}
                                                                className={primaryClass}
                                                            >
                                                                {connection.status === 'not_connected'
                                                                    ? `Connecter mon compte ${item.label_fr.split(' ')[0]}`
                                                                    : 'Reconnecter mon compte'}
                                                            </button>
                                                        ) : (
                                                            <p className="rounded-xl border border-sky-400/25 bg-sky-500/[0.07] px-3.5 py-2.5 text-xs leading-5 text-sky-100">
                                                                {connection.blocked_reason_fr || 'Connectez votre Pixel et votre flux catalogue ci-dessous en 1 minute.'}
                                                            </p>
                                                        )}

                                                        {connection.status === 'connected' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setActiveTab('campaigns')}
                                                                className={primaryClass}
                                                            >
                                                                Préparer une publicité
                                                            </button>
                                                        )}

                                                        {connection.provider === 'meta' && connection.status === 'connected' && Boolean(chosen.catalog) && (
                                                            <button
                                                                type="button"
                                                                disabled={!canEdit || busy}
                                                                onClick={() => void act(
                                                                    () => ecommerceApi.syncMetaCatalog(),
                                                                    'Catalogue synchronisé avec Meta (mise à jour horaire automatique).',
                                                                )}
                                                                className={secondaryClass}
                                                            >
                                                                Synchroniser mon catalogue sur Meta
                                                            </button>
                                                        )}

                                                        {connection.status !== 'not_connected' && (
                                                            <button
                                                                type="button"
                                                                disabled={!canEdit || busy}
                                                                onClick={() => void act(
                                                                    () => ecommerceApi.disconnectAdsConnection(connection.provider),
                                                                    'Compte déconnecté.',
                                                                )}
                                                                className="px-3 py-2 text-xs font-bold text-slate-400 hover:text-rose-300 disabled:opacity-50"
                                                            >
                                                                Déconnecter
                                                            </button>
                                                        )}
                                                    </div>

                                                    {types.length > 0 && (
                                                        <div className="grid gap-3 rounded-xl border border-white/10 bg-slate-950/50 p-3.5 sm:grid-cols-2">
                                                            {types.map((type) => (
                                                                <label key={type} className="text-xs font-semibold text-slate-300">
                                                                    {ASSET_LABELS[type] || type}
                                                                    <select
                                                                        value={chosen[type] || ''}
                                                                        disabled={!canEdit}
                                                                        onChange={(event) => setAssetDraft((current) => ({
                                                                            ...current,
                                                                            [connection.provider]: { ...chosen, [type]: event.target.value },
                                                                        }))}
                                                                        className={`${inputClass} mt-1`}
                                                                    >
                                                                        <option value="">Choisir…</option>
                                                                        {(connection.candidates || [])
                                                                            .filter((entry: any) => entry.type === type)
                                                                            .map((entry: any) => (
                                                                                <option key={`${entry.type}-${entry.id}`} value={entry.id}>{entry.name}</option>
                                                                            ))}
                                                                    </select>
                                                                </label>
                                                            ))}
                                                            <div className="flex items-end">
                                                                <button
                                                                    type="button"
                                                                    disabled={!canEdit || busy}
                                                                    onClick={() => void act(
                                                                        () => ecommerceApi.selectAdsConnectionAssets(connection.provider, chosen),
                                                                        'Comptes enregistrés pour vos publicités.',
                                                                    )}
                                                                    className={primaryClass}
                                                                >
                                                                    Enregistrer ces comptes
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {item.channel === 'whatsapp' ? (
                                                <p className="text-xs text-slate-300">
                                                    Vos liens publicitaires WhatsApp utilisent le numéro configuré dans vos Coordonnées.
                                                </p>
                                            ) : (
                                                <details className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                                                    <summary className="cursor-pointer py-1 text-xs font-bold text-primary">
                                                        Je préfère saisir le code moi-même
                                                    </summary>
                                                    <div className="mt-3 space-y-3">
                                                        <p className="text-xs leading-5 text-slate-300">
                                                            {item.manual_guide?.format_fr} {item.manual_guide?.where_fr ? `(${item.manual_guide.where_fr})` : ''}
                                                        </p>
                                                        <div className="grid gap-3 sm:grid-cols-2">
                                                            <label className="text-xs font-semibold text-slate-300">
                                                                Code de mesure (Pixel)
                                                                <input
                                                                    value={manual.id || ''}
                                                                    disabled={!canEdit}
                                                                    onChange={(event) => patchChannel(item.channel, { id: event.target.value })}
                                                                    placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du pixel'}
                                                                    className={`${inputClass} mt-1`}
                                                                />
                                                            </label>
                                                            <div className="text-xs font-semibold text-slate-300">
                                                                Pays où montrer vos publicités
                                                                <div className="mt-1 flex flex-wrap gap-2">
                                                                    {TARGET_COUNTRIES.map((country) => {
                                                                        const selected = (manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country]).includes(country.code);
                                                                        return (
                                                                            <button
                                                                                key={country.code}
                                                                                type="button"
                                                                                aria-pressed={selected}
                                                                                disabled={!canEdit}
                                                                                onClick={() => patchChannel(item.channel, {
                                                                                    target_countries: selected
                                                                                        ? (manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country]).filter((code: string) => code !== country.code)
                                                                                        : [...(manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country].filter(Boolean)), country.code],
                                                                                    target_countries_text: undefined,
                                                                                })}
                                                                                className={selected ? primaryClass : secondaryClass}
                                                                            >
                                                                                {country.label}
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {manual.id && !validPixelId(item.channel, manual.id) && (
                                                            <p className="text-xs font-bold text-rose-300">
                                                                Ce code n’est pas valide. {item.manual_guide?.format_fr}
                                                            </p>
                                                        )}

                                                        <label className="flex items-center gap-2 text-xs font-semibold text-white">
                                                            <input
                                                                type="checkbox"
                                                                checked={Boolean(manual.enabled) && validPixelId(item.channel, manual.id)}
                                                                disabled={!canEdit || !validPixelId(item.channel, manual.id)}
                                                                onChange={(event) => patchChannel(item.channel, { enabled: event.target.checked })}
                                                            />
                                                            {validPixelId(item.channel, manual.id) ? 'Activer le suivi sur ma boutique' : 'Collez un code valide pour activer'}
                                                        </label>

                                                        {item.feed_url && (
                                                            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs text-slate-300">
                                                                <p className="font-bold text-white">Flux catalogue synchronisé automatiquement</p>
                                                                <p className="mt-1 break-all font-mono text-[11px] text-slate-400">{item.feed_url}</p>
                                                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        className={secondaryClass}
                                                                        onClick={() => {
                                                                            void navigator.clipboard?.writeText(item.feed_url);
                                                                            onNotice('success', 'Lien du catalogue copié.');
                                                                        }}
                                                                    >
                                                                        Copier le flux catalogue
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={!canEdit || busy}
                                                                        onClick={() => void act(() => ecommerceApi.regenerateMarketingFeed(), 'Catalogue régénéré.')}
                                                                        className="px-2 py-1 text-xs font-bold text-slate-400 hover:text-white disabled:opacity-50"
                                                                    >
                                                                        Régénérer
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </details>
                                            )}
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ONGLET 3 : RELANCES & STATISTIQUES */}
            {activeTab === 'abandoned' && (
                <section aria-label="Paniers abandonnés" className={`${cardClass} space-y-4`}>
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h4 className="text-sm font-black text-white">Relances paniers abandonnés</h4>
                            <p className="mt-0.5 text-xs text-slate-300">
                                Relancez par WhatsApp ou e-mail les clients consentants qui n’ont pas finalisé leur commande.
                            </p>
                        </div>
                        <span className="text-xs font-black text-slate-400">
                            {draft.abandoned.enabled ? `Activées${openCarts.length ? ` · ${openCarts.length}` : ''}` : 'Désactivées'}
                        </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold text-white">
                            <input
                                type="checkbox"
                                checked={Boolean(draft.abandoned.enabled)}
                                disabled={!canEdit}
                                onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, enabled: event.target.checked } })}
                            />
                            Activer les relances
                        </label>
                        <label className="flex min-h-10 items-center gap-2 text-xs text-white">
                            <input
                                type="checkbox"
                                checked={Boolean(draft.abandoned.email) && Boolean(draft.abandoned.enabled)}
                                disabled={!canEdit || !draft.abandoned.enabled}
                                onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, email: event.target.checked } })}
                            />
                            Par e-mail
                        </label>
                        <label className="flex min-h-10 items-center gap-2 text-xs text-white">
                            <input
                                type="checkbox"
                                checked={Boolean(draft.abandoned.whatsapp) && Boolean(draft.abandoned.enabled)}
                                disabled={!canEdit || !draft.abandoned.enabled}
                                onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, whatsapp: event.target.checked } })}
                            />
                            Par WhatsApp (depuis mon numéro)
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <label className="text-xs text-slate-300">
                                Délai (heures)
                                <input
                                    type="number"
                                    min={1}
                                    max={168}
                                    value={draft.abandoned.delay_hours}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Number(event.target.value) } })}
                                    className={`${inputClass} mt-1`}
                                />
                            </label>
                            <label className="text-xs text-slate-300">
                                Max relances
                                <input
                                    type="number"
                                    min={1}
                                    max={3}
                                    value={draft.abandoned.max_reminders}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Number(event.target.value) } })}
                                    className={`${inputClass} mt-1`}
                                />
                            </label>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                            type="button"
                            disabled={!canEdit || busy || !draft.abandoned.enabled}
                            onClick={() => void act(() => ecommerceApi.dispatchAbandonedCarts(), 'Relances dues traitées.')}
                            className={secondaryClass}
                        >
                            Envoyer les relances dues maintenant
                        </button>
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new Event('ecommerce:open-stats'))}
                            className="text-xs font-black text-primary hover:underline"
                        >
                            Voir mes ventes attribuées par canal →
                        </button>
                    </div>

                    {openCarts.map((cart: any) => (
                        <div key={cart.cart_id} className="border-t border-white/10 pt-3 text-xs text-slate-300">
                            <p className="font-bold text-white">{cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}</p>
                            <p className="mt-0.5">{(cart.items || []).map((entry: any) => `${entry.product_name} x${entry.quantity}`).join(', ')}</p>
                            {cart.whatsapp_link && (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <a
                                        href={cart.whatsapp_link}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex min-h-9 items-center rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white"
                                    >
                                        Relancer sur WhatsApp
                                    </a>
                                    <button
                                        type="button"
                                        disabled={!canEdit || busy}
                                        onClick={() => void act(() => ecommerceApi.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}
                                        className="px-2 py-1 text-xs font-bold text-slate-300 disabled:opacity-50"
                                    >
                                        Marquer comme envoyée
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </section>
            )}

            {JSON.stringify(draft) !== JSON.stringify(report.settings) && (
                <div>
                    <button
                        type="button"
                        disabled={!canEdit || busy}
                        onClick={() => void save()}
                        className="btn-primary min-h-11 rounded-2xl px-6 py-2.5 text-sm font-black disabled:opacity-50"
                    >
                        Enregistrer les modifications
                    </button>
                </div>
            )}
        </div>
    );
}
