'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Globe, Loader2, X } from 'lucide-react';
import { dataMigration, type WebsiteImportJob } from '../services/api';
import DataMigrationModal from './DataMigrationModal';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    onImported?: () => void;
};

export default function WebsiteImportBanner({ onImported }: Props) {
    useTranslation();
    const [job, setJob] = useState<WebsiteImportJob | null>(null);
    const [modalOpen, setModalOpen] = useState(false);
    const [dismissing, setDismissing] = useState(false);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const stopPolling = useCallback(() => {
        if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
    }, []);

    const startPolling = useCallback((jobId: string) => {
        stopPolling();
        pollRef.current = setInterval(async () => {
            try {
                const updated = await dataMigration.getWebsiteJob(jobId);
                setJob(updated);
                if (updated.status !== 'running') {
                    stopPolling();
                }
            } catch {
                stopPolling();
            }
        }, 3000);
    }, [stopPolling]);

    const loadLatest = useCallback(async () => {
        try {
            const res = await dataMigration.getLatestWebsiteJob();
            const latest = res?.job || null;
            setJob(latest);
            if (latest?.status === 'running' && latest.job_id) {
                startPolling(latest.job_id);
            } else {
                stopPolling();
            }
        } catch {
            // Silently ignore if unavailable (e.g. offline)
        }
    }, [startPolling, stopPolling]);

    useEffect(() => {
        void loadLatest();
        return () => stopPolling();
    }, [loadLatest, stopPolling]);

    const handleDismiss = async () => {
        if (!job || dismissing) return;
        setDismissing(true);
        stopPolling();
        try {
            await dataMigration.dismissWebsiteJob(job.job_id);
        } catch {
            // Hide locally even if network hiccups
        } finally {
            setJob(null);
            setDismissing(false);
        }
    };

    if (!job) return null;

    const productTable = (job.draft?.tables || []).find((t) => t.kind === 'products');
    const readyCount = (productTable?.products_ready || 0) + (productTable?.products_to_update || 0);
    const collectionsCount = job.draft?.website_collections_count || job.collections_found || 0;
    const domainLabel = job.domain || job.source_url;

    return (
        <>
            {job.status === 'running' && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/10 px-4 py-3 text-sm text-sky-100">
                    <Loader2 size={18} className="shrink-0 animate-spin text-sky-300" />
                    <div className="min-w-0 flex-1">
                        <p className="font-bold text-white">
                            {trWeb('web_text.preparation_de_votre_catalogue_depuis_3c10e1', 'Préparation de votre catalogue depuis')} {domainLabel} {trWeb('web_text.en_cours_2a487e', 'en cours…')} </p>
                        <p className="text-xs text-sky-200/90">
                            {job.stage || trWeb('web_text.analyse_des_produits_categories_variantes_et_ea82e0', 'Analyse des produits, catégories, variantes et photos.')}
                            {(job.discovered || 0) > 0 ? ` (${job.extracted || 0}/${job.discovered})` : ''}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleDismiss()}
                        aria-label={trWeb('web_text.masquer_adb05f', 'Masquer')}
                        className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {job.status === 'completed' && job.draft && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                    <CheckCircle2 size={20} className="shrink-0 text-emerald-300" />
                    <div className="min-w-0 flex-1">
                        <p className="font-bold text-white">
                            {trWeb('web_text.votre_catalogue_depuis_0d42d2', 'Votre catalogue depuis')} {domainLabel} {trWeb('web_text.est_pret_ff5aa7', 'est prêt !')} </p>
                        <p className="text-xs text-emerald-100/90">
                            {readyCount > 0 ? trWeb('web_text.produit_s_prepare_s_cb3dac', '{{v0}} produit(s) préparé(s)', { v0: (readyCount) }) : trWeb('web_text.apercu_pret_700fa9', 'Aperçu prêt')}
                            {collectionsCount > 0 ? ` · ${collectionsCount} collection(s)` : ''}
                            {' · '}{trWeb('web_text.rien_n_est_enregistre_avant_votre_d7d99b', 'Rien n\'est enregistré avant votre validation.')} </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setModalOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                    >
                        <Globe size={14} />
                        {trWeb('web_text.verifier_et_importer_2a4144', 'Vérifier et importer')} </button>
                    <button
                        type="button"
                        onClick={() => void handleDismiss()}
                        aria-label={trWeb('web_text.masquer_adb05f', 'Masquer')}
                        className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {job.status === 'failed' && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                    <AlertCircle size={18} className="shrink-0 text-amber-300" />
                    <div className="min-w-0 flex-1">
                        <p className="font-bold text-white">
                            {trWeb('web_text.import_depuis_f5f557', 'Import depuis')} {domainLabel} interrompu
                        </p>
                        <p className="text-xs text-amber-100/90">
                            {job.error || trWeb('web_text.nous_n_avons_pas_pu_lire_7c7aa5', 'Nous n\'avons pas pu lire ce site automatiquement.')}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setModalOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/20 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-500/30"
                    >
                        Corriger l&apos;adresse / CSV
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDismiss()}
                        aria-label={trWeb('web_text.masquer_adb05f', 'Masquer')}
                        className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            <DataMigrationModal
                isOpen={modalOpen}
                initialDraft={job.status === 'completed' ? job.draft : null}
                initialMode={job.status === 'failed' ? 'website' : 'home'}
                initialWebsiteUrl={job.status === 'failed' ? job.source_url : ''}
                onClose={() => {
                    setModalOpen(false);
                    void loadLatest();
                }}
                onImported={() => {
                    setModalOpen(false);
                    setJob(null);
                    onImported?.();
                }}
            />
        </>
    );
}
