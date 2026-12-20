'use client';

// Marketing : un choix de canaux, comme les connecteurs. Chaque carte dit
// l'état et propose un seul geste ; la technique vit dans « Réglages avancés ».
// Aucun pixel Stockman, aucune publicité facturée par Stockman.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';
import AdsCampaignsPanel from './AdsCampaignsPanel';

type Props = {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const inputClass = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary';
const CHANNEL_USE: Record<string, string> = {
    meta: 'Publicités Facebook et Instagram vers votre boutique.',
    google: 'Publicités Google et mesure de vos visites.',
    tiktok: 'Publicités TikTok vers votre boutique.',
    snap: 'Publicités Snapchat vers votre boutique.',
    whatsapp: 'Vendre et relancer depuis votre numéro WhatsApp.',
};
// Même validation que le serveur : un pseudo n'est jamais un pixel.
const validPixelId = (channel: string, value: any) => {
    const text = String(value || '').trim();
    if (!text) return false;
    if (channel === 'google') return /^G-[A-Z0-9]{4,20}$/i.test(text) || /^AW-\d{6,15}$/i.test(text);
    if (channel === 'meta') return /^\d{5,25}$/.test(text);
    if (channel === 'tiktok') return /^[A-Za-z0-9]{10,40}$/.test(text);
    if (channel === 'snap') return /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(text);
    return false;
};
const TARGET_COUNTRIES = [{ code: 'SN', label: 'Sénégal' }, { code: 'FR', label: 'France' }];
const ASSET_LABELS: Record<string, string> = {
    ad_account: 'Compte publicitaire', pixel: 'Pixel', catalog: 'Catalogue',
    business: 'Portefeuille business', ga4_property: 'Propriété GA4',
    ga4_account: 'Compte GA4', google_ads_account: 'Compte Google Ads',
    merchant_account: 'Compte Merchant Center',
};

export default function MarketingSettingsPanel({ canEdit, readOnlyMessage, onNotice }: Props) {
    const [report, setReport] = useState<any>(null);
    const [draft, setDraft] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});
    const [openChannel, setOpenChannel] = useState<string | null>(null);
    const [openSection, setOpenSection] = useState<string | null>(null);
    const [loadError, setLoadError] = useState(false);
    const savedDraftRef = useRef('');

    const load = useCallback(async () => {
        try {
            const data = await ecommerceApi.getMarketingAnalytics(30);
            setReport(data);
            setLoadError(false);
            // Ne jamais écraser une saisie non enregistrée lors d'un rechargement.
            setDraft((current: any) => {
                if (!current || JSON.stringify(current) === savedDraftRef.current) {
                    savedDraftRef.current = JSON.stringify(data.settings);
                    return JSON.parse(JSON.stringify(data.settings));
                }
                return current;
            });
        } catch (error: any) {
            setLoadError(true);
            onNotice('error', error?.message || 'Marketing indisponible.');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { void load(); }, [load]);

    if (!report || !draft) return loadError ? (
        <div className="space-y-3">
            <p className="text-sm text-slate-300">Marketing indisponible.</p>
            <button type="button" onClick={() => void load()} className="min-h-11 rounded-xl bg-primary px-4 py-2.5 font-black text-white">Réessayer</button>
        </div>
    ) : <p className="text-sm text-slate-300">Chargement…</p>;

    const channelDraft = (channel: string) =>
        draft.channels.find((item: any) => item.channel === channel) || {};
    const patchChannel = (channel: string, patch: any) => setDraft((current: any) => ({
        ...current,
        channels: current.channels.map((item: any) => item.channel === channel ? { ...item, ...patch } : item),
    }));

    const act = async (run: () => Promise<any>, message: string) => {
        setBusy(true);
        try { await run(); onNotice('success', message); await load(); }
        catch (error: any) { onNotice('error', error?.message || 'Action impossible.'); }
        finally { setBusy(false); }
    };

    const save = async () => {
        const invalid = draft.channels.find((item: any) => item.channel !== 'whatsapp' && item.id && !validPixelId(item.channel, item.id));
        if (invalid) { onNotice('error', `Code ${invalid.label_fr} invalide : ${invalid.manual_guide?.format_fr || 'vérifiez le code, ce n’est pas un pseudo.'}`); return; }
        setBusy(true);
        try {
            const channels: Record<string, any> = {};
            draft.channels.forEach((item: any) => {
                if (item.channel === 'whatsapp') return;
                channels[item.channel] = {
                    enabled: Boolean(item.enabled), id: item.id || null,
                    target_countries: String(item.target_countries_text ?? (item.target_countries || []).join(','))
                        .split(',').map((code: string) => code.trim().toUpperCase()).filter(Boolean),
                };
            });
            await ecommerceApi.updateMarketing({ channels, abandoned: draft.abandoned });
            onNotice('success', 'Réglages marketing enregistrés.');
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || 'Enregistrement impossible.');
        } finally { setBusy(false); }
    };

    const connections = report.settings.connections || [];
    const openCarts = (report.abandoned_carts || []).filter((cart: any) => cart.status === 'open');

    const channelState = (item: any, connection: any) => {
        if (!item.platform_enabled) return { text: 'Indisponible', className: 'text-slate-400' };
        if (item.availability?.status === 'unavailable') return { text: 'Indisponible dans votre pays', className: 'text-slate-400' };
        if (connection?.status === 'connected' || (item.enabled && validPixelId(item.channel, item.id))) return { text: 'Connecté', className: 'text-emerald-300' };
        if (connection?.status === 'needs_selection') return { text: 'Choix du compte à terminer', className: 'text-amber-300' };
        if (connection?.status === 'needs_reconnect') return { text: 'À reconnecter', className: 'text-amber-300' };
        if (item.availability?.status === 'limited') return { text: 'Non connecté', className: 'text-slate-400' };
        return { text: 'Non connecté', className: 'text-slate-400' };
    };

    const cardClass = 'rounded-2xl border border-white/10 bg-white/[0.03] p-4';
    const primaryClass = 'min-h-11 rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
    const secondaryClass = 'min-h-11 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

    return (
        <div className="space-y-4">
            {!canEdit && readOnlyMessage && <p className="text-sm font-semibold text-amber-200">{readOnlyMessage}</p>}

            <div className="grid gap-4 lg:grid-cols-2">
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
          // Défaut intelligent : un seul compte de ce type = déjà choisi.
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
                                    <h4 className="font-black text-white">{item.label_fr}</h4>
                                    <p className="mt-1 text-sm text-slate-300">{CHANNEL_USE[item.channel] || ''}</p>
                                </div>
                                <span className={`shrink-0 text-xs font-black ${state.className}`}>{state.text}</span>
                            </div>
                            {!unavailable && (
                                <button type="button" aria-expanded={open}
                                    aria-label={`${open ? 'Fermer' : state.text === 'Connecté' ? 'Gérer' : 'Connecter'} ${item.label_fr}`}
                                    onClick={() => setOpenChannel(open ? null : item.channel)}
                                    className={`mt-3 ${open ? secondaryClass : primaryClass}`}>
                                    {open ? 'Fermer' : state.text === 'Connecté' ? 'Gérer' : 'Connecter'}
                                </button>
                            )}
                            {open && (
                                <div className="mt-4 space-y-4">
                                    {(item.journey_fr || []).map((step: string) => <p key={step} className="text-sm leading-6 text-slate-300">{step}</p>)}
                                    <p className="text-sm leading-6 text-slate-300">{item.availability?.note_fr}</p>
                                    {connection && (
                                        <div className="space-y-3">
                                            <p className="text-sm text-slate-300">Vous payez la plateforme directement. Stockman ne facture pas la publicité.</p>
                                            {connection.blocked_reason_fr && connection.status === 'not_connected' && (
                                                <p className="text-sm text-amber-200">{connection.blocked_reason_fr}</p>
                                            )}
                                            <div className="flex flex-wrap items-center gap-2">
                                                {connection.can_connect ? <button type="button" disabled={!canEdit || busy}
                                                    onClick={() => void act(async () => {
                                                        const result = await ecommerceApi.startAdsConnection(connection.provider, 'web');
                                                        window.location.assign(result.authorization_url);
                                                    }, 'Redirection vers la plateforme…')}
                                                    className={primaryClass}>
                                                    {connection.status === 'not_connected' ? `Connecter mon compte ${item.label_fr.split(' ')[0]}` : 'Reconnecter'}
                                                </button> : (
                                                    <p className="text-sm text-amber-200">Connexion en un clic pas encore ouverte par Stockman pour cette plateforme. En attendant, vous pouvez saisir le code de mesure vous-même, guidé ci-dessous, ou vendre par WhatsApp et le partage.</p>
                                                )}
                                                {connection.status === 'connected' && (
                                                    <button type="button" onClick={() => setOpenSection('campaigns')} className={primaryClass}>
                                                        Préparer une publicité
                                                    </button>
                                                )}
                                                {connection.status !== 'not_connected' && (
                                                    <button type="button" disabled={!canEdit || busy}
                                                        onClick={() => void act(
                                                            () => ecommerceApi.disconnectAdsConnection(connection.provider),
                                                            'Compte déconnecté.')}
                                                        className="min-h-11 px-3 text-sm font-bold text-slate-300 disabled:opacity-50">
                                                        Déconnecter
                                                    </button>
                                                )}
                                            </div>
                                            {types.length > 0 && (
                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    {types.map((type) => (
                                                        <label key={type} className="text-sm text-slate-300">
                                                            {ASSET_LABELS[type] || type}
                                                            <select value={chosen[type] || ''} disabled={!canEdit}
                                                                onChange={(event) => setAssetDraft((current) => ({
                                                                    ...current,
                                                                    [connection.provider]: { ...chosen, [type]: event.target.value },
                                                                }))}
                                                                className={`${inputClass} mt-1`}>
                                                                <option value="">Ne pas choisir</option>
                                                                {(connection.candidates || []).filter((entry: any) => entry.type === type)
                                                                    .map((entry: any) => (
                                                                        <option key={`${entry.type}-${entry.id}`} value={entry.id}>{entry.name}</option>
                                                                    ))}
                                                            </select>
                                                        </label>
                                                    ))}
                                                    <button type="button" disabled={!canEdit || busy}
                                                        onClick={() => void act(
                                                            () => ecommerceApi.selectAdsConnectionAssets(connection.provider, chosen),
                                                            'Compte choisi pour votre boutique.')}
                                                        className={`${secondaryClass} self-end`}>
                                                        Utiliser ces comptes
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    {item.channel === 'whatsapp' ? (
                                        <p className="text-sm text-slate-300">Vos liens WhatsApp utilisent le numéro de vos coordonnées. Les relances se règlent plus bas.</p>
                                    ) : (
                                        <details className="rounded-xl border border-white/10 p-3">
                                            <summary className="min-h-11 cursor-pointer py-2 font-bold text-primary">Je préfère saisir le code moi-même</summary>
                                            <div className="mt-2 space-y-3">
                                                <p className="text-sm text-slate-300">Repli seulement : la connexion du compte installe la mesure toute seule. Ici, collez le code de mesure de votre compte. {item.manual_guide?.format_fr}</p>
                                                <p className="text-sm text-slate-300">Où le trouver : {item.manual_guide?.where_fr}</p>
                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <label className="text-sm text-slate-300">
                                                        Code de mesure (pixel)
                                                        <input value={manual.id || ''} disabled={!canEdit}
                                                            onChange={(event) => patchChannel(item.channel, { id: event.target.value })}
                                                            placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du compte'}
                                                            className={`${inputClass} mt-1`} />
                                                    </label>
                                                    <div className="text-sm text-slate-300">
                                                        Pays où montrer vos publicités
                                                        <div className="mt-1 flex flex-wrap gap-2">
                                                            {TARGET_COUNTRIES.map((country) => {
                                                                const selected = (manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country]).includes(country.code);
                                                                return (
                                                                    <button key={country.code} type="button" aria-pressed={selected} disabled={!canEdit}
                                                                        onClick={() => patchChannel(item.channel, {
                                                                            target_countries: selected
                                                                                ? (manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country]).filter((code: string) => code !== country.code)
                                                                                : [...(manual.target_countries?.length ? manual.target_countries : [item.availability?.shop_country].filter(Boolean)), country.code],
                                                                            target_countries_text: undefined,
                                                                        })}
                                                                        className={selected ? primaryClass : secondaryClass}>
                                                                        {country.label}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                </div>
{manual.id && !validPixelId(item.channel, manual.id) && (
                                                    <p className="text-sm font-bold text-red-300">Ce code n’est pas valide. {item.manual_guide?.format_fr}</p>
                                                )}
                                                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-white">
                                                    <input type="checkbox"
                                                        checked={Boolean(manual.enabled) && validPixelId(item.channel, manual.id)}
                                                        disabled={!canEdit || !validPixelId(item.channel, manual.id)}
                                                        onChange={(event) => patchChannel(item.channel, { enabled: event.target.checked })} />
                                                    {validPixelId(item.channel, manual.id) ? 'Activer la mesure sur ma boutique' : 'Collez un code valide pour activer'}
                                                </label>
                                                {item.feed_url && (
                                                    <div className="text-sm text-slate-300">
                                                        <p className="font-semibold text-white">Lien du catalogue</p>
                                                        <p className="mt-1 break-all">{item.feed_url}</p>
                                                        <div className="mt-2 flex flex-wrap items-center gap-2">
                                                            <button type="button" className={secondaryClass}
                                                                onClick={() => { void navigator.clipboard?.writeText(item.feed_url); onNotice('success', 'Lien du catalogue copié.'); }}>
                                                                Copier le lien
                                                            </button>
                                                            <button type="button" disabled={!canEdit || busy}
                                                                onClick={() => void act(() => ecommerceApi.regenerateMarketingFeed(), 'Catalogue régénéré : copiez le nouveau lien.')}
                                                                className="min-h-11 px-3 text-sm font-bold text-slate-300 disabled:opacity-50">
                                                                Régénérer le catalogue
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

            <section aria-label="Paniers abandonnés" className={cardClass}>
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h4 className="font-black text-white">Paniers abandonnés</h4>
                        <p className="mt-1 text-sm text-slate-300">Relancer les clients qui n’ont pas terminé leur commande.</p>
                    </div>
                    <span className="shrink-0 text-xs font-black text-slate-400">
                        {draft.abandoned.enabled ? `Activées${openCarts.length ? ` · ${openCarts.length} en attente` : ''}` : 'Désactivées'}
                    </span>
                </div>
                <button type="button" aria-expanded={openSection === 'abandoned'}
                    onClick={() => setOpenSection(openSection === 'abandoned' ? null : 'abandoned')}
                    className={`mt-3 ${openSection === 'abandoned' ? secondaryClass : primaryClass}`}>
                    {openSection === 'abandoned' ? 'Fermer' : 'Configurer'}
                </button>
                {openSection === 'abandoned' && (
                    <div className="mt-4 space-y-4">
                        <p className="text-sm text-slate-300">Clients consentants seulement. Arrêt dès la commande, STOP respecté.</p>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-white">
                                <input type="checkbox" checked={Boolean(draft.abandoned.enabled)} disabled={!canEdit}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, enabled: event.target.checked } })} />
                                Activer les relances
                            </label>
                            <label className="flex min-h-11 items-center gap-2 text-sm text-white">
                                <input type="checkbox" checked={Boolean(draft.abandoned.email) && Boolean(draft.abandoned.enabled)}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, email: event.target.checked } })} />
                                Par e-mail
                            </label>
                            <label className="flex min-h-11 items-center gap-2 text-sm text-white">
                                <input type="checkbox" checked={Boolean(draft.abandoned.whatsapp) && Boolean(draft.abandoned.enabled)}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, whatsapp: event.target.checked } })} />
                                Par WhatsApp (depuis mon numéro)
                            </label>
                            <label className="text-sm text-slate-300">
                                Délai avant relance (heures)
                                <input type="number" min={1} max={168} value={draft.abandoned.delay_hours}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Number(event.target.value) } })}
                                    className={`${inputClass} mt-1`} />
                            </label>
                            <label className="text-sm text-slate-300">
                                Relances maximum par panier
                                <input type="number" min={1} max={3} value={draft.abandoned.max_reminders}
                                    disabled={!canEdit || !draft.abandoned.enabled}
                                    onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Number(event.target.value) } })}
                                    className={`${inputClass} mt-1`} />
                            </label>
                        </div>
                        <button type="button" disabled={!canEdit || busy || !draft.abandoned.enabled}
                            onClick={() => void act(() => ecommerceApi.dispatchAbandonedCarts(), 'Relances dues traitées.')}
                            className={secondaryClass}>
                            Envoyer les relances dues maintenant
                        </button>
                        {openCarts.map((cart: any) => (
                            <div key={cart.cart_id} className="border-t border-white/10 pt-3 text-sm text-slate-300">
                                <p className="font-bold text-white">{cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}</p>
                                <p>{(cart.items || []).map((entry: any) => `${entry.product_name} x${entry.quantity}`).join(', ')}</p>
                                <p>Relances envoyées : {cart.reminders_sent}</p>
                                {cart.whatsapp_link && (
                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                        <a href={cart.whatsapp_link} target="_blank" rel="noreferrer"
                                            className="inline-flex min-h-11 items-center rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white">
                                            Relancer sur WhatsApp
                                        </a>
                                        <button type="button" disabled={!canEdit || busy}
                                            onClick={() => void act(() => ecommerceApi.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}
                                            className="min-h-11 px-3 text-sm font-bold text-slate-300 disabled:opacity-50">
                                            Marquer comme envoyée
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section aria-label="Campagnes guidées" className={cardClass}>
                <h4 className="font-black text-white">Campagnes guidées</h4>
                <p className="mt-1 text-sm text-slate-300">Préparer une publicité, puis la lancer sur la plateforme.</p>
                <button type="button" aria-expanded={openSection === 'campaigns'}
                    onClick={() => setOpenSection(openSection === 'campaigns' ? null : 'campaigns')}
                    className={`mt-3 ${openSection === 'campaigns' ? secondaryClass : primaryClass}`}>
                    {openSection === 'campaigns' ? 'Fermer' : 'Préparer une campagne'}
                </button>
                {openSection === 'campaigns' && (
                    <div className="mt-4"><AdsCampaignsPanel canEdit={canEdit} onNotice={onNotice} /></div>
                )}
            </section>

            <button type="button" onClick={() => window.dispatchEvent(new Event('ecommerce:open-stats'))}
                className="min-h-11 px-3 text-sm font-black text-primary">
                Voir mes statistiques
            </button>

            {JSON.stringify(draft) !== JSON.stringify(report.settings) && (
                <div>
                    <button type="button" disabled={!canEdit || busy} onClick={() => void save()}
                        className="btn-primary min-h-11 rounded-2xl px-6 py-3 font-black disabled:opacity-50">
                        Enregistrer les modifications
                    </button>
                </div>
            )}
        </div>
    );
}
