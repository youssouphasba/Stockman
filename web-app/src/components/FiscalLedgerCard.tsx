'use client';

import Button from './ui/Button';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, ShieldAlert, Download, RefreshCw, FileCheck2, ScrollText } from 'lucide-react';
import { fiscal } from '../services/api';
import { trWeb } from '../lib/webText';

type PeriodType = 'day' | 'month' | 'year';

const PAYMENT_LABELS: Record<string, string> = {
    get cash() { return trWeb('web_text.especes_b7679d', 'Espèces'); },
    get mobile_money() { return trWeb('web_text.mobile_money_6a38d1', 'Mobile Money'); },
    get wave() { return trWeb('web_text.wave_a24d60', 'Wave'); },
    get orange_money() { return trWeb('web_text.orange_money_578246', 'Orange Money'); },
    get card() { return trWeb('web_text.carte_8bb683', 'Carte'); },
    get transfer() { return trWeb('web_text.virement_afbaf9', 'Virement'); },
    get credit() { return trWeb('web_text.a_credit_43bb29', 'À crédit'); },
    get online() { return trWeb('web_text.en_ligne_2810e2', 'En ligne'); },
    get stripe() { return trWeb('web_text.stripe_4d08ec', 'Stripe'); },
    bank: 'Banque',
    get check() { return trWeb('web_text.cheque_8bbb89', 'Chèque'); },
    get cheque() { return trWeb('web_text.cheque_8bbb89', 'Chèque'); },
};

