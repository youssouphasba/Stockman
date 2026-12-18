'use client';

// Marketing & suivi du commerçant : ses pixels, son flux catalogue, ses
// paniers abandonnés et son entonnoir de conversion. Stockman ne met aucun
// pixel plateforme dans la boutique et ne facture pas la publicité.
import React, { useCallback, useEffect, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';
import AdsCampaignsPanel from './AdsCampaignsPanel';

type Props = {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const inputClass = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary';
const FUNNEL: [string, string][] = [
    ['visits', 'Visites'], ['product_views', 'Fiches produit vues'], ['add_to_cart', 'Ajouts au panier'],
    ['checkout_started', 'Commandes commencées'], ['purchases', 'Commandes reçues'],
];

function show(value: any, suffix = '') {
    return value === null || value === undefined ? 'Inconnu' : `${value}${suffix}`;
}

export default function MarketingSettingsPanel({ canEdit, readOnlyMessage, onNotice }: Props) {
    const [report, setReport] = useState<any>(null);
    const [draft, setDraft] = useState<any>(null);
    const [days, setDays] = useState(30);
    const [busy, setBusy] = useState(false);
    const [assetDraft, setAssetDraft] = useState<Record<string, Record<string, string>>>({});

    const load = useCallback(async () => {
        try {
            const data = await ecommerceApi.getMarketingAnalytics(days);
            setReport(data);
            setDraft(JSON.parse(JSON.stringify(data.settings)));
        } catch (error: any) {
            onNotice('error', error?.message || 'Marketing & suivi indisponible.');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [days]);

    useEffect(() => { void load(); }, [load]);

    if (!report || !draft) return <p className="text-sm text-slate-300">Chargement du marketing et du suivi…</p>;

    const channelDraft = (channel: string) =>
        draft.channels.find((item: any) => item.channel === channel) || {};
    const patchChannel = (channel: string, patch: any) => setDraft((current: any) => ({
        ...current,
        channels: current.channels.map((item: any) => item.channel === channel ? { ...item, ...patch } : item),
    }));

    const save = async () => {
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

    const act = async (run: () => Promise<any>, message: string) => {
        setBusy(true);
        try { await run(); onNotice('success', message); await load(); }
        catch (error: any) { onNotice('error', error?.message || 'Action impossible.'); }
        finally { setBusy(false); }
    };

    const currency = report.currency || '';
    return (
        <div className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-6 text-slate-300">
                <p>{report.settings.priority_fr}</p>
                <p className="mt-2">{report.settings.cost_fr}</p>
                <p className="mt-2">
                    Disponibilités par pays vérifiées le 18 décembre 2026. Les pixels ne se chargent
                    qu&apos;après le consentement du visiteur, par finalité (mesure ou publicité).
                    Aucun script libre n&apos;est accepté : seuls les identifiants de vos comptes.
                </p>
                {!canEdit && readOnlyMessage && <p className="mt-2 font-semibold text-amber-200">{readOnlyMessage}</p>}
            </div>

            <section aria-label="Suivi de la boutique" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-black uppercase tracking-widest text-white">Suivi de la boutique</h4>
                    <select value={days} onChange={(event) => setDays(Number(event.target.value))} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white">
                        <option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option>
                    </select>
                </div>
                {report.data_quality?.note_fr && <p className="text-sm text-amber-200">{report.data_quality.note_fr}</p>}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    {FUNNEL.map(([key, label]) => (
                        <div key={key} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
                            <p className="mt-1 text-2xl font-black text-white">{show(report.funnel?.[key])}</p>
                        </div>
                    ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-white/10 p-4"><p className="text-xs text-slate-400">Chiffre des commandes</p><p className="mt-1 font-black text-white">{show(report.sales?.revenue, ` ${currency}`)}</p></div>
                    <div className="rounded-2xl border border-white/10 p-4"><p className="text-xs text-slate-400">Panier moyen</p><p className="mt-1 font-black text-white">{show(report.sales?.average_order, ` ${currency}`)}</p></div>
                    <div className="rounded-2xl border border-white/10 p-4"><p className="text-xs text-slate-400">Conversion visite → commande</p><p className="mt-1 font-black text-white">{show(report.sales?.conversion_rate, ' %')}</p></div>
                    <div className="rounded-2xl border border-white/10 p-4"><p className="text-xs text-slate-400">Clients nouveaux / récurrents</p><p className="mt-1 font-black text-white">{show(report.customers?.new)} / {show(report.customers?.recurring)}</p></div>
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                    <div>
                        <h5 className="text-sm font-bold text-white">Produits les plus commandés</h5>
                        {report.top_products?.length ? report.top_products.map((item: any) => (
                            <p key={item.product_id || item.name} className="mt-1 text-sm text-slate-300">{item.name} · {item.quantity} · {item.revenue} {currency}</p>
                        )) : <p className="mt-1 text-sm text-slate-400">Aucune commande sur la période.</p>}
                    </div>
                    <div>
                        <h5 className="text-sm font-bold text-white">Provenance des commandes (UTM)</h5>
                        {report.sources?.length ? report.sources.map((item: any) => (
                            <p key={item.source} className="mt-1 text-sm text-slate-300">{item.source} · {item.orders} commande(s)</p>
                        )) : <p className="mt-1 text-sm text-slate-400">Aucune commande sur la période.</p>}
                        {report.campaigns?.map((item: any) => (
                            <p key={item.campaign} className="mt-1 text-sm text-slate-400">Campagne {item.campaign} · {item.orders}</p>
                        ))}
                    </div>
                    <div>
                        <h5 className="text-sm font-bold text-white">Paniers abandonnés</h5>
                        <p className="mt-1 text-sm text-slate-300">
                            {report.abandoned?.open ?? 0} en attente · {report.abandoned?.recovered ?? 0} récupéré(s) · {report.abandoned?.reminders_sent ?? 0} relance(s) envoyée(s)
                        </p>
                    </div>
                </div>
            </section>


            <section aria-label="Connexions publicitaires en un clic" className="space-y-3">
                <h4 className="text-sm font-black uppercase tracking-widest text-white">Connecter vos comptes publicitaires</h4>
                <p className="text-sm leading-6 text-slate-300">
                    Connexion en un clic à votre propre compte Meta, Google ou TikTok, quand Stockman
                    l&apos;a ouverte après validation de la plateforme. Vous choisissez ensuite le compte,
                    le pixel ou le catalogue à utiliser. La saisie manuelle ci-dessous reste possible.
                </p>
                {(report.settings.connections || []).map((connection: any) => {
                    const types = Array.from(new Set((connection.candidates || []).map((item: any) => item.type))) as string[];
                    const chosen = assetDraft[connection.provider] || connection.selected || {};
                    return (
                        <div key={connection.provider} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="font-black text-white">{connection.label_fr}</p>
                                <span className="text-xs font-bold text-slate-300">
                                    {connection.status === 'connected' ? 'Connecté'
                                        : connection.status === 'needs_selection' ? 'Choix du compte à terminer'
                                        : connection.status === 'needs_reconnect' ? 'À reconnecter'
                                        : 'Non connecté'}
                                </span>
                            </div>
                            <p className="mt-1 text-sm leading-6 text-slate-300">{connection.availability?.note_fr}</p>
                            {connection.blocked_reason_fr && connection.status === 'not_connected' && (
                                <p className="mt-1 text-sm text-amber-200">{connection.blocked_reason_fr}</p>
                            )}
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button type="button" disabled={!canEdit || busy || !connection.can_connect}
                                    onClick={() => void act(async () => {
                                        const result = await ecommerceApi.startAdsConnection(connection.provider, 'web');
                                        window.location.assign(result.authorization_url);
                                    }, 'Redirection vers la plateforme…')}
                                    className="rounded-xl bg-primary px-4 py-2 font-black text-white disabled:opacity-50">
                                    {connection.status === 'not_connected' ? 'Connecter en un clic' : 'Reconnecter'}
                                </button>
                                {connection.status !== 'not_connected' && (
                                    <button type="button" disabled={!canEdit || busy}
                                        onClick={() => void act(
                                            () => ecommerceApi.disconnectAdsConnection(connection.provider),
                                            'Compte publicitaire déconnecté.')}
                                        className="rounded-xl border border-white/15 px-4 py-2 font-bold text-white disabled:opacity-50">
                                        Déconnecter
                                    </button>
                                )}
                            </div>
                            {types.length > 0 && (
                                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                    {types.map((type) => (
                                        <label key={type} className="text-sm text-slate-300">
                                            {type === 'ad_account' ? 'Compte publicitaire'
                                                : type === 'pixel' ? 'Pixel / dataset'
                                                : type === 'catalog' ? 'Catalogue'
                                                : type === 'business' ? 'Portefeuille business'
                                                : type === 'ga4_property' ? 'Propriété GA4'
                                                : type === 'ga4_account' ? 'Compte GA4'
                                                : type === 'google_ads_account' ? 'Compte Google Ads'
                                                : type === 'merchant_account' ? 'Compte Merchant Center' : type}
                                            <select value={chosen[type] || ''} disabled={!canEdit}
                                                onChange={(event) => setAssetDraft((current) => ({
                                                    ...current,
                                                    [connection.provider]: { ...chosen, [type]: event.target.value },
                                                }))}
                                                className={`${inputClass} mt-1`}>
                                                <option value="">Ne pas choisir</option>
                                                {(connection.candidates || []).filter((item: any) => item.type === type)
                                                    .map((item: any) => (
                                                        <option key={`${item.type}-${item.id}`} value={item.id}>
                                                            {item.name} ({item.id})
                                                        </option>
                                                    ))}
                                            </select>
                                        </label>
                                    ))}
                                    <button type="button" disabled={!canEdit || busy}
                                        onClick={() => void act(
                                            () => ecommerceApi.selectAdsConnectionAssets(connection.provider, chosen),
                                            'Compte publicitaire choisi pour votre boutique.')}
                                        className="self-end rounded-xl border border-white/15 px-4 py-3 font-black text-white disabled:opacity-50">
                                        Utiliser ces comptes
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
            </section>

            <AdsCampaignsPanel canEdit={canEdit} onNotice={onNotice} />

            <section aria-label="Pixels et canaux" className="space-y-3">
                <h4 className="text-sm font-black uppercase tracking-widest text-white">Vos pixels et canaux</h4>
                {draft.channels.map((item: any) => {
                    const availability = item.availability || {};
                    const unavailable = availability.status === 'unavailable' || !item.platform_enabled;
                    return (
                        <div key={item.channel} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="font-black text-white">{item.label_fr}</p>
                                <span className="text-xs font-bold text-slate-300">
                                    {!item.platform_enabled ? 'Coupé par Stockman'
                                        : availability.status === 'available' ? 'Disponible'
                                        : availability.status === 'limited' ? 'Disponible en partie' : 'Indisponible dans votre pays'}
                                </span>
                            </div>
                            <p className="mt-1 text-sm leading-6 text-slate-300">{availability.note_fr}</p>
                            {item.channel !== 'whatsapp' && !unavailable && (
                                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                    <label className="text-sm text-slate-300">
                                        Identifiant de votre pixel
                                        <input value={channelDraft(item.channel).id || ''} disabled={!canEdit}
                                            onChange={(event) => patchChannel(item.channel, { id: event.target.value })}
                                            placeholder={item.channel === 'google' ? 'G-… ou AW-…' : 'Identifiant du compte'}
                                            className={`${inputClass} mt-1`} />
                                    </label>
                                    <label className="text-sm text-slate-300">
                                        Pays ciblés (codes, ex. SN, FR)
                                        <input value={channelDraft(item.channel).target_countries_text ?? (item.target_countries || []).join(', ')}
                                            disabled={!canEdit}
                                            onChange={(event) => patchChannel(item.channel, { target_countries_text: event.target.value })}
                                            className={`${inputClass} mt-1`} />
                                    </label>
                                    <label className="flex items-center gap-2 text-sm font-semibold text-white">
                                        <input type="checkbox" checked={Boolean(channelDraft(item.channel).enabled)} disabled={!canEdit}
                                            onChange={(event) => patchChannel(item.channel, { enabled: event.target.checked })} />
                                        Activer ce pixel sur ma boutique (après consentement du visiteur)
                                    </label>
                                </div>
                            )}
                            {item.feed_url && (
                                <div className="mt-3 text-sm text-slate-300">
                                    <p className="font-semibold text-white">Flux catalogue {item.label_fr}</p>
                                    <p className="mt-1 break-all">{item.feed_url}</p>
                                    <button type="button" className="mt-2 rounded-xl border border-white/15 px-3 py-2 font-bold text-white"
                                        onClick={() => { void navigator.clipboard?.writeText(item.feed_url); onNotice('success', 'Lien du flux copié.'); }}>
                                        Copier le lien du flux
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
                <div className="flex flex-wrap gap-3">
                    <button type="button" disabled={!canEdit || busy} onClick={() => void act(() => ecommerceApi.regenerateMarketingFeed(), 'Flux régénéré : collez le nouveau lien dans le canal.')}
                        className="rounded-2xl border border-white/15 px-5 py-3 font-black text-white disabled:opacity-50">
                        Régénérer le flux catalogue
                    </button>
                    <p className="self-center text-sm text-slate-300">
                        État du flux : {report.settings.feed?.status === 'ok' ? 'à jour'
                            : report.settings.feed?.status === 'degraded' ? 'à corriger'
                            : report.settings.feed?.status === 'error' ? 'en erreur' : 'jamais généré'}
                        {report.settings.feed?.product_count !== null && report.settings.feed?.product_count !== undefined
                            ? ` · ${report.settings.feed.product_count} produit(s)` : ''}
                    </p>
                </div>
                {report.settings.feed?.issues?.map((issue: string) => (
                    <p key={issue} className="text-sm text-amber-200">{issue}</p>
                ))}
            </section>

            <section aria-label="Relances paniers abandonnés" className="space-y-3">
                <h4 className="text-sm font-black uppercase tracking-widest text-white">Relances de paniers abandonnés</h4>
                <p className="text-sm leading-6 text-slate-300">
                    Seulement pour les clients qui ont coché la relance au panier. L&apos;e-mail part
                    automatiquement avec désinscription en un clic ; WhatsApp part de votre numéro
                    (lien préparé ci-dessous, réponse STOP respectée). Les relances s&apos;arrêtent dès la commande.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex items-center gap-2 text-sm font-semibold text-white">
                        <input type="checkbox" checked={Boolean(draft.abandoned.enabled)} disabled={!canEdit}
                            onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, enabled: event.target.checked } })} />
                        Activer les relances consenties
                    </label>
                    <label className="flex items-center gap-2 text-sm text-white">
                        <input type="checkbox" checked={Boolean(draft.abandoned.email)} disabled={!canEdit}
                            onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, email: event.target.checked } })} />
                        Par e-mail
                    </label>
                    <label className="flex items-center gap-2 text-sm text-white">
                        <input type="checkbox" checked={Boolean(draft.abandoned.whatsapp)} disabled={!canEdit}
                            onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, whatsapp: event.target.checked } })} />
                        Par WhatsApp (depuis mon numéro)
                    </label>
                    <label className="text-sm text-slate-300">
                        Délai avant relance (heures)
                        <input type="number" min={1} max={168} value={draft.abandoned.delay_hours} disabled={!canEdit}
                            onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, delay_hours: Number(event.target.value) } })}
                            className={`${inputClass} mt-1`} />
                    </label>
                    <label className="text-sm text-slate-300">
                        Relances maximum par panier
                        <input type="number" min={1} max={3} value={draft.abandoned.max_reminders} disabled={!canEdit}
                            onChange={(event) => setDraft({ ...draft, abandoned: { ...draft.abandoned, max_reminders: Number(event.target.value) } })}
                            className={`${inputClass} mt-1`} />
                    </label>
                </div>
                <button type="button" disabled={!canEdit || busy}
                    onClick={() => void act(() => ecommerceApi.dispatchAbandonedCarts(), 'Relances dues traitées.')}
                    className="rounded-2xl border border-white/15 px-5 py-3 font-black text-white disabled:opacity-50">
                    Envoyer les relances dues maintenant
                </button>
                {report.abandoned_carts?.filter((cart: any) => cart.status === 'open').map((cart: any) => (
                    <div key={cart.cart_id} className="rounded-2xl border border-white/10 p-4 text-sm text-slate-300">
                        <p className="font-bold text-white">{cart.customer_name || 'Client'} · {cart.total_amount} {cart.currency}</p>
                        <p>{(cart.items || []).map((item: any) => `${item.product_name} x${item.quantity}`).join(', ')}</p>
                        <p>Relances envoyées : {cart.reminders_sent}{cart.attribution?.utm_source ? ` · provenance : ${cart.attribution.utm_source}` : ''}</p>
                        {cart.whatsapp_link && (
                            <div className="mt-2 flex flex-wrap gap-2">
                                <a href={cart.whatsapp_link} target="_blank" rel="noreferrer" className="rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white">
                                    Relancer sur WhatsApp
                                </a>
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(() => ecommerceApi.markAbandonedWhatsappSent(cart.cart_id), 'Relance WhatsApp notée.')}
                                    className="rounded-xl border border-white/15 px-3 py-2 font-bold text-white disabled:opacity-50">
                                    Marquer comme envoyée
                                </button>
                            </div>
                        )}
                    </div>
                ))}
            </section>

            <button type="button" disabled={!canEdit || busy} onClick={() => void save()}
                className="btn-primary rounded-2xl px-6 py-3 font-black disabled:opacity-50">
                Enregistrer le marketing
            </button>
        </div>
    );
}
