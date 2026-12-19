'use client';

// Comptes clients et avis produits : réglages de la boutique et modération.
// Le client se connecte par code e-mail, sans mot de passe ; un avis n'est
// publié qu'après approbation, sauf achat vérifié si le commerçant l'autorise.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ecommerce as ecommerceApi } from '../services/api';

type Props = {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
};

const STATUS_LABELS: Record<string, string> = {
    pending: 'En attente', approved: 'Publié', rejected: 'Refusé',
};
const TOGGLES: [string, string, string][] = [
    ['enabled', 'Comptes clients', 'Vos clients se connectent par code e-mail (sans mot de passe) pour retrouver leurs commandes, leurs adresses et leurs favoris.'],
    ['reviews_enabled', 'Avis produits', 'Vos clients connectés peuvent laisser un avis sur vos produits.'],
    ['reviews_require_verified', 'Avis réservés aux achats vérifiés', 'Seuls les clients dont une commande livrée contient le produit peuvent laisser un avis.'],
    ['reviews_auto_approve_verified', 'Publier automatiquement les achats vérifiés', 'Un avis d\u2019achat vérifié est publié sans attendre votre validation. Les autres restent en modération.'],
];

export default function CustomerAccountsPanel({ canEdit, readOnlyMessage, onNotice }: Props) {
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
            onNotice('error', error?.message || 'Comptes clients et avis indisponibles.');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filter]);

    useEffect(() => { void load(); }, [load]);

    if (!report || !settings) {
        return loadError ? (
            <div className="space-y-3">
                <p className="text-sm text-slate-300">Comptes clients et avis indisponibles.</p>
                <button type="button" onClick={() => void load()} className="rounded-xl bg-primary px-4 py-2.5 font-black text-white">Réessayer</button>
            </div>
        ) : <p className="text-sm text-slate-300">Chargement des comptes clients et des avis…</p>;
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
                    ['Comptes clients', String(report.customer_accounts)],
                    ['Avis en attente', String(report.counts.pending)],
                    ['Avis publiés', String(report.counts.approved)],
                    ...(report.summary.average != null ? [['Note moyenne', `${report.summary.average}/5`] as const] : []),
                ] as const).map(([title, value]) => (
                    <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                        <p className="text-2xl font-black text-white">{value}</p>
                        <p className="mt-1 text-sm text-slate-400">{title}</p>
                    </div>
                ))}
            </div>
            <details className="text-sm leading-6 text-slate-300">
                <summary className="cursor-pointer font-bold text-primary">En savoir plus</summary>
                <p className="mt-2">Aucun avis publié sans votre accord, sauf achats vérifiés si vous activez la publication automatique. L&apos;e-mail des clients ne s&apos;affiche jamais.</p>
                {!canEdit && readOnlyMessage && <p className="mt-2 font-semibold text-amber-200">{readOnlyMessage}</p>}
            </details>

            <section aria-label="Réglages des comptes clients et des avis" className="space-y-3">
                {TOGGLES.map(([key, label, hint]) => {
                    const parentOff = (key === 'reviews_enabled' && !settings.enabled)
                        || ((key === 'reviews_require_verified' || key === 'reviews_auto_approve_verified')
                            && (!settings.enabled || !settings.reviews_enabled));
                    return (
                    <label key={key} className={`flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${parentOff ? 'opacity-50' : ''}`}>
                        <span>
                            <span className="block text-sm font-black text-white">{label}</span>
                            <span className="mt-1 block text-sm leading-6 text-slate-300">{parentOff ? 'Activez d’abord les comptes clients et les avis.' : hint}</span>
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
                        Enregistrer les modifications
                    </button>
                ) : <p className="text-sm text-slate-400">Aucune modification à enregistrer.</p>}
            </section>

            <section aria-label="Modération des avis" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-black uppercase tracking-widest text-white">Avis produits</h4>
                    <div className="flex flex-wrap gap-2">
                        {[['pending', `En attente (${report.counts.pending})`],
                          ['approved', `Publiés (${report.counts.approved})`],
                          ['rejected', `Refusés (${report.counts.rejected})`],
                          ['all', 'Tous']].map(([key, label]) => (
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
                        Aucun avis {filter === 'pending' ? 'en attente de validation' : 'dans cette liste'}.
                    </p>
                ) : report.reviews.map((review: any) => (
                    <article key={review.review_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span aria-label={`Note ${review.rating} sur 5`} className="font-black text-amber-300">
                                {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                            </span>
                            <span className="font-black text-white">{review.product_name || 'Produit'}</span>
                            <span className="text-slate-300">par {review.author_name}</span>
                            {review.verified_purchase && (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-black text-emerald-300">Achat vérifié</span>
                            )}
                            <span className="text-xs font-bold text-slate-400">{STATUS_LABELS[review.status] || review.status}</span>
                        </div>
                        {review.title && <p className="mt-2 font-bold text-white">{review.title}</p>}
                        <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-200">{review.body}</p>
                        {review.merchant_reply && (
                            <p className="mt-3 rounded-xl bg-white/5 p-3 text-sm text-slate-200">
                                <span className="font-black text-white">Votre réponse : </span>{review.merchant_reply}
                            </p>
                        )}
                        <div className="mt-4 flex flex-wrap gap-2">
                            {review.status !== 'approved' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'approved' }),
                                        'Avis approuvé et publié sur votre boutique.')}
                                    className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white disabled:opacity-50">
                                    Approuver et publier
                                </button>
                            )}
                            {review.status !== 'rejected' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'rejected' }),
                                        'Avis refusé : il ne sera pas publié.')}
                                    className="min-h-11 rounded-xl border border-red-400/40 px-4 text-sm font-black text-red-300 disabled:opacity-50">
                                    Refuser
                                </button>
                            )}
                            {review.status === 'approved' && (
                                <button type="button" disabled={!canEdit || busy}
                                    onClick={() => void act(
                                        () => ecommerceApi.moderateReview(review.review_id, { status: 'pending' }),
                                        'Avis retiré de la boutique, en attente de validation.')}
                                    className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-black text-slate-200 disabled:opacity-50">
                                    Retirer de la boutique
                                </button>
                            )}
                        </div>
                        <div className="mt-4">
                            <label className="text-sm font-bold text-white" htmlFor={`reply-${review.review_id}`}>
                                Répondre publiquement à cet avis{review.status !== 'approved' ? ' (visible après publication de l’avis)' : ''}
                            </label>
                            <textarea id={`reply-${review.review_id}`} rows={2} maxLength={1000}
                                value={replies[review.review_id] ?? review.merchant_reply ?? ''}
                                onChange={(event) => setReplies((current) => ({ ...current, [review.review_id]: event.target.value }))}
                                placeholder="Merci pour votre avis…"
                                className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary" />
                            <button type="button"
                                disabled={!canEdit || busy
                                    || (replies[review.review_id] ?? review.merchant_reply ?? '') === (review.merchant_reply ?? '')}
                                onClick={() => void act(
                                    () => ecommerceApi.moderateReview(review.review_id,
                                        { reply: replies[review.review_id] ?? review.merchant_reply ?? '' }),
                                    'Réponse enregistrée.')}
                                className="mt-2 min-h-11 rounded-xl border border-white/10 px-4 text-sm font-black text-slate-100 disabled:opacity-50">
                                Enregistrer la réponse
                            </button>
                        </div>
                    </article>
                ))}
            </section>
        </div>
    );
}
