'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
    CheckCircle2,
    AlertTriangle,
    Download,
    FileSpreadsheet,
    FileText,
    Settings2,
    ChevronDown,
    Save,
    RefreshCw,
    Globe2,
} from 'lucide-react';
import { accounting as accountingApi, settings as settingsApi } from '../services/api';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Standard = 'fec' | 'syscohada' | 'standard';

const ACCOUNT_FIELDS: Array<{ key: string; label: string }> = [
    { key: 'customer', get label() { return trWeb('web_text.clients_28e22f', 'Clients'); } },
    { key: 'sales_goods', get label() { return trWeb('web_text.ventes_de_marchandises_5ea3df', 'Ventes de marchandises'); } },
    { key: 'sales_services', get label() { return trWeb('web_text.prestations_de_services_484e1a', 'Prestations de services'); } },
    { key: 'vat_collected', get label() { return trWeb('web_text.tva_collectee_e21500', 'TVA collectée'); } },
    { key: 'cash', get label() { return trWeb('web_text.caisse_ce5a5c', 'Caisse'); } },
    { key: 'bank', label: 'Banque' },
    { key: 'mobile_money', get label() { return trWeb('web_text.mobile_money_6a38d1', 'Mobile Money'); } },
    { key: 'expenses_default', get label() { return trWeb('web_text.charges_defaut_198c3e', 'Charges (défaut)'); } },
    { key: 'merchandise_purchase', get label() { return trWeb('web_text.achats_de_marchandises_afb758', 'Achats de marchandises'); } },
    { key: 'supplier', get label() { return trWeb('web_text.fournisseurs_06b6d8', 'Fournisseurs'); } },
];

const STANDARD_OPTIONS: Array<{ id: Standard; label: string; shortTitle: string; subtitle: string }> = [
    {
        id: 'fec',
        label: 'FEC — France (DGFiP)',
        shortTitle: 'Export comptable FEC (France — DGFiP)',
        get subtitle() { return trWeb('web_text.fichier_des_ecritures_comptables_18_colonnes_8666e0', 'Fichier des Écritures Comptables (18 colonnes, art. A.47 A-1 du LPF) et classeur Excel PCG.'); },
    },
    {
        id: 'syscohada',
        get label() { return trWeb('web_text.syscohada_revise_ohada_823af5', 'SYSCOHADA Révisé (OHADA)'); },
        get shortTitle() { return trWeb('web_text.export_comptable_syscohada_revise_5c5dd2', 'Export comptable SYSCOHADA Révisé'); },
        get subtitle() { return trWeb('web_text.journal_balance_generale_et_synthese_tva_8cf44b', 'Journal, Balance Générale et Synthèse TVA adaptés à la zone OHADA / UEMOA.'); },
    },
    {
        id: 'standard',
        label: 'Journal comptable standard',
        shortTitle: 'Export comptable (Journal & Balance)',
        get subtitle() { return trWeb('web_text.ecritures_en_partie_double_balance_generale_ac9499', 'Écritures en partie double, Balance Générale et synthèse prêtes pour votre expert-comptable.'); },
    },
];

function getStandardMeta(std: Standard) {
    return STANDARD_OPTIONS.find((opt) => opt.id === std) || STANDARD_OPTIONS[2];
}

