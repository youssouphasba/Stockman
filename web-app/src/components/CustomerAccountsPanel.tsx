'use client';

// Comptes clients et avis produits : réglages de la boutique et modération.
// Le client se connecte par code e-mail, sans mot de passe ; un avis n'est
// publié qu'après approbation, sauf achat vérifié si le commerçant l'autorise.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const STATUS_LABELS: Record<string, string> = {
    get pending() { return trWeb('web_text.en_attente_523115', 'En attente'); }, get approved() { return trWeb('web_text.publie_40c44c', 'Publié'); }, get rejected() { return trWeb('web_text.refuse_340218', 'Refusé'); },
};
const TOGGLES: [string, string, string][] = [
    ['enabled', trWeb('web_text.comptes_clients_840118', 'Comptes clients'), trWeb('web_text.vos_clients_se_connectent_par_code_c691d3', 'Vos clients se connectent par code e-mail (sans mot de passe) pour retrouver leurs commandes, leurs adresses et leurs favoris.')],
    ['reviews_enabled', trWeb('web_text.avis_produits_85ddd6', 'Avis produits'), trWeb('web_text.vos_clients_connectes_peuvent_laisser_un_9485bc', 'Vos clients connectés peuvent laisser un avis sur vos produits.')],
    ['reviews_require_verified', trWeb('web_text.avis_reserves_aux_achats_verifies_dcc0fa', 'Avis réservés aux achats vérifiés'), trWeb('web_text.seuls_les_clients_dont_une_commande_4b25cb', 'Seuls les clients dont une commande livrée contient le produit peuvent laisser un avis.')],
    ['reviews_auto_approve_verified', trWeb('web_text.publier_automatiquement_les_achats_verifies_810cb4', 'Publier automatiquement les achats vérifiés'), trWeb('web_text.un_avis_d_achat_verifie_est_553fc5', 'Un avis d’achat vérifié est publié sans attendre votre validation. Les autres restent en modération.')],
];

