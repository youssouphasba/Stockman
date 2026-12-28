'use client';

// Campagnes publicitaires guidées : le commerçant prépare son brouillon
// (produit, objectif, budget saisi par lui, durée, zone), puis l'exporte ou
// l'ouvre dans la plateforme où il paie directement. Aucun budget proposé,
// aucune création par API tant que les permissions ne sont pas accordées.
import React, { useCallback, useEffect, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    canEdit: boolean;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const inputClass = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary';

export default function AdsCampaignsPanel({ canEdit, onNotice }: Props) {
    useTranslation();
    const [data, setData] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState({
        provider: 'facebook', objective: 'whatsapp_messages', product_id: '',
        name: '', budget_amount: '', budget_type: 'daily', duration_days: '',
        start_date: '', target_countries: '', target_city: '',
    });

    const load = useCallback(async () => {
        try {
            const result = await ecommerceApi.getAdsCampaigns();
            setData(result);
            setForm((current) => ({
                ...current,
                product_id: current.product_id || result.products?.[0]?.product_id || '',
                target_countries: current.target_countries || result.options?.country_code || '',
            }));
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.campagnes_guidees_indisponibles_536649', 'Campagnes guidées indisponibles.'));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { void load(); }, [load]);

    if (!data) return <p className="text-sm text-slate-300">{trWeb('web_text.chargement_des_campagnes_guidees_47e3cd', 'Chargement des campagnes guidées…')}</p>;

    const providers = data.options?.providers || [];
    const isWhatsApp = form.provider === 'whatsapp';
    const budgetValue = Number(form.budget_amount.replace(',', '.')) || 0;
    const durationValue = Number(form.duration_days) || 0;
    const totalBudget = form.budget_type === 'daily' ? budgetValue * durationValue : budgetValue;
    const provider = providers.find((item: any) => item.provider === form.provider) || providers[0];
    const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));

    const create = async () => {
        if (!isWhatsApp && !form.budget_amount.trim()) {
            onNotice('error', trWeb('web_text.saisissez_votre_budget_stockman_ne_propose_baa5e7', 'Saisissez votre budget : Stockman ne propose aucun montant à votre place.'));
            return;
        }
        if (!isWhatsApp && !form.duration_days.trim()) {
            onNotice('error', trWeb('web_text.saisissez_la_duree_de_la_campagne_0fec53', 'Saisissez la durée de la campagne, en jours.'));
            return;
        }
        setBusy(true);
        try {
            await ecommerceApi.createAdsCampaignDraft({
                provider: form.provider,
                objective: form.objective,
                product_id: form.product_id,
                name: form.name.trim() || null,
                budget_amount: Number(form.budget_amount.replace(',', '.')),
                budget_type: form.budget_type,
                duration_days: Number(form.duration_days),
                start_date: form.start_date || null,
                target_countries: form.target_countries.split(/[,\s]+/).filter(Boolean),
                target_city: form.target_city.trim() || null,
            });
            onNotice('success', trWeb('web_text.brouillon_de_campagne_enregistre_rien_n_f43418', 'Brouillon de campagne enregistré. Rien n’est dépensé : exportez-le ou ouvrez la plateforme pour le créer avec votre compte.'));
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.brouillon_impossible_a_enregistrer_0f781d', 'Brouillon impossible à enregistrer.'));
        } finally { setBusy(false); }
    };

    const download = async (draft: any) => {
        try {
            const exported = await ecommerceApi.exportAdsCampaignDraft(draft.draft_id, 'json');
            const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${draft.draft_id}.json`;
            link.click();
            URL.revokeObjectURL(url);
        } catch (error: any) {
            onNotice('error', error?.message || 'Export impossible.');
        }
    };

    return (
        <section aria-label={trWeb('web_text.campagnes_publicitaires_guidees_316814', 'Campagnes publicitaires guidées')} className="space-y-3">
            <h4 className="text-sm font-black uppercase tracking-widest text-white">{trWeb('web_text.preparer_une_campagne_b21599', 'Préparer une campagne')}</h4>
            <p className="text-sm leading-6 text-slate-300">{data.options?.note_fr}</p>
            <p className="text-sm leading-6 text-slate-300">
                {trWeb('web_text.a_la_fin_stockman_prepare_un_45f500', 'À la fin, Stockman prépare un brouillon prêt : vous le créez sur la plateforme choisie, avec votre budget payé directement là-bas. Rien n’est dépensé ici.')} </p>

            <div className="text-sm text-slate-300">
                <p className="mb-2">{trWeb('web_text.1_ou_vos_clients_vous_voient_973464', '1. Où vos clients vous voient ?')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                    {providers.map((item: any) => {
                        const selected = form.provider === item.provider;
                        const unavailable = item.availability?.status === 'unavailable';
                        return (
                            <button key={item.provider} type="button" aria-pressed={selected}
                                disabled={!canEdit || unavailable}
                                onClick={() => patch({ provider: item.provider, objective: item.objectives?.[0]?.id || '' })}
                                className={selected ? 'rounded-2xl bg-primary px-4 py-3 text-left text-white disabled:opacity-50' : 'rounded-2xl border border-white/15 px-4 py-3 text-left text-white disabled:opacity-50'}>
                                <span className="font-black">{item.label_fr}{unavailable ? trWeb('web_text.indisponible_ici_dc994c', '(indisponible ici)') : ''}</span>
                                <span className="mt-1 block text-sm leading-5 opacity-90">{item.consequence_fr}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.2_que_voulez_vous_1c1e50', '2. Que voulez-vous ?')} <select value={form.objective} disabled={!canEdit} className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ objective: event.target.value })}>
                        {(provider?.objectives || []).map((item: any) => (
                            <option key={item.id} value={item.id}>{item.fr}</option>
                        ))}
                    </select>
                </label>
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.3_quel_produit_fc5e6c', '3. Quel produit ?')} <select value={form.product_id} disabled={!canEdit} className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ product_id: event.target.value })}>
                        {(data.products || []).map((item: any) => (
                            <option key={item.product_id} value={item.product_id}>
                                {item.name}{item.available ? '' : ' (rupture)'}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.nom_de_la_campagne_facultatif_0b4236', 'Nom de la campagne (facultatif)')} <input value={form.name} disabled={!canEdit} className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ name: event.target.value })} />
                </label>
                {!isWhatsApp && (<>
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.4_votre_budget_paye_directement_a_348757', '4. Votre budget, payé directement à')} {provider?.label_fr} *
                    <input value={form.budget_amount} disabled={!canEdit} inputMode="decimal"
                        placeholder={trWeb('web_text.montant_saisi_par_vous_32ee2d', 'Montant saisi par vous')} className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ budget_amount: event.target.value })} />
                </label>
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.budget_par_jour_ou_total_9b4c92', 'Budget par jour ou total ?')} <select value={form.budget_type} disabled={!canEdit} className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ budget_type: event.target.value })}>
                        <option value="daily">{trWeb('web_text.par_jour_ea5afc', 'Par jour')}</option>
                        <option value="total">{trWeb('web_text.pour_toute_la_campagne_c7886a', 'Pour toute la campagne')}</option>
                    </select>
                </label>
                <div className="text-sm text-slate-300">
                    {trWeb('web_text.pendant_combien_de_temps_917fed', 'Pendant combien de temps ?')} <div className="mt-1 flex flex-wrap gap-2">
                        {[3, 7, 14, 30].map((days) => (
                            <button key={days} type="button" aria-pressed={form.duration_days === String(days)}
                                disabled={!canEdit} onClick={() => patch({ duration_days: String(days) })}
                                className={form.duration_days === String(days) ? 'min-h-11 rounded-xl bg-primary px-4 py-2.5 font-black text-white disabled:opacity-50' : 'min-h-11 rounded-xl border border-white/15 px-4 py-2.5 font-bold text-white disabled:opacity-50'}>
                                {days} {trWeb('web_text.jours_6abe3d', 'jours')} </button>
                        ))}
                    </div>
                    {totalBudget > 0 && durationValue > 0 && (
                        <p className="mt-2 font-bold text-white">{trWeb('web_text.au_total_ce518c', 'Au total :')} {totalBudget} {trWeb('web_text.pour_03c988', 'pour')} {durationValue} {trWeb('web_text.jour_s_paye_a_de4723', 'jour(s), payé à')} {provider?.label_fr}.</p>
                    )}
                </div>
                </>)}
                {isWhatsApp && (
                    <p className="text-sm leading-6 text-slate-300">{trWeb('web_text.aucun_budget_vous_partagez_le_produit_c6fcb3', 'Aucun budget : vous partagez le produit, le client vous écrit sur WhatsApp.')}</p>
                )}
                <label className="text-sm text-slate-300">
                    {trWeb('web_text.date_de_debut_facultative_d6c5e9', 'Date de début (facultative)')} <input type="date" value={form.start_date} disabled={!canEdit}
                        className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ start_date: event.target.value })} />
                </label>
                <div className="text-sm text-slate-300">
                    {trWeb('web_text.ou_sont_vos_clients_c7c53e', 'Où sont vos clients ? *')} <div className="mt-1 flex flex-wrap gap-2">
                        {[{ code: 'SN', label: trWeb('web_text.senegal_9b1c59', 'Sénégal') }, { code: 'FR', label: 'France' }].map((country) => {
                            const selected = form.target_countries.split(/[,\s]+/).includes(country.code);
                            return (
                                <button key={country.code} type="button" aria-pressed={selected} disabled={!canEdit}
                                    onClick={() => patch({
                                        target_countries: selected
                                            ? form.target_countries.split(/[,\s]+/).filter((code) => code && code !== country.code).join(',')
                                            : [form.target_countries, country.code].filter(Boolean).join(','),
                                    })}
                                    className={selected ? 'min-h-11 rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-white disabled:opacity-50' : 'min-h-11 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50'}>
                                    {country.label}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <label className="text-sm text-slate-300">
                    Ville (facultative)
                    <input value={form.target_city} disabled={!canEdit}
                        className={`${inputClass} mt-1`}
                        onChange={(event) => patch({ target_city: event.target.value })} />
                </label>
            </div>

            {provider?.availability?.note_fr && (
                <p className="text-sm leading-6 text-slate-300">{provider.availability.note_fr}</p>
            )}
            {provider?.api_creation && !provider.api_creation.can_create_api && (
                <div className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm leading-6 text-amber-100">
                    <p className="font-bold">{trWeb('web_text.a_la_fin_brouillon_pret_a_d6775d', 'À la fin : brouillon prêt à ouvrir dans')} {provider?.label_fr}{trWeb('web_text.vous_creez_et_payez_la_bas_58730e', '. Vous créez et payez là-bas, rien n’est dépensé ici.')}</p>
                    {(provider.api_creation.reasons_fr || []).map((reason: string) => (
                        <p key={reason} className="mt-1">{reason}</p>
                    ))}
                </div>
            )}

            <button type="button" disabled={!canEdit || busy || !form.product_id} onClick={() => void create()}
                className="rounded-2xl border border-white/15 px-5 py-3 font-black text-white disabled:opacity-50">
                {trWeb('web_text.preparer_mon_brouillon_0d2e58', 'Préparer mon brouillon')} {provider?.label_fr}
            </button>

            {(data.drafts || []).map((draft: any) => (
                <div key={draft.draft_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-6 text-slate-300">
                    <p className="font-black text-white">{draft.name}</p>
                    <p>
                        {draft.provider_label_fr} · {draft.product_name} · budget {draft.budget_amount} {draft.currency}
                        {draft.budget_type === 'daily' ? ' par jour' : ' au total'} · {draft.duration_days} {trWeb('web_text.jour_s_du_86812b', 'jour(s) du')} {draft.start_date} {trWeb('web_text.au_f09516', 'au')} {draft.end_date} · zone {(draft.target_countries || []).join(', ')}
                        {draft.target_city ? ` (${draft.target_city})` : ''}
                    </p>
                    <p className="break-all">{trWeb('web_text.lien_du_produit_d46462', 'Lien du produit :')} {draft.destination_url}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void download(draft)}
                            className="rounded-xl border border-white/15 px-4 py-2 font-bold text-white">
                            {trWeb('web_text.exporter_le_brouillon_afa864', 'Exporter le brouillon')} </button>
                        {draft.open_url && (
                            <a href={draft.open_url} target="_blank" rel="noreferrer"
                                className="rounded-xl bg-primary px-4 py-2 font-black text-white">
                                {trWeb('web_text.ouvrir_42c077', 'Ouvrir')} {draft.provider_label_fr}
                            </a>
                        )}
                    </div>
                </div>
            ))}
        </section>
    );
}
