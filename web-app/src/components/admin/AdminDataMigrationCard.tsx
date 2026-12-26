'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FileUp, RotateCcw, Store } from 'lucide-react';
import Button from '../ui/Button';
import { useFeedback } from '../ui/Feedback';
import DataMigrationModal from '../DataMigrationModal';
import { dataMigration, type MigrationAdminTarget, type MigrationBatch } from '../../services/api';

type Props = {
    userId: string;
    merchantName?: string;
    stores: Array<{ store_id: string; name: string }>;
    showToast: (message: string, type?: 'success' | 'error') => void;
    onChanged?: () => void;
};

export default function AdminDataMigrationCard({ userId, merchantName, stores, showToast, onChanged }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [selectedStoreId, setSelectedStoreId] = useState<string>(stores[0]?.store_id || '');
    const [batches, setBatches] = useState<MigrationBatch[]>([]);
    const [loadingBatches, setLoadingBatches] = useState(false);
    const [undoingId, setUndoingId] = useState<string | null>(null);
    const [modalOpen, setModalOpen] = useState(false);

    useEffect(() => {
        if (!stores.length) {
            setSelectedStoreId('');
            return;
        }
        if (!selectedStoreId || !stores.some((s) => s.store_id === selectedStoreId)) {
            setSelectedStoreId(stores[0].store_id);
        }
    }, [stores, selectedStoreId]);

    const selectedStore = stores.find((s) => s.store_id === selectedStoreId);
    const adminTarget: MigrationAdminTarget | undefined = selectedStoreId
        ? { userId, storeId: selectedStoreId, storeName: selectedStore?.name, merchantName }
        : undefined;

    const loadBatches = useCallback(async () => {
        if (!selectedStoreId) {
            setBatches([]);
            return;
        }
        setLoadingBatches(true);
        try {
            const res = await dataMigration.batches({ userId, storeId: selectedStoreId });
            setBatches(res.batches || []);
        } catch {
            setBatches([]);
        } finally {
            setLoadingBatches(false);
        }
    }, [userId, selectedStoreId]);

    useEffect(() => {
        void loadBatches();
    }, [loadBatches]);

    const handleUndo = async (batch: MigrationBatch) => {
        const ok = await confirmDialog({
            title: 'Annuler cette reprise concierge ?',
            message: `Les données ajoutées via « ${batch.file_name} » seront retirées (et les fiches modifiées restaurées). Les éléments utilisés depuis seront conservés.`,
            confirmLabel: 'Annuler la reprise',
            cancelLabel: 'Fermer',
            danger: true,
        });
        if (!ok || !adminTarget) return;
        setUndoingId(batch.batch_id);
        try {
            const res = await dataMigration.undo(batch.batch_id, adminTarget);
            showToast(
                `Reprise annulée : ${res.products_removed} produit(s), ${res.suppliers_removed || 0} fournisseur(s), ${res.customers_removed || 0} client(s), ${res.sales_removed} vente(s), ${res.expenses_removed || 0} dépense(s) retirés.`,
            );
            void loadBatches();
            onChanged?.();
        } catch (err: any) {
            showToast(err?.message || "Impossible d'annuler cette reprise.", 'error');
        } finally {
            setUndoingId(null);
        }
    };

    const formatDate = (value?: string) => {
        if (!value) return '—';
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="flex items-center gap-2 text-sm font-black text-white">
                        <FileUp size={16} className="text-primary" /> Reprise de données (concierge)
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                        Importez les produits, fournisseurs, clients, ventes ou dépenses à la place du commerçant. Chaque lot est tracé et annulable pendant 30 jours.
                    </p>
                </div>
                <Button
                    variant="primary"
                    size="sm"
                    disabled={!selectedStoreId}
                    onClick={() => setModalOpen(true)}
                >
                    <FileUp size={14} /> Importer des données
                </Button>
            </div>

            {stores.length === 0 ? (
                <p className="text-xs text-amber-300">Aucune boutique disponible pour ce compte.</p>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <Store size={12} /> Boutique cible :
                    </span>
                    <select
                        value={selectedStoreId}
                        onChange={(e) => setSelectedStoreId(e.target.value)}
                        className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-primary"
                    >
                        {stores.map((s) => (
                            <option key={s.store_id} value={s.store_id}>
                                {s.name} ({s.store_id.slice(-6)})
                            </option>
                        ))}
                    </select>
                </div>
            )}

            <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Reprises récentes {loadingBatches ? '…' : `(${batches.length})`}
                </p>
                {batches.length === 0 && !loadingBatches ? (
                    <p className="text-xs text-slate-500">Aucune reprise enregistrée pour cette boutique.</p>
                ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                        {batches.slice(0, 6).map((batch) => (
                            <div
                                key={batch.batch_id}
                                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs"
                            >
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-semibold text-white">{batch.file_name}</p>
                                    <p className="text-[11px] text-slate-400">
                                        {formatDate(batch.created_at)} · {batch.report?.products_created || 0} prod. · {batch.report?.suppliers_created || 0} fourn. · {batch.report?.customers_created || 0} cli. · {batch.report?.sales_created || 0} vtes
                                        {batch.concierge_admin_email ? ` · via ${batch.concierge_admin_email}` : ''}
                                    </p>
                                    {batch.status === 'undone' && (
                                        <span className="text-[10px] font-semibold text-rose-300">Annulée</span>
                                    )}
                                </div>
                                {batch.can_undo && (
                                    <Button
                                        variant="danger"
                                        size="sm"
                                        loading={undoingId === batch.batch_id}
                                        onClick={() => void handleUndo(batch)}
                                    >
                                        <RotateCcw size={12} /> Annuler
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {adminTarget && (
                <DataMigrationModal
                    isOpen={modalOpen}
                    adminTarget={adminTarget}
                    onClose={() => setModalOpen(false)}
                    onImported={() => {
                        void loadBatches();
                        onChanged?.();
                    }}
                />
            )}
        </div>
    );
}