export default function AccountingExportsCard({
    formatCurrency,
    startDate,
    endDate,
    days,
    storeId,
}: {
    formatCurrency: (value: number) => string;
    startDate?: string;
    endDate?: string;
    days?: number;
    storeId?: string;
}) {
    useTranslation();
    const [standard, setStandard] = useState<Standard | null>(null);
    const [preview, setPreview] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [downloading, setDownloading] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [successMsg, setSuccessMsg] = useState('');
    const [showStandardPicker, setShowStandardPicker] = useState(false);
    const [showAccounts, setShowAccounts] = useState(false);
    const [draftAccounts, setDraftAccounts] = useState<{ pcg: Record<string, string>; syscohada: Record<string, string> }>({
        pcg: {},
        syscohada: {},
    });
    const [savingAccounts, setSavingAccounts] = useState(false);

    const activeStandard: Standard = standard
        || (preview?.recommended_standard === 'fec' || preview?.recommended_standard === 'syscohada' || preview?.recommended_standard === 'standard'
            ? preview.recommended_standard
            : 'standard');
    const meta = getStandardMeta(activeStandard);

    const loadPreview = useCallback(async (chosenStandard?: Standard | null) => {
        setLoading(true);
        setError('');
        try {
            const data = await accountingApi.getExportPreview(
                chosenStandard || undefined,
                days,
                startDate,
                endDate,
                storeId,
            );
            setPreview(data);
            if (!chosenStandard && (data?.recommended_standard === 'fec' || data?.recommended_standard === 'syscohada' || data?.recommended_standard === 'standard')) {
                setStandard(data.recommended_standard);
            }
            if (data?.export_config) {
                setDraftAccounts({
                    pcg: { ...(data.export_config.pcg || {}) },
                    syscohada: { ...(data.export_config.syscohada || {}) },
                });
            }
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_preparer_l_apercu_des_d7e5df', 'Impossible de préparer l\'aperçu des exports comptables.'));
        } finally {
            setLoading(false);
        }
    }, [days, endDate, startDate, storeId]);

    useEffect(() => {
        void loadPreview(standard);
    }, [loadPreview, standard]);

    const handleDownloadFec = async () => {
        setDownloading('fec');
        setError('');
        setSuccessMsg('');
        try {
            const filename = await accountingApi.downloadFec(days, startDate, endDate, storeId);
            setSuccessMsg(`Fichier FEC téléchargé : ${filename}`);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_telecharger_le_fichier_fec_edf214', 'Impossible de télécharger le fichier FEC.'));
        } finally {
            setDownloading(null);
        }
    };

    const handleDownloadSpreadsheet = async (format: 'xlsx' | 'csv') => {
        setDownloading(format);
        setError('');
        setSuccessMsg('');
        try {
            const filename = await accountingApi.downloadSpreadsheet(format, activeStandard, days, startDate, endDate, storeId);
            setSuccessMsg(`Export comptable téléchargé : ${filename}`);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_telecharger_l_export_6471d3', 'Impossible de télécharger l\'export ({{v0}}).', { v0: (format.toUpperCase()) }));
        } finally {
            setDownloading(null);
        }
    };

    const handleSaveAccounts = async () => {
        setSavingAccounts(true);
        setError('');
        setSuccessMsg('');
        try {
            await settingsApi.update({ accounting_export_config: draftAccounts });
            setSuccessMsg('Plan comptable personnalisé enregistré pour cette boutique.');
            await loadPreview(activeStandard);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_d_enregistrer_le_plan_comptable_cb4b77', 'Impossible d\'enregistrer le plan comptable.'));
        } finally {
            setSavingAccounts(false);
        }
    };

    const accountBucketKey = activeStandard === 'syscohada' ? 'syscohada' : 'pcg';

    return (
        <section
            id="accounting-exports-card"
            className="mt-6 rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-sm"
        >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-black tracking-tight text-white">
                            {meta.shortTitle}
                        </h3>
                        {preview?.country_code && (
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                                {preview.country_code} · {preview.currency || ''}
                            </span>
                        )}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-400">
                        {meta.subtitle} {trWeb('web_text.les_tickets_en_mode_formation_et_e23678', 'Les tickets en mode formation et les règlements annulés sont exclus automatiquement.')} </p>
                </div>

                <button
                    type="button"
                    onClick={() => setShowStandardPicker((v) => !v)}
                    className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
                >
                    <Globe2 size={13} />
                    Autre norme comptable
                    <ChevronDown size={13} className={`transition-transform ${showStandardPicker ? 'rotate-180' : ''}`} />
                </button>
            </div>

            {showStandardPicker && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-2">
                    {STANDARD_OPTIONS.map((opt) => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                                setStandard(opt.id);
                                setShowStandardPicker(false);
                            }}
                            className={`rounded-xl px-3.5 py-2 text-xs font-black transition ${
                                activeStandard === opt.id
                                    ? 'bg-primary text-white shadow-lg shadow-primary/20'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            )}

            {error && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
                    <AlertTriangle size={16} className="shrink-0" />
                    <span>{error}</span>
                </div>
            )}
            {successMsg && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200">
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span>{successMsg}</span>
                </div>
            )}

            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{trWeb('web_text.ecritures_7bfac2', 'Écritures')}</p>
                    <p className="mt-1 text-xl font-black text-white">
                        {loading ? '—' : Number(preview?.entries_count || 0).toLocaleString(getWebLocale())}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                        {loading ? '' : `${Number(preview?.lines_count || 0).toLocaleString(getWebLocale())} lignes`}
                    </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{trWeb('web_text.total_debit_7d4d4a', 'Total Débit')}</p>
                    <p className="mt-1 text-xl font-black text-white">
                        {loading ? '—' : formatCurrency(Number(preview?.total_debit || 0))}
                    </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{trWeb('web_text.total_credit_b8b591', 'Total Crédit')}</p>
                    <p className="mt-1 text-xl font-black text-white">
                        {loading ? '—' : formatCurrency(Number(preview?.total_credit || 0))}
                    </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{trWeb('web_text.equilibre_9f5b5f', 'Équilibre')}</p>
                    {loading ? (
                        <p className="mt-1 text-sm font-bold text-slate-400">{trWeb('web_text.verification_30a679', 'Vérification…')}</p>
                    ) : preview?.balanced ? (
                        <p className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-black text-emerald-300">
                            <CheckCircle2 size={16} /> {trWeb('web_text.equilibre_4e3141', 'Équilibré')} </p>
                    ) : (
                        <p className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-black text-rose-300">
                            <AlertTriangle size={16} /> {trWeb('web_text.a_verifier_8f5f72', 'À vérifier')} </p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-400">{trWeb('web_text.debit_credit_f06835', 'Débit = Crédit')}</p>
                </div>
            </div>

            {Array.isArray(preview?.journal_summary) && preview.journal_summary.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                    {preview.journal_summary.map((j: any) => (
                        <div
                            key={j.journal_code}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/40 px-3 py-1.5 text-xs"
                        >
                            <span className="font-black text-primary">{j.journal_code}</span>
                            <span className="text-slate-300">{j.journal_label}</span>
                            <span className="text-slate-500">·</span>
                            <span className="font-bold text-white">{j.entries_count} {trWeb('web_text.ecr_02be12', 'écr.')}</span>
                        </div>
                    ))}
                </div>
            )}

            {Array.isArray(preview?.warnings) && preview.warnings.length > 0 && (
                <div className="mt-4 space-y-2 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4">
                    {preview.warnings.map((w: string, i: number) => (
                        <p key={i} className="flex items-start gap-2 text-xs text-amber-100">
                            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" />
                            <span>{w}</span>
                        </p>
                    ))}
                </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
                {activeStandard === 'fec' ? (
                    <>
                        <button
                            type="button"
                            onClick={() => void handleDownloadFec()}
                            disabled={loading || downloading !== null}
                            className="btn-primary inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-black shadow-lg shadow-primary/20 disabled:opacity-50"
                        >
                            <Download size={16} />
                            {downloading === 'fec'
                                ? trWeb('web_text.generation_du_fec_fbefd2', 'Génération du FEC…')
                                : trWeb('web_text.telecharger_le_fec_0c15f2', 'Télécharger le FEC ({{v0}})', { v0: (preview?.filename_fec || 'FEC.txt') })}
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleDownloadSpreadsheet('xlsx')}
                            disabled={loading || downloading !== null}
                            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10 disabled:opacity-50"
                        >
                            <FileSpreadsheet size={16} />
                            {downloading === 'xlsx' ? trWeb('web_text.generation_excel_f52871', 'Génération Excel…') : 'Excel comptable (.xlsx)'}
                        </button>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            onClick={() => void handleDownloadSpreadsheet('xlsx')}
                            disabled={loading || downloading !== null}
                            className="btn-primary inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-black shadow-lg shadow-primary/20 disabled:opacity-50"
                        >
                            <FileSpreadsheet size={16} />
                            {downloading === 'xlsx' ? trWeb('web_text.generation_excel_f52871', 'Génération Excel…') : trWeb('web_text.telecharger_excel_xlsx_3_onglets_26bd6f', 'Télécharger Excel (.xlsx · 3 onglets)')}
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleDownloadSpreadsheet('csv')}
                            disabled={loading || downloading !== null}
                            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10 disabled:opacity-50"
                        >
                            <FileText size={16} />
                            {downloading === 'csv' ? 'Export CSV…' : trWeb('web_text.telecharger_csv_7a1a04', 'Télécharger CSV')}
                        </button>
                    </>
                )}

                <button
                    type="button"
                    onClick={() => void loadPreview(activeStandard)}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
                >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    {trWeb('web_text.actualiser_9d3b2a', 'Actualiser')} </button>

                <button
                    type="button"
                    onClick={() => setShowAccounts((v) => !v)}
                    className="ml-auto inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
                >
                    <Settings2 size={14} />
                    Plan comptable ({activeStandard === 'syscohada' ? 'SYSCOHADA' : activeStandard === 'fec' ? 'PCG' : 'Standard'})
                    <ChevronDown size={14} className={`transition-transform ${showAccounts ? 'rotate-180' : ''}`} />
                </button>
            </div>

            {showAccounts && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/50 p-5">
                    <p className="text-xs text-slate-400">
                        {trWeb('web_text.ajustez_les_numeros_de_comptes_si_a1ec6e', 'Ajustez les numéros de comptes si votre expert-comptable utilise une numérotation spécifique (3 à 12 caractères alphanumériques).')} </p>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        {ACCOUNT_FIELDS.map(({ key, label }) => (
                            <label key={key} className="block">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    {label}
                                </span>
                                <input
                                    type="text"
                                    value={draftAccounts[accountBucketKey]?.[key] || ''}
                                    onChange={(e) => {
                                        const val = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
                                        setDraftAccounts((prev) => ({
                                            ...prev,
                                            [accountBucketKey]: {
                                                ...prev[accountBucketKey],
                                                [key]: val,
                                            },
                                        }));
                                    }}
                                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 font-mono text-xs font-bold text-white focus:border-primary focus:outline-none"
                                />
                            </label>
                        ))}
                    </div>
                    <div className="mt-4 flex justify-end">
                        <button
                            type="button"
                            onClick={() => void handleSaveAccounts()}
                            disabled={savingAccounts}
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/20 px-4 py-2 text-xs font-black text-emerald-200 border border-emerald-500/30 transition hover:bg-emerald-500/30 disabled:opacity-50"
                        >
                            <Save size={14} />
                            {savingAccounts ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.enregistrer_le_plan_comptable_15ad85', 'Enregistrer le plan comptable')}
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}