// Registre inaltérable des ventes et règlements (par boutique) :
// état, vérification, clôtures (y compris à zéro), JET, archives et attestation BOI-LETTRE-000242.
export default function FiscalLedgerCard({
    formatCurrency,
    storeId,
}: {
    formatCurrency: (value: number) => string;
    storeId?: string;
}) {
    const { t } = useTranslation();
    const [available, setAvailable] = useState(true);
    const [status, setStatus] = useState<any>(null);
    const [periodType, setPeriodType] = useState<PeriodType>('day');
    const [closures, setClosures] = useState<any[]>([]);
    const [events, setEvents] = useState<any[]>([]);
    const [showEvents, setShowEvents] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [verification, setVerification] = useState<any>(null);
    const [attestationLoading, setAttestationLoading] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        try {
            const [nextStatus, nextClosures] = await Promise.all([
                fiscal.status(storeId),
                fiscal.closures(periodType, storeId),
            ]);
            setStatus(nextStatus);
            setClosures(nextClosures?.closures || []);
            if (showEvents) {
                const nextEvents = await fiscal.events(storeId, 50);
                setEvents(nextEvents?.events || []);
            }
            setError('');
        } catch (err: any) {
            if (err?.status === 404 || err?.status === 403) setAvailable(false);
            else setError(t('fiscal.load_error', 'Impossible de charger le registre.'));
        }
    }, [periodType, showEvents, storeId, t]);

    useEffect(() => { void load(); }, [load]);

    const toggleEvents = async () => {
        const next = !showEvents;
        setShowEvents(next);
        if (next) {
            try {
                const res = await fiscal.events(storeId, 50);
                setEvents(res?.events || []);
            } catch {
                setError(t('fiscal.events_error', "Impossible de charger le journal d'événements."));
            }
        }
    };

    const runVerification = async () => {
        setVerifying(true);
        try {
            setVerification(await fiscal.verify(storeId));
            if (showEvents) {
                const res = await fiscal.events(storeId, 50);
                setEvents(res?.events || []);
            }
        } catch {
            setError(t('fiscal.load_error', 'Impossible de charger le registre.'));
        } finally {
            setVerifying(false);
        }
    };

    const downloadArchive = async (closure: any) => {
        try {
            const archive = await fiscal.archive(closure.period_type, closure.period_key, storeId);
            const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `registre-ventes-${closure.period_type}-${closure.period_key}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
        } catch {
            setError(t('fiscal.download_error', "Impossible de télécharger l'archive."));
        }
    };

    const openAttestation = async () => {
        setAttestationLoading(true);
        try {
            const html = await fiscal.attestationHtml(storeId);
            const win = window.open('', '_blank', 'width=860,height=920');
            if (!win) {
                setError(t('fiscal.popup_blocked', "Autorisez l'ouverture de fenêtre pour afficher l'attestation."));
                return;
            }
            win.document.write(html);
            win.document.close();
        } catch {
            setError(t('fiscal.attestation_error', "Impossible de générer l'attestation fiscale."));
        } finally {
            setAttestationLoading(false);
        }
    };

    if (!available) return null;

    const periods: { value: PeriodType; label: string }[] = [
        { value: 'day', label: t('fiscal.period_day', 'Jours') },
        { value: 'month', label: t('fiscal.period_month', 'Mois') },
        { value: 'year', label: t('fiscal.period_year', 'Années') },
    ];

    return (
        <section className="glass-card p-6 mt-8 border border-white/10">
            <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-300"><ShieldCheck size={20} /></div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-black text-white">{t('fiscal.title', 'Registre des ventes')}</h3>
                            {status && (
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${status.signed ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-300'}`}>
                                    {status.signed ? trWeb('web_text.signe_hmac_5a869b', 'Signé HMAC') : trWeb('web_text.non_signe_2aaa47', 'Non signé')}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-400 max-w-2xl">
                            {t('fiscal.subtitle', 'Chaque vente, retour, annulation et règlement de dette est scellé par boutique : numérotation continue, chaînage cryptographique, clôtures automatiques (y compris à zéro) et journal des événements techniques.')}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button onClick={() => void load()} className="p-2 text-slate-400 hover:text-white" aria-label={t('common.refresh', 'Actualiser')}>
                        <RefreshCw size={16} />
                    </button>
                    {Boolean(status?.attestation_applicable) && (
                        <button
                            onClick={() => void openAttestation()}
                            disabled={attestationLoading}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                        >
                            <FileCheck2 size={14} /> {attestationLoading ? trWeb('web_text.preparation_47305e', 'Préparation…') : 'Attestation fiscale'}
                        </button>
                    )}
                    <Button variant="primary" size="sm"
                        onClick={() => void runVerification()}
                        disabled={verifying}
                        className="text-xs"
                    >
                        {verifying ? t('fiscal.verifying', 'Vérification…') : t('fiscal.verify', "Vérifier l'intégrité")}
                    </Button>
                </div>
            </div>

            {error && <p className="mb-4 text-sm text-rose-300">{error}</p>}

            {status && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                    <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                        <p className="text-[10px] uppercase tracking-widest text-slate-500">{t('fiscal.entries', 'Inscriptions')}</p>
                        <p className="mt-1 text-xl font-black text-white">{status.entries}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{status.events || 0} {trWeb('web_text.evenement_s_jet_d7ca05', 'événement(s) JET')}</p>
                    </div>
                    <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                        <p className="text-[10px] uppercase tracking-widest text-slate-500">{t('fiscal.cumulative', 'CA cumulé')}</p>
                        <p className="mt-1 text-xl font-black text-white">{formatCurrency(status.cumulative_total || 0)}</p>
                    </div>
                    <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                        <p className="text-[10px] uppercase tracking-widest text-slate-500">{t('fiscal.cumulative_debt', 'Dettes réglées cumulées')}</p>
                        <p className="mt-1 text-xl font-black text-white">{formatCurrency(status.cumulative_debt_payments || 0)}</p>
                    </div>
                    <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                        <p className="text-[10px] uppercase tracking-widest text-slate-500">{t('fiscal.last_entry', 'Dernière inscription')}</p>
                        <p className="mt-1 text-sm font-bold text-white">
                            {status.last_entry_at ? new Date(status.last_entry_at).toLocaleString() : t('fiscal.not_started', 'Le registre démarre à la prochaine vente.')}
                        </p>
                    </div>
                </div>
            )}

            {verification && (
                <div className={`mb-5 rounded-xl border p-4 text-sm ${verification.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/30 bg-rose-500/10 text-rose-200'}`}>
                    <div className="flex items-center gap-2 font-bold">
                        {verification.ok ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
                        {verification.ok
                            ? t('fiscal.verify_ok', 'Registre intact : {{count}} inscriptions contrôlées, aucune anomalie.', { count: verification.entries })
                            : t('fiscal.verify_problems', 'Anomalies détectées : {{count}}', { count: verification.problems.length })}
                    </div>
                    {!verification.ok && (
                        <ul className="mt-2 list-disc pl-5 space-y-1 text-xs">
                            {verification.problems.map((problem: any, index: number) => <li key={index}>{problem.message}</li>)}
                        </ul>
                    )}
                </div>
            )}

            <div className="flex items-center justify-between gap-3 mb-3">
                <h4 className="text-sm font-black text-white">{t('fiscal.closures', 'Clôtures')}</h4>
                <div className="bg-white/5 p-1 rounded-xl flex gap-1 border border-white/10">
                    {periods.map((period) => (
                        <button
                            key={period.value}
                            onClick={() => setPeriodType(period.value)}
                            className={`px-3 py-1 rounded-lg text-xs font-bold ${periodType === period.value ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}
                        >
                            {period.label}
                        </button>
                    ))}
                </div>
            </div>

            {closures.length === 0 ? (
                <p className="text-sm text-slate-400">{t('fiscal.no_closures', 'Aucune période close pour l’instant. La première clôture apparaît le lendemain de la première vente.')}</p>
            ) : (
                <div className="divide-y divide-white/5 max-h-96 overflow-y-auto custom-scrollbar">
                    {closures.map((closure) => {
                        const taxBuckets = Object.values(closure.totals?.by_tax_rate || {}) as any[];
                        const debtMethods = Object.entries(closure.totals?.debt_payments_by_method || {});
                        return (
                            <div key={`${closure.period_type}-${closure.period_key}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-bold text-white">{closure.period_key}</p>
                                        {closure.zero_activity && (
                                            <span className="rounded-full border border-slate-500/40 bg-slate-500/15 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                                                {trWeb('web_text.aucun_mouvement_zero_8910d2', 'Aucun mouvement (zéro)')} </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-slate-400">
                                        {t('fiscal.sales_count', 'Ventes : {{count}}', { count: closure.totals?.sales_count || 0 })}
                                        {' · '}
                                        {t('fiscal.returns_count', 'Retours : {{count}}', { count: closure.totals?.returns_count || 0 })}
                                        {' · '}
                                        {t('fiscal.cancellations', 'Annulations : {{count}}', { count: closure.totals?.cancellations_count || 0 })}
                                        {' · '}
                                        {t('fiscal.tax', 'TVA')} {formatCurrency(closure.totals?.tax_total || 0)}
                                    </p>
                                    {taxBuckets.length > 0 && (
                                        <p className="text-[11px] text-sky-300/90 mt-0.5">
                                            {taxBuckets.map((b) => `TVA ${Number(b.rate || 0)}% : ${formatCurrency(Number(b.tax_amount) || 0)} (HT ${formatCurrency(Number(b.base_ht) || 0)})`).join(' · ')}
                                        </p>
                                    )}
                                    {Object.keys(closure.totals?.by_payment_method || {}).length > 0 && (
                                        <p className="text-[11px] text-slate-500">
                                            {Object.entries(closure.totals?.by_payment_method || {})
                                                .map(([method, amount]) => `${PAYMENT_LABELS[method] || method} ${formatCurrency(Number(amount) || 0)}`)
                                                .join(' · ')}
                                        </p>
                                    )}
                                    {(closure.totals?.debt_payments_count || 0) + (closure.totals?.debt_payments_cancelled_count || 0) > 0 && (
                                        <p className="text-[11px] text-emerald-300/80">
                                            {trWeb('web_text.reglements_de_dettes_31fe78', 'Règlements de dettes :')} {formatCurrency(Number(closure.totals?.debt_payments_net_total) || 0)}
                                            {debtMethods.length > 0 ? ` (${debtMethods.map(([m, amt]) => `${PAYMENT_LABELS[m] || m} ${formatCurrency(Number(amt) || 0)}`).join(', ')})` : ''}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="text-sm font-black text-white">{formatCurrency(closure.totals?.net_total || 0)}</span>
                                    <button
                                        onClick={() => void downloadArchive(closure)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white hover:bg-white/5"
                                    >
                                        <Download size={13} /> {t('fiscal.download', 'Archive')}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="mt-5 pt-4 border-t border-white/10">
                <button
                    onClick={() => void toggleEvents()}
                    className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:text-white"
                >
                    <ScrollText size={14} /> {showEvents ? trWeb('web_text.masquer_le_journal_des_evenements_jet_8d7bdb', 'Masquer le journal des événements (JET)') : trWeb('web_text.afficher_le_journal_des_evenements_jet_64573f', 'Afficher le journal des événements (JET)')}
                </button>
                {showEvents && (
                    <div className="mt-3 max-h-64 overflow-y-auto custom-scrollbar divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20 px-4">
                        {events.length === 0 ? (
                            <p className="py-3 text-xs text-slate-400">{trWeb('web_text.aucun_evenement_technique_enregistre_pour_l_731115', 'Aucun événement technique enregistré pour l\'instant.')}</p>
                        ) : events.map((ev) => (
                            <div key={ev.seq} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div>
                                    <span className="font-mono text-[10px] text-emerald-300 mr-2">#{ev.seq}</span>
                                    <span className="font-bold text-white">{ev.event_code}</span>
                                    <span className="text-slate-400"> — {ev.description}</span>
                                </div>
                                <span className="text-[11px] text-slate-500">
                                    {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : ''}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}
