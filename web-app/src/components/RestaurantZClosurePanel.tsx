'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
    Calculator,
    CheckCircle2,
    Clock,
    Lock,
    Play,
    Receipt,
    RefreshCw,
    AlertTriangle,
} from 'lucide-react';
import { restaurant as restaurantApi } from '../services/api';
import { useDateFormatter } from '../hooks/useDateFormatter';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

const SERVICE_LABELS = ['Service Midi', 'Service Soir', trWeb('web_text.journee_complete_845f27', 'Journée complète')];

const PAYMENT_LABELS: Record<string, string> = {
    get cash() { return trWeb('web_text.especes_b7679d', 'Espèces'); },
    get wave() { return trWeb('web_text.wave_a24d60', 'Wave'); },
    get orange_money() { return trWeb('web_text.orange_money_578246', 'Orange Money'); },
    get mobile_money() { return trWeb('web_text.mobile_money_6a38d1', 'Mobile Money'); },
    get card() { return trWeb('web_text.carte_8bb683', 'Carte'); },
    get credit() { return trWeb('web_text.ardoise_credit_a1c10b', 'Ardoise / Crédit'); },
    get other() { return trWeb('web_text.autres_2f0dd0', 'Autres'); },
};

export default function RestaurantZClosurePanel() {
    useTranslation();
    const { formatCurrency } = useDateFormatter();
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [successMsg, setSuccessMsg] = useState<string | null>(null);

    const [isOpen, setIsOpen] = useState(false);
    const [session, setSession] = useState<any | null>(null);
    const [summary, setSummary] = useState<any | null>(null);
    const [blindClose, setBlindClose] = useState(false);
    const [zHistory, setZHistory] = useState<any[]>([]);

    const [openingCash, setOpeningCash] = useState('');
    const [serviceLabel, setServiceLabel] = useState('Journée complète');
    const [countedCash, setCountedCash] = useState('');
    const [closeNotes, setCloseNotes] = useState('');
    const [lastZReport, setLastZReport] = useState<any | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [cur, history] = await Promise.all([
                restaurantApi.currentCashSession(),
                restaurantApi.zReports().catch(() => []),
            ]);
            setIsOpen(Boolean(cur?.open));
            setSession(cur?.session || null);
            setSummary(cur?.summary || null);
            setBlindClose(Boolean(cur?.blind_cash_close));
            setZHistory(Array.isArray(history) ? history : []);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_charger_la_session_de_f298ac', 'Impossible de charger la session de caisse.'));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const handleOpen = async () => {
        if (!openingCash.trim()) {
            setError(trWeb('web_text.saisissez_le_fond_de_caisse_reellement_ba550a', 'Saisissez le fond de caisse réellement présent dans le tiroir (0 si aucun).'));
            return;
        }
        const amount = parseFloat(openingCash.replace(',', '.'));
        if (Number.isNaN(amount) || amount < 0) {
            setError(trWeb('web_text.saisissez_un_fond_de_caisse_valide_28d8cb', 'Saisissez un fond de caisse valide (0 ou plus).'));
            return;
        }
        setBusy(true);
        setError(null);
        setSuccessMsg(null);
        try {
            await restaurantApi.openCashSession({
                opening_cash: amount,
                service_label: serviceLabel,
            });
            setSuccessMsg(`Caisse ouverte (${serviceLabel}) avec ${formatCurrency(amount)} de fond de caisse.`);
            await load();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_d_ouvrir_la_caisse_85588d', 'Impossible d\'ouvrir la caisse.'));
        } finally {
            setBusy(false);
        }
    };

    const handleCancelOpening = async () => {
        setBusy(true);
        setError(null);
        setSuccessMsg(null);
        try {
            await restaurantApi.cancelCashSessionOpening();
            setOpeningCash('');
            setSuccessMsg('Ouverture annulée : aucune vente, aucune clôture Z émise.');
            await load();
        } catch (err: any) {
            setError(err?.message || "Impossible d'annuler l'ouverture.");
        } finally {
            setBusy(false);
        }
    };

    const handleClose = async () => {
        const amount = parseFloat(countedCash.replace(',', '.'));
        if (Number.isNaN(amount) || amount < 0) {
            setError(trWeb('web_text.saisissez_le_montant_des_especes_comptees_6a449b', 'Saisissez le montant des espèces comptées en tiroir.'));
            return;
        }
        setBusy(true);
        setError(null);
        setSuccessMsg(null);
        try {
            const z = await restaurantApi.closeCashSession({
                counted_cash: amount,
                notes: closeNotes.trim(),
            });
            setLastZReport(z);
            setCountedCash('');
            setCloseNotes('');
            setSuccessMsg(`Clôture ${z.z_number} enregistrée avec succès.`);
            await load();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_cloturer_la_caisse_fedac8', 'Impossible de clôturer la caisse.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="mb-8 rounded-3xl border border-white/10 bg-white/[0.03] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <Calculator size={18} className="text-primary" />
                        <h2 className="text-lg font-black text-white">{trWeb('web_text.caisse_du_service_cloture_z_7e939b', 'Caisse du service & Clôture Z')}</h2>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${
                            isOpen
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-500/15 text-slate-300 border-white/10'
                        }`}>
                            {isOpen ? 'Caisse ouverte' : trWeb('web_text.caisse_fermee_8f0e89', 'Caisse fermée')}
                        </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                        {trWeb('web_text.fond_de_caisse_lecture_x_en_43a12c', 'Fond de caisse, lecture X en direct, comptage espèces et clôture Z inaltérable par service.')} </p>
                </div>
                <button
                    type="button"
                    onClick={() => void load()}
                    disabled={loading}
                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 flex items-center gap-1.5"
                >
                    <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> {trWeb('web_text.actualiser_9d3b2a', 'Actualiser')} </button>
            </div>

            {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-300 flex items-center gap-2">
                    <AlertTriangle size={14} /> {error}
                </div>
            )}
            {successMsg && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={14} /> {successMsg}
                </div>
            )}

            {loading ? (
                <div className="py-8 text-center text-xs text-slate-400">{trWeb('web_text.chargement_de_la_session_de_caisse_ff7319', 'Chargement de la session de caisse...')}</div>
            ) : !isOpen ? (
                <div className="rounded-2xl border border-white/10 bg-black/20 p-5 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div>
                            <label className="block text-xs font-bold text-slate-400 mb-1.5">{trWeb('web_text.service_329cb8', 'Service')}</label>
                            <div className="flex flex-wrap gap-1.5">
                                {SERVICE_LABELS.map((lbl) => (
                                    <button
                                        key={lbl}
                                        type="button"
                                        onClick={() => setServiceLabel(lbl)}
                                        className={`rounded-xl px-3 py-2 text-xs font-bold border transition ${
                                            serviceLabel === lbl
                                                ? 'bg-primary text-white border-primary'
                                                : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                                        }`}
                                    >
                                        {lbl}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-400 mb-1.5">{trWeb('web_text.fond_de_caisse_initial_0f7cbf', 'Fond de caisse initial')}</label>
                            <input
                                type="number"
                                min="0"
                                value={openingCash}
                                onChange={(e) => setOpeningCash(e.target.value)}
                                className="w-full rounded-xl border border-white/10 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-primary"
                                placeholder="0 si aucun"
                            />
                        </div>
                        <div>
                            <button
                                type="button"
                                onClick={() => void handleOpen()}
                                disabled={busy || !openingCash.trim()}
                                className="btn-primary w-full rounded-xl py-2.5 px-4 text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                <Play size={15} /> {busy ? 'Ouverture...' : trWeb('web_text.ouvrir_la_caisse_7e98a3', 'Ouvrir la caisse')}
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                        <span className="font-bold text-white">{session?.service_label}</span>
                        <span>{trWeb('web_text.ouverte_par_dd0799', '· Ouverte par')} <strong className="text-white">{session?.opened_by_name || trWeb('web_text.equipe_1a7daf', 'Équipe')}</strong></span>
                        <span className="flex items-center gap-1">
                            <Clock size={12} /> {session?.opened_at ? new Date(session.opened_at).toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                        <span>{trWeb('web_text.fond_de_caisse_dd823a', '· Fond de caisse :')} <strong className="text-emerald-300">{formatCurrency(session?.opening_cash || 0)}</strong></span>
                    </div>

                    {summary && (
                        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                            <div className="rounded-2xl border border-white/10 bg-black/20 p-3.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{trWeb('web_text.ca_du_service_5e6933', 'CA du service')}</p>
                                <p className="mt-1 text-lg font-black text-emerald-400">{formatCurrency(summary.total_revenue || 0)}</p>
                                <p className="text-[11px] text-slate-400">{summary.sales_count || 0} addition(s)</p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-black/20 p-3.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Couverts / Ticket</p>
                                <p className="mt-1 text-lg font-black text-white">{summary.total_covers || 0} couv.</p>
                                <p className="text-[11px] text-slate-400">Moy. {formatCurrency(summary.avg_ticket || 0)}</p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-black/20 p-3.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Food Cost %</p>
                                <p className={`mt-1 text-lg font-black ${(summary.food_cost_percent || 0) > 40 ? 'text-rose-400' : (summary.food_cost_percent || 0) > 35 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                    {(summary.food_cost_percent || 0).toFixed(1)} %
                                </p>
                                <p className="text-[11px] text-slate-400">{trWeb('web_text.cout_4a4aa3', 'Coût')} {formatCurrency(summary.food_cost_amount || 0)}</p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-black/20 p-3.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pourboires &amp; Remises</p>
                                <p className="mt-1 text-sm font-black text-sky-300">+{formatCurrency(summary.tips_total || 0)}</p>
                                <p className="text-[11px] text-amber-300">Remises : -{formatCurrency(summary.discounts_total || 0)}</p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-black/20 p-3.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{trWeb('web_text.especes_attendues_017b03', 'Espèces attendues')}</p>
                                <p className="mt-1 text-lg font-black text-white">
                                    {blindClose ? trWeb('web_text.masque_a_l_aveugle_34a764', 'Masqué (à l’aveugle)') : formatCurrency(summary.expected_cash || 0)}
                                </p>
                                <p className="text-[11px] text-slate-400">Annulations : {summary.voided_count || 0}</p>
                            </div>
                        </div>
                    )}

                    {summary?.payment_breakdown && (
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(summary.payment_breakdown)
                                .filter(([, val]) => Number(val) > 0)
                                .map(([method, val]) => (
                                    <span key={method} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-200">
                                        {PAYMENT_LABELS[method] || method} : <strong>{formatCurrency(Number(val))}</strong>
                                    </span>
                                ))}
                        </div>
                    )}

                    {(!summary || (summary.sales_count || 0) === 0) && (
                        <button
                            type="button"
                            onClick={() => void handleCancelOpening()}
                            disabled={busy}
                            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/10 disabled:opacity-50"
                        >
                            {trWeb('web_text.annuler_cette_ouverture_aucune_vente_c2d933', 'Annuler cette ouverture (aucune vente)')} </button>
                    )}

                    <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                        <div>
                            <label className="block text-xs font-bold text-amber-200 mb-1.5">
                                {trWeb('web_text.especes_comptees_en_tiroir_b17ce4', 'Espèces comptées en tiroir *')} </label>
                            <input
                                type="number"
                                min="0"
                                value={countedCash}
                                onChange={(e) => setCountedCash(e.target.value)}
                                placeholder={trWeb('web_text.saisissez_le_montant_compte_e6f4cc', 'Saisissez le montant compté')}
                                className="w-full rounded-xl border border-white/10 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-amber-400"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-300 mb-1.5">{trWeb('web_text.note_de_cloture_optionnel_452fea', 'Note de clôture (optionnel)')}</label>
                            <input
                                type="text"
                                value={closeNotes}
                                onChange={(e) => setCloseNotes(e.target.value)}
                                placeholder={trWeb('web_text.ex_ras_ecart_explique_31f7eb', 'Ex: RAS, écart expliqué...')}
                                className="w-full rounded-xl border border-white/10 bg-slate-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-primary"
                            />
                        </div>
                        <div>
                            <button
                                type="button"
                                onClick={() => void handleClose()}
                                disabled={busy || !countedCash.trim()}
                                className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-2.5 px-4 text-sm flex items-center justify-center gap-2 disabled:opacity-40 transition"
                            >
                                <Lock size={15} /> {busy ? trWeb('web_text.cloture_48c66e', 'Clôture...') : trWeb('web_text.cloturer_le_service_z_5b00aa', 'Clôturer le service (Z)')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {lastZReport && (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-100 space-y-1">
                    <div className="font-black text-sm flex items-center gap-2">
                        <Receipt size={15} /> {trWeb('web_text.cloture_eb1339', 'Clôture')} {lastZReport.z_number} — {lastZReport.service_label}
                    </div>
                    <div>
                        Attendu : <strong>{formatCurrency(lastZReport.expected_cash)}</strong> {trWeb('web_text.compte_1c4bf4', '· Compté :')} <strong>{formatCurrency(lastZReport.counted_cash)}</strong> {trWeb('web_text.ecart_648bab', '· Écart :')}{' '}
                        <strong className={lastZReport.cash_variance === 0 ? 'text-emerald-300' : 'text-amber-300'}>
                            {lastZReport.cash_variance >= 0 ? '+' : ''}{formatCurrency(lastZReport.cash_variance)}
                        </strong>
                    </div>
                </div>
            )}

            {zHistory.length > 0 && (
                <div className="pt-2 border-t border-white/10">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-3">
                        {trWeb('web_text.dernieres_clotures_z_afa963', 'Dernières clôtures Z (')}{zHistory.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {zHistory.slice(0, 6).map((z) => (
                            <div key={z.z_id} className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-black text-white">{z.z_number}</span>
                                    <span className="text-[10px] text-slate-400">
                                        {z.closed_at ? new Date(z.closed_at).toLocaleDateString(getWebLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                                    </span>
                                </div>
                                <div className="text-slate-300">{z.service_label} · CA <strong>{formatCurrency(z.summary?.total_revenue || 0)}</strong></div>
                                <div className="flex items-center justify-between text-[11px]">
                                    <span className="text-slate-400">Food cost {(z.summary?.food_cost_percent || 0).toFixed(1)}%</span>
                                    <span className={z.cash_variance === 0 ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                                        {trWeb('web_text.ecart_c3b7ae', 'Écart :')} {z.cash_variance >= 0 ? '+' : ''}{formatCurrency(z.cash_variance || 0)}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