export default function CustomerAccountsPanel({ canEdit, readOnlyMessage, onNotice }: Props) {
    useTranslation();
    const [report, setReport] = useState<any>(null);
    const [settings, setSettings] = useState<any>(null);
    const [filter, setFilter] = useState<string>('pending');
    const [replies, setReplies] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const savedSettingsRef = useRef('');

    const load = useCallback(async () => {
        try {
            const data = await ecommerceApi.getCustomerAccounts(filter === 'all' ? undefined : filter);
            setReport(data);
            setLoadError(false);
            // Ne jamais écraser des cases modifiées non enregistrées (filtre, modération).
            setSettings((current: any) => {
                if (!current || JSON.stringify(current) === savedSettingsRef.current) {
                    savedSettingsRef.current = JSON.stringify(data.settings);
                    return data.settings;
                }
                return current;
            });
        } catch (error: any) {
            setLoadError(true);
            onNotice('error', error?.message || trWeb('web_text.comptes_clients_et_avis_indisponibles_f37fcb', 'Comptes clients et avis indisponibles.'));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filter]);

    useEffect(() => { void load(); }, [load]);

    if (!report || !settings) {
        return loadError ? (
            <div className="space-y-3">
                <p className="text-sm text-slate-300">{trWeb('web_text.comptes_clients_et_avis_indisponibles_f37fcb', 'Comptes clients et avis indisponibles.')}</p>
                <button type="button" onClick={() => void load()} className="rounded-xl bg-primary px-4 py-2.5 font-black text-white">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
            </div>
        ) : <p className="text-sm text-slate-300">{trWeb('web_text.chargement_des_comptes_clients_et_des_7f77a5', 'Chargement des comptes clients et des avis…')}</p>;
    }

    const act = async (run: () => Promise<any>, message: string) => {
        setBusy(true);
        try { await run(); onNotice('success', message); await load(); }
        catch (error: any) { onNotice('error', error?.message || 'Action impossible.'); }
        finally { setBusy(false); }
    };

    return (
        <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {([
                    [trWeb('web_text.comptes_clients_840118', 'Comptes clients'), String(report.customer_accounts)],
                    [trWeb('web_text.avis_en_attente_c2eb76', 'Avis en attente'), String(report.counts.pending)],
                    [trWeb('web_text.avis_publies_7c2f66', 'Avis publiés'), String(report.counts.approved)],
                    ...(report.summary.average != null ? [['Note moyenne', `${report.summary.average}/5`] as const] : []),
                ] as const).map(([title, value]) => (
                    <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                        <p className="text-2xl font-black text-white">{value}</p>
                        <p className="mt-1 text-sm text-slate-400">{title}</p>
                    </div>
                ))}
            </div>
            <details className="text-sm leading-6 text-slate-300">
                <summary className="cursor-pointer font-bold text-primary">{trWeb('web_text.en_savoir_plus_6b59e1', 'En savoir plus')}</summary>
                <p className="mt-2">{trWeb('web_text.aucun_avis_publie_sans_votre_accord_37e055', 'Aucun avis publié sans votre accord, sauf achats vérifiés si vous activez la publication automatique. L\'e-mail des clients ne s\'affiche jamais.')}</p>
                {!canEdit && readOnlyMessage && <p className="mt-2 font-semibold text-amber-200">{readOnlyMessage}</p>}
            </details>

            <section aria-label={trWeb('web_text.reglages_des_comptes_clients_et_des_d3afe6', 'Réglages des comptes clients et des avis')} className="space-y-3">
                {TOGGLES.map(([key, label, hint]) => {
                    const parentOff = (key === 'reviews_enabled' && !settings.enabled)
                        || ((key === 'reviews_require_verified' || key === 'reviews_auto_approve_verified')
                            && (!settings.enabled || !settings.reviews_enabled));
                    return (
                    <label key={key} className={`flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${parentOff ? 'opacity-50' : ''}`}>
                        <span>
                            <span className="block text-sm font-black text-white">{label}</span>
                            <span className="mt-1 block text-sm leading-6 text-slate-300">{parentOff ? trWeb('web_text.activez_d_abord_les_comptes_clients_3c7bd7', 'Activez d’abord les comptes clients et les avis.') : hint}</span>
                        </span>
                        <input type="checkbox" checked={Boolean(settings[key]) && !parentOff} disabled={!canEdit || busy || parentOff}
                            aria-label={label}
                            onChange={(event) => setSettings((current: any) => ({ ...current, [key]: event.target.checked }))}
                            className="mt-1 h-6 w-6 shrink-0 accent-emerald-500" />
                    </label>
                    );
                })}
                {JSON.stringify(settings) !== JSON.stringify(report.settings) ? (
                    <button type="button" disabled={!canEdit || busy}
                        onClick={() => void act(() => ecommerceApi.updateCustomerAccountsSettings(settings),
                            'Réglages des comptes clients et des avis enregistrés.')}
                        className="rounded-xl bg-primary px-4 py-2.5 font-black text-white disabled:opacity-50">
                        {trWeb('web_text.enregistrer_les_modifications_2a9459', 'Enregistrer les modifications')} </button>
                ) : <p className="text-sm text-slate-400">{trWeb('web_text.aucune_modification_a_enregistrer_8cdfc3', 'Aucune modification à enregistrer.')}</p>}
            </section>

            <section aria-label={trWeb('web_text.moderation_des_avis_e16857', 'Modération des avis')} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-black uppercase tracking-widest text-white">{trWeb('web_text.avis_produits_85ddd6', 'Avis produits')}</h4>
                    <div className="flex flex-wrap gap-2">
                        {[['pending', trWeb('web_text.en_attente_cd3b4b', 'En attente ({{v0}})', { v0: (report.counts.pending) })],
                          ['approved', trWeb('web_text.publies_e51bd7', 'Publiés ({{v0}})', { v0: (report.counts.approved) })],
                          ['rejected', trWeb('web_text.refuses_df51f7', 'Refusés ({{v0}})', { v0: (report.counts.rejected) })],
                          ['all', trWeb('web_text.tous_b97ae3', 'Tous')]].map(([key, label]) => (
                            <button key={key} type="button" onClick={() => setFilter(key)}
                                aria-pressed={filter === key}
                                className={`min-h-11 rounded-xl px-3 text-sm font-bold ${filter === key ? 'bg-primary text-white' : 'border border-white/10 text-slate-200'}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                {report.reviews.length === 0 ? (
                    <p className="text-sm text-slate-300">
                        {trWeb('web_text.aucun_avis_fa4142', 'Aucun avis')} {filter === 'pending' ? 'en attente de validation' : 'dans cette liste'}.
                    </p>
                ) : report.reviews.map((review: any) => (
                    <article key={review.review_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span aria-label={trWeb('web_text.note_sur_5_bf63f6', 'Note {{v0}} sur 5', { v0: (review.rating) })} className="font-black text-amber-300">
                                {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                            </span>
                            <span className="font-black text-white">{review.product_name || trWeb('web_text.produit_ff673d', 'Produit')}</span>
                            <span className="text-slate-300">{trWeb('web_text.par_e79113', 'par')} {review.author_name}</span>
                            {review.verified_purchase && (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-black text-emerald-300">{trWeb('web_text.achat_verifie_dcc14b', 'Achat vérifié')}</span>
                            )}
                            <span className="text-xs font-bold text-slate-400">{STATUS_LABELS[review.status] || review.status}</span>
                        </div>
                        {review.title && <p className="mt-2 font-bold text-white">{review.title}</p>}
                        <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-200">{review.body}</p>
                        {review.merchant_reply && (
                            <p className="mt-3 rounded-xl bg-white/5 p-3 text-sm text-slate-200">
                                <span className="font-black text-white">{trWeb('web_text.votre_reponse_d71a2a', 'Votre réponse :')} </span>{review.merchant_reply}
                            </p>
                        )}
                        <div className="mt-4 flex flex-wrap gap-2">
                            {review.status !== 'approved' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'approved' }),
                                        'Avis approuvé et publié sur votre boutique.')}
                                    className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white disabled:opacity-50">
                                    {trWeb('web_text.approuver_et_publier_f79a0c', 'Approuver et publier')} </button>
                            )}
                            {review.status !== 'rejected' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'rejected' }),
                                        'Avis refusé : il ne sera pas publié.')}
                                    className="min-h-11 rounded-xl border border-red-400/40 px-4 text-sm font-black text-red-300 disabled:opacity-50">
                                    {trWeb('web_text.refuser_628971', 'Refuser')} </button>
                            )}
                            {review.status === 'approved' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'pending' }),
                                        'Avis retiré de la boutique, en attente de validation.')}
                                    className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-black text-slate-200 disabled:opacity-50">
                                    {trWeb('web_text.retirer_de_la_boutique_7f9bad', 'Retirer de la boutique')} </button>
                            )}
                        </div>
                        <div className="mt-4">
                            <label className="text-sm font-bold text-white" htmlFor={`reply-${review.review_id}`}>
                                {trWeb('web_text.repondre_publiquement_a_cet_avis_9f246e', 'Répondre publiquement à cet avis')}{review.status !== 'approved' ? trWeb('web_text.visible_apres_publication_de_l_avis_922a8d', '(visible après publication de l’avis)') : ''}
                            </label>
                            <textarea id={`reply-${review.review_id}`} rows={2} maxLength={1000}
                                value={replies[review.review_id] ?? review.merchant_reply ?? ''}
                                onChange={(event) => setReplies((current) => ({ ...current, [review.review_id]: event.target.value }))}
                                placeholder={trWeb('web_text.merci_pour_votre_avis_447bdf', 'Merci pour votre avis…')}
                                className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary" />
                            <button type="button"
                                disabled={!canEdit || busy
                                    || (replies[review.review_id] ?? review.merchant_reply ?? '') === (review.merchant_reply ?? '')}
                                onClick={() => void act(
                                    () => ecommerceApi.moderateReview(review.review_id,
                                        { reply: replies[review.review_id] ?? review.merchant_reply ?? '' }),
                                    'Réponse enregistrée.')}
                                className="mt-2 min-h-11 rounded-xl border border-white/10 px-4 text-sm font-black text-slate-100 disabled:opacity-50">
                                {trWeb('web_text.enregistrer_la_reponse_c96a7c', 'Enregistrer la réponse')} </button>
                        </div>
                    </article>
                ))}
            </section>
        </div>
    );
}
