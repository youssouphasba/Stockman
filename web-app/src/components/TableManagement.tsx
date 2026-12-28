'use client';
import { useFeedback } from './ui/Feedback';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    Plus,
    Trash2,
    Users,
    Check,
    X,
    Clock,
    DollarSign,
    UtensilsCrossed,
    Layers,
    RefreshCw,
    ChevronDown,
    Map,
    LayoutGrid,
    GitMerge,
    Move,
} from 'lucide-react';
import { tables as tablesApi, userFeatures as userFeaturesApi } from '../services/api';
import { TABLE_SHAPES, TABLE_ZONES, type TableShape } from '../../../shared/restaurant';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

interface Table {
    table_id: string;
    name: string;
    capacity: number;
    status: 'free' | 'occupied' | 'bill_requested' | 'reserved' | 'cleaning';
    current_sale_id?: string;
    occupied_since?: string;
    current_amount?: number;
    covers?: number;
    waiter_name?: string | null;
    zone?: string;
    pos_x?: number | null;
    pos_y?: number | null;
    shape?: TableShape;
    merged_table_names?: string[];
}

interface TableManagementProps {
    onTableSelect?: (table: Table) => void;
}

const STATUS_COLORS: Record<string, { border: string; bg: string; text: string; badge: string; dot: string }> = {
    free: {
        border: 'border-[#22c55e]/50',
        bg: 'hover:bg-[#22c55e]/5',
        text: 'text-[#22c55e]',
        badge: 'bg-[#22c55e]/15 text-[#22c55e] border-[#22c55e]/30',
        dot: 'bg-[#22c55e]',
    },
    occupied: {
        border: 'border-[#f59e0b]/50',
        bg: 'hover:bg-[#f59e0b]/5',
        text: 'text-[#f59e0b]',
        badge: 'bg-[#f59e0b]/15 text-[#f59e0b] border-[#f59e0b]/30',
        dot: 'bg-[#f59e0b]',
    },
    bill_requested: {
        border: 'border-[#8b5cf6]/60',
        bg: 'hover:bg-[#8b5cf6]/5',
        text: 'text-[#a78bfa]',
        badge: 'bg-[#8b5cf6]/15 text-[#c4b5fd] border-[#8b5cf6]/30',
        dot: 'bg-[#8b5cf6]',
    },
    reserved: {
        border: 'border-[#3b82f6]/50',
        bg: 'hover:bg-[#3b82f6]/5',
        text: 'text-[#3b82f6]',
        badge: 'bg-[#3b82f6]/15 text-[#3b82f6] border-[#3b82f6]/30',
        dot: 'bg-[#3b82f6]',
    },
    cleaning: {
        border: 'border-[#6b7280]/50',
        bg: 'hover:bg-[#6b7280]/5',
        text: 'text-[#6b7280]',
        badge: 'bg-[#6b7280]/15 text-[#6b7280] border-[#6b7280]/30',
        dot: 'bg-[#6b7280]',
    },
};

const STATUS_LABELS: Record<string, string> = {
    get free() { return trWeb('web_text.libre_a68851', 'Libre'); },
    get occupied() { return trWeb('web_text.occupee_05a228', 'Occupée'); },
    get bill_requested() { return trWeb('web_text.addition_demandee_f136a7', 'Addition demandée'); },
    get reserved() { return trWeb('web_text.reservee_dc197e', 'Réservée'); },
    get cleaning() { return trWeb('web_text.nettoyage_01010a', 'Nettoyage'); },
};

type TableActionType = 'reserve' | 'seat' | 'bill' | 'clean' | 'free';

const TABLE_ACTIONS: Record<Table['status'], Array<{ action: TableActionType; label: string }>> = {
    free: [
        { action: 'reserve', get label() { return trWeb('web_text.reserver_254b0a', 'Réserver'); } },
        { action: 'seat', label: 'Installer' },
    ],
    reserved: [
        { action: 'seat', get label() { return trWeb('web_text.marquer_arrivee_200a98', 'Marquer arrivée'); } },
        { action: 'free', get label() { return trWeb('web_text.liberer_944910', 'Libérer'); } },
    ],
    occupied: [
        { action: 'bill', label: "Demander l'addition" },
        { action: 'clean', get label() { return trWeb('web_text.passer_en_nettoyage_32c6e4', 'Passer en nettoyage'); } },
    ],
    bill_requested: [
        { action: 'clean', get label() { return trWeb('web_text.passer_en_nettoyage_32c6e4', 'Passer en nettoyage'); } },
        { action: 'free', get label() { return trWeb('web_text.liberer_944910', 'Libérer'); } },
    ],
    cleaning: [
        { action: 'free', label: 'Marquer propre' },
        { action: 'reserve', get label() { return trWeb('web_text.reserver_254b0a', 'Réserver'); } },
    ],
};

type FilterTab = 'all' | 'free' | 'occupied' | 'bill_requested' | 'reserved' | 'cleaning';

function formatElapsed(dateStr: string): string {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function formatAmount(amount: number): string {
    const digits = Math.round(Math.abs(amount) * 100) % 100 === 0 ? 0 : 2;
    return new Intl.NumberFormat(getWebLocale(), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(amount);
}

interface ContextMenuProps {
    table: Table;
    position: { x: number; y: number };
    onClose: () => void;
    onAction: (table: Table, action: TableActionType) => void;
    onTransfer: (table: Table) => void;
    onMerge: (table: Table) => void;
    onDelete: (id: string) => void;
}

function ContextMenu({ table, position, onClose, onAction, onTransfer, onMerge, onDelete }: ContextMenuProps) {
    useTranslation();
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                onClose();
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onClose]);

    const actions = TABLE_ACTIONS[table.status] || [];
    const menuStyle: React.CSSProperties = {
        position: 'fixed',
        top: Math.min(position.y, window.innerHeight - 220),
        left: Math.min(position.x, window.innerWidth - 200),
        zIndex: 9999,
    };

    return (
        <div
            ref={menuRef}
            style={menuStyle}
            className="w-48 overflow-hidden rounded-xl border border-white/10 bg-surface-raised shadow-2xl"
        >
            <div className="border-b border-white/10 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                {table.name}
            </div>
            <div className="py-1">
                {actions.map(({ action, label }) => {
                    const targetStatus =
                        action === 'seat'
                            ? 'occupied'
                            : action === 'bill'
                                ? 'bill_requested'
                                : action === 'clean'
                                    ? 'cleaning'
                                    : action === 'reserve'
                                        ? 'reserved'
                                        : 'free';
                    return (
                        <button
                            key={action}
                            onClick={() => {
                                onAction(table, action);
                                onClose();
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-white/5"
                        >
                            <span className={`h-2 w-2 rounded-full ${STATUS_COLORS[targetStatus]?.dot}`} />
                            {label}
                        </button>
                    );
                })}
                {(table.status === 'occupied' || table.status === 'bill_requested') && (
                    <>
                        <button
                            onClick={() => {
                                onTransfer(table);
                                onClose();
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-sky-300 transition-colors hover:bg-white/5"
                        >
                            <Layers size={13} /> {trWeb('web_text.transferer_la_table_af95fc', 'Transférer la table')} </button>
                        <button
                            onClick={() => {
                                onMerge(table);
                                onClose();
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-violet-300 transition-colors hover:bg-white/5"
                        >
                            <GitMerge size={13} /> {trWeb('web_text.fusionner_des_tables_334766', 'Fusionner des tables')} </button>
                    </>
                )}
                <div className="my-1 border-t border-white/10" />
                <button
                    onClick={() => {
                        onDelete(table.table_id);
                        onClose();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-rose-400 transition-colors hover:bg-rose-500/10"
                >
                    <Trash2 size={13} /> {trWeb('web_text.supprimer_1acfc1', 'Supprimer')} </button>
            </div>
        </div>
    );
}

function OccupiedTimer({ since }: { since: string }) {
    const [elapsed, setElapsed] = useState(() => formatElapsed(since));

    useEffect(() => {
        const interval = setInterval(() => setElapsed(formatElapsed(since)), 30_000);
        return () => clearInterval(interval);
    }, [since]);

    return (
        <span className="flex items-center gap-1 font-mono text-xs font-bold text-[#f59e0b]">
            <Clock size={11} /> {elapsed}
        </span>
    );
}

interface TableCardProps {
    table: Table;
    onClick: (table: Table) => void;
    onContextMenu: (table: Table, e: React.MouseEvent) => void;
}

function TableCard({ table, onClick, onContextMenu }: TableCardProps) {
    const colors = STATUS_COLORS[table.status] ?? STATUS_COLORS.free;
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleTouchStart = (e: React.TouchEvent) => {
        longPressTimer.current = setTimeout(() => {
            const touch = e.touches[0];
            onContextMenu(table, {
                clientX: touch.clientX,
                clientY: touch.clientY,
            } as unknown as React.MouseEvent);
        }, 600);
    };

    const handleTouchEnd = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    return (
        <div
            onClick={() => onClick(table)}
            onContextMenu={e => {
                e.preventDefault();
                onContextMenu(table, e);
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchMove={handleTouchEnd}
            className={`
                group relative cursor-pointer select-none rounded-2xl border-2 bg-surface-raised p-5
                transition-all duration-200
                ${colors.border} ${colors.bg}
                hover:scale-[1.02] hover:shadow-lg active:scale-[0.98]
            `}
        >
            <div className="mb-0.5 pr-4 text-lg font-bold leading-tight text-white">
                {table.name}
            </div>

            <div className="mb-3 flex items-center gap-1 text-xs text-slate-400">
                <Users size={11} />
                <span>{table.capacity} couvert{table.capacity > 1 ? 's' : ''}</span>
            </div>

            <div className="mb-3 flex items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${colors.badge}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${colors.dot}`} />
                    {STATUS_LABELS[table.status] ?? table.status}
                </span>
            </div>

            {(table.status === 'occupied' || table.status === 'bill_requested') && (
                <div className="space-y-1.5 border-t border-white/5 pt-2.5">
                    {table.occupied_since && <OccupiedTimer since={table.occupied_since} />}
                    {table.waiter_name && (
                        <div className="text-[11px] font-medium text-sky-300 truncate">
                            Serveur : {table.waiter_name}
                        </div>
                    )}
                    {table.covers != null && table.covers > 0 && (
                        <div className="flex items-center gap-1 text-xs text-slate-400">
                            <UtensilsCrossed size={11} />
                            <span>{table.covers} assis</span>
                        </div>
                    )}
                    {table.current_amount != null && table.current_amount > 0 && (
                        <div className="flex items-center gap-1 text-xs font-bold text-emerald-400">
                            <DollarSign size={11} />
                            <span>{formatAmount(table.current_amount)}</span>
                        </div>
                    )}
                </div>
            )}

            <div className="absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100">
                <ChevronDown size={12} className="text-slate-600" />
            </div>
        </div>
    );
}

export default function TableManagement({ onTableSelect }: TableManagementProps) {
    useTranslation();
    const { confirm: confirmDialog, notify } = useFeedback();
    const [tableList, setTableList] = useState<Table[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<FilterTab>('all');
    const [showCreate, setShowCreate] = useState(false);
    const [viewMode, setViewMode] = useState<'grid' | 'floorplan'>('grid');
    const [selectedZone, setSelectedZone] = useState<string>('Toutes');
    const [editPlanMode, setEditPlanMode] = useState(false);
    const [movingTableId, setMovingTableId] = useState<string | null>(null);
    const [newName, setNewName] = useState('');
    const [newCapacity, setNewCapacity] = useState(4);
    const [newZone, setNewZone] = useState<string>('Salle');
    const [newShape, setNewShape] = useState<TableShape>('square');
    const [saving, setSaving] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ table: Table; position: { x: number; y: number } } | null>(null);
    const [transferSource, setTransferSource] = useState<Table | null>(null);
    const [mergeTarget, setMergeTarget] = useState<Table | null>(null);
    const [mergeSelectedIds, setMergeSelectedIds] = useState<string[]>([]);
    const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
    const [loadError, setLoadError] = useState<string | null>(null);
    const [consultationOnly, setConsultationOnly] = useState(false);

    const load = useCallback(async () => {
        try {
            const data = await tablesApi.list();
            setTableList(data || []);
            setLastRefresh(new Date());
            setLoadError(null);
        } catch (err: any) {
            setLoadError(err?.message || trWeb('web_text.impossible_de_charger_la_salle_c723d2', 'Impossible de charger la salle.'));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        userFeaturesApi.get().then((f: any) => setConsultationOnly(Boolean(f?.web_consultation_only))).catch(() => {});
        load();
        const interval = setInterval(load, 30_000);
        return () => clearInterval(interval);
    }, [load]);

    const handleTableClick = (table: Table) => {
        onTableSelect?.(table);
    };

    const handleTableAction = async (table: Table, action: TableActionType) => {
        if (consultationOnly) { notify(trWeb('web_text.web_en_consultation_starter_pro_actions_f7b92f', 'Web en consultation (Starter/Pro) : actions salle depuis l’application mobile.'), 'error'); return; }
        try {
            const updated = action === 'seat'
                ? await tablesApi.seat(table.table_id, { covers: table.covers })
                : await tablesApi.act(table.table_id, action);

            setTableList(prev =>
                prev.map(t => (t.table_id === table.table_id ? { ...t, ...(updated || {}) } : t))
            );
        } catch (err: any) {
            console.error('Failed to run table action:', err);
            notify(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_la_808151', 'Impossible de mettre à jour la table.'), 'error');
        }
    };

    const handleCreate = async () => {
        if (consultationOnly) { notify(trWeb('web_text.web_en_consultation_starter_pro_creation_298c6a', 'Web en consultation (Starter/Pro) : création depuis l’application mobile.'), 'error'); return; }
        if (!newName.trim()) return;
        setSaving(true);
        try {
            const idx = tableList.length;
            const created = await tablesApi.create({
                name: newName.trim(),
                capacity: newCapacity,
                zone: newZone,
                shape: newShape,
                pos_x: Math.min(88, 15 + ((idx % 5) * 18)),
                pos_y: Math.min(88, 18 + (Math.floor(idx / 5) * 24)),
            });
            setTableList(prev => [...prev, created]);
            setNewName('');
            setNewCapacity(4);
            setNewZone('Salle');
            setNewShape('square');
            setShowCreate(false);
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_de_creer_la_table_e6d724', 'Impossible de créer la table.'), 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (consultationOnly) { notify(trWeb('web_text.web_en_consultation_starter_pro_suppression_056968', 'Web en consultation (Starter/Pro) : suppression depuis l’application mobile.'), 'error'); return; }
        if (!(await confirmDialog('Supprimer cette table ? Cette action est irréversible.'))) return;
        try {
            await tablesApi.delete(id);
            setTableList(prev => prev.filter(t => t.table_id !== id));
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_de_supprimer_la_table_a267b1', 'Impossible de supprimer la table.'), 'error');
        }
    };

    const handleContextMenu = (table: Table, e: React.MouseEvent) => {
        e.preventDefault();
        setContextMenu({ table, position: { x: e.clientX, y: e.clientY } });
    };

    const filtered = filter === 'all' ? tableList : tableList.filter(t => t.status === filter);

    const counts = {
        free: tableList.filter(t => t.status === 'free').length,
        occupied: tableList.filter(t => t.status === 'occupied').length,
        bill_requested: tableList.filter(t => t.status === 'bill_requested').length,
        reserved: tableList.filter(t => t.status === 'reserved').length,
        cleaning: tableList.filter(t => t.status === 'cleaning').length,
    };

    const filterTabs: { key: FilterTab; label: string; count: number }[] = [
        { key: 'all', label: trWeb('web_text.toutes_c5f641', 'Toutes'), count: tableList.length },
        { key: 'free', label: 'Libres', count: counts.free },
        { key: 'occupied', label: trWeb('web_text.occupees_798c41', 'Occupées'), count: counts.occupied },
        { key: 'bill_requested', label: 'Addition', count: counts.bill_requested },
        { key: 'reserved', label: trWeb('web_text.reservees_72c7f1', 'Réservées'), count: counts.reserved },
        { key: 'cleaning', label: trWeb('web_text.nettoyage_01010a', 'Nettoyage'), count: counts.cleaning },
    ];

    if (loading) {
        return (
            <div className="flex flex-1 items-center justify-center bg-background">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
            </div>
        );
    }

    return (
        <div className="flex flex-1 flex-col overflow-hidden bg-background">
            {contextMenu && (
                <ContextMenu
                    table={contextMenu.table}
                    position={contextMenu.position}
                    onClose={() => setContextMenu(null)}
                    onAction={handleTableAction}
                    onTransfer={(t) => setTransferSource(t)}
                    onMerge={(tbl) => { setMergeTarget(tbl); setMergeSelectedIds([]); }}
                    onDelete={handleDelete}
                />
            )}
            {transferSource && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                    <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0F172A] p-5 text-white space-y-4">
                        <h3 className="text-base font-bold">{trWeb('web_text.transferer_763f90', 'Transférer «')} {transferSource.name} {trWeb('web_text.vers_925b04', '» vers')}</h3>
                        <div className="space-y-2 max-h-64 overflow-y-auto">
                            {tableList.filter((t) => t.table_id !== transferSource.table_id && !t.current_sale_id && (t.status === 'free' || t.status === 'reserved')).map((target) => (
                                <button
                                    key={target.table_id}
                                    type="button"
                                    onClick={async () => {
                                        try {
                                            await tablesApi.transfer(transferSource.table_id, target.table_id);
                                            setTransferSource(null);
                                            await load();
                                        } catch (err: any) {
                                            notify(err?.message || trWeb('web_text.impossible_de_transferer_la_table_6068f2', 'Impossible de transférer la table.'), 'error');
                                        }
                                    }}
                                    className="w-full flex justify-between items-center px-3 py-2.5 rounded-xl border border-white/10 bg-white/5 hover:border-primary/50 text-sm"
                                >
                                    <span className="font-semibold">{target.name}</span>
                                    <span className="text-xs text-slate-400">{target.capacity} {trWeb('web_text.pers_3851d0', 'pers.')}</span>
                                </button>
                            ))}
                        </div>
                        <button type="button" onClick={() => setTransferSource(null)} className="w-full py-2 rounded-xl bg-white/10 text-xs font-bold">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                    </div>
                </div>
            )}

            <div className="flex-1 overflow-y-auto p-6 lg:p-8">
                <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h1 className="mb-1 flex items-center gap-3 text-2xl font-bold text-white lg:text-3xl">
                            <Layers size={28} className="text-primary" />
                            {trWeb('web_text.plan_de_salle_fde7dc', 'Plan de Salle')} </h1>
                        <p className="text-sm text-slate-400">
                            {trWeb('web_text.derniere_mise_a_jour_adb8af', 'Dernière mise à jour :')} {lastRefresh.toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={load}
                            className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-slate-400 transition-colors hover:bg-white/10"
                            title="Rafraichir"
                        >
                            <RefreshCw size={14} />
                        </button>
                        <button
                            onClick={() => setShowCreate(v => !v)}
                            className="btn-primary flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
                        >
                            <Plus size={15} />
                            {trWeb('web_text.ajouter_une_table_3bc3fa', 'Ajouter une table')} </button>
                    </div>
                </header>

                {loadError && (
                    <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 flex items-center justify-between gap-3">
                        <span>{trWeb('web_text.salle_non_actualisee_006e00', 'Salle non actualisée :')} {loadError} {trWeb('web_text.les_tables_affichees_sont_conservees_b91084', 'Les tables affichées sont conservées.')}</span>
                        <button type="button" onClick={load} className="underline shrink-0">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
                    </div>
                )}
                {consultationOnly && (
                    <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200">
                        {trWeb('web_text.web_en_consultation_starter_pro_actions_f7b92f', 'Web en consultation (Starter/Pro) : actions salle depuis l’application mobile.')} </div>
                )}

                <div className="mb-5 flex flex-wrap gap-3">
                    <div className="flex items-center gap-1.5 text-sm text-slate-400">
                        <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
                        <span className="font-semibold text-white">{counts.free}</span> libre{counts.free > 1 ? 's' : ''}
                    </div>
                    <span className="text-slate-700">.</span>
                    <div className="flex items-center gap-1.5 text-sm text-slate-400">
                        <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
                        <span className="font-semibold text-white">{counts.occupied}</span> occupee{counts.occupied > 1 ? 's' : ''}
                    </div>
                    <span className="text-slate-700">.</span>
                    <div className="flex items-center gap-1.5 text-sm text-slate-400">
                        <span className="h-2 w-2 rounded-full bg-[#3b82f6]" />
                        <span className="font-semibold text-white">{counts.reserved}</span> reservee{counts.reserved > 1 ? 's' : ''}
                    </div>
                    {counts.cleaning > 0 && (
                        <>
                            <span className="text-slate-700">.</span>
                            <div className="flex items-center gap-1.5 text-sm text-slate-400">
                                <span className="h-2 w-2 rounded-full bg-[#6b7280]" />
                                <span className="font-semibold text-white">{counts.cleaning}</span> nettoyage
                            </div>
                        </>
                    )}
                </div>

                {showCreate && (
                    <div className="glass-card mb-6 rounded-2xl border border-white/10 p-5">
                        <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
                            <Plus size={14} className="text-primary" /> {trWeb('web_text.nouvelle_table_90c570', 'Nouvelle table')} </h3>
                        <div className="flex flex-wrap items-end gap-3">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-slate-400">Nom / Numero</label>
                                <input
                                    value={newName}
                                    onChange={e => setNewName(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleCreate()}
                                    placeholder="ex: Table 5, Terrasse A..."
                                    autoFocus
                                    className="w-52 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none placeholder-slate-600 focus:border-primary/50"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-slate-400">Capacite (couverts)</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={newCapacity}
                                    onChange={e => setNewCapacity(Math.max(1, Number(e.target.value)))}
                                    className="w-28 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none focus:border-primary/50"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-slate-400">{trWeb('web_text.zone_03efcc', 'Zone')}</label>
                                <select
                                    value={newZone}
                                    onChange={e => setNewZone(e.target.value)}
                                    className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-primary/50"
                                >
                                    {TABLE_ZONES.map(z => <option key={z} value={z}>{z}</option>)}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-slate-400">Forme</label>
                                <select
                                    value={newShape}
                                    onChange={e => setNewShape(e.target.value as TableShape)}
                                    className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-primary/50"
                                >
                                    {TABLE_SHAPES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                                </select>
                            </div>
                            <button
                                onClick={handleCreate}
                                disabled={saving || !newName.trim()}
                                className="btn-primary flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <Check size={15} />
                                {saving ? 'Creation...' : 'Creer'}
                            </button>
                            <button
                                onClick={() => {
                                    setShowCreate(false);
                                    setNewName('');
                                    setNewCapacity(4);
                                }}
                                className="flex items-center gap-1.5 rounded-xl bg-white/5 px-4 py-2.5 text-sm text-slate-400 transition-colors hover:bg-white/10"
                            >
                                <X size={14} /> {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                        </div>
                    </div>
                )}

                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-1">
                        {filterTabs.map(tab => (
                            <button
                                key={tab.key}
                                onClick={() => setFilter(tab.key)}
                                className={`
                                    rounded-full px-3.5 py-1.5 text-sm font-medium transition-all
                                    ${filter === tab.key
                                        ? 'bg-primary text-white shadow-md'
                                        : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white'}
                                `}
                            >
                                {tab.label}
                                {tab.count > 0 && (
                                    <span className={`ml-1.5 text-xs font-bold ${filter === tab.key ? 'opacity-80' : 'opacity-60'}`}>
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <select
                            value={selectedZone}
                            onChange={e => setSelectedZone(e.target.value)}
                            className="rounded-xl border border-white/10 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white outline-none"
                        >
                            <option value="Toutes">{trWeb('web_text.toutes_les_zones_40362e', 'Toutes les zones')}</option>
                            {Array.from(new Set(tableList.map(t => t.zone || 'Salle'))).map(z => (
                                <option key={z} value={z}>{z}</option>
                            ))}
                        </select>
                        <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-0.5">
                            <button
                                type="button"
                                onClick={() => { setViewMode('grid'); setEditPlanMode(false); setMovingTableId(null); }}
                                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewMode === 'grid' ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}
                            >
                                <LayoutGrid size={13} /> Grille
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('floorplan')}
                                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewMode === 'floorplan' ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}
                            >
                                <Map size={13} /> {trWeb('web_text.plan_de_salle_35a4c0', 'Plan de salle')} </button>
                        </div>
                        {viewMode === 'floorplan' && (
                            <button
                                type="button"
                                onClick={() => { setEditPlanMode(v => !v); setMovingTableId(null); }}
                                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${editPlanMode ? 'border-amber-400 bg-amber-500/20 text-amber-300' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'}`}
                            >
                                <Move size={13} /> {editPlanMode ? 'Terminer plan' : trWeb('web_text.placer_les_tables_e8e012', 'Placer les tables')}
                            </button>
                        )}
                    </div>
                </div>

                {(() => {
                    const zoneFiltered = selectedZone === 'Toutes' ? filtered : filtered.filter(t => (t.zone || 'Salle') === selectedZone);
                    if (zoneFiltered.length === 0) {
                        return (
                            <div className="py-20 text-center text-slate-500">
                                <Layers size={40} className="mx-auto mb-4 opacity-20" />
                                <p className="text-base">
                                    {filter === 'all'
                                        ? trWeb('web_text.aucune_table_dans_cette_zone_cliquez_4ad87f', 'Aucune table dans cette zone. Cliquez sur "Ajouter une table" pour commencer.')
                                        : trWeb('web_text.aucune_table_avec_le_statut_79ad83', 'Aucune table avec le statut "{{v0}}".', { v0: (STATUS_LABELS[filter]) })}
                                </p>
                            </div>
                        );
                    }
                    if (viewMode === 'floorplan') {
                        return (
                            <div className="space-y-2">
                                {editPlanMode && (
                                    <p className="text-xs font-semibold text-amber-300">
                                        {movingTableId
                                            ? trWeb('web_text.cliquez_maintenant_sur_l_emplacement_souhaite_22a8be', 'Cliquez maintenant sur l’emplacement souhaité sur le plan pour y placer la table.')
                                            : trWeb('web_text.cliquez_sur_une_table_pour_la_9c3bc8', 'Cliquez sur une table pour la sélectionner, puis cliquez sur le plan pour la déplacer.')}
                                    </p>
                                )}
                                <div
                                    onClick={async (e) => {
                                        if (!editPlanMode || !movingTableId) return;
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        const px = Math.max(6, Math.min(94, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
                                        const py = Math.max(6, Math.min(94, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
                                        const targetId = movingTableId;
                                        setMovingTableId(null);
                                        setTableList(prev => prev.map(tb => (tb.table_id === targetId ? { ...tb, pos_x: px, pos_y: py } : tb)));
                                        try {
                                            await tablesApi.update(targetId, { pos_x: px, pos_y: py });
                                        } catch {
                                            notify(trWeb('web_text.impossible_de_sauvegarder_la_position_fe401d', 'Impossible de sauvegarder la position.'), 'error');
                                        }
                                    }}
                                    className="relative h-[460px] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220]"
                                    style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '24px 24px' }}
                                >
                                    {zoneFiltered.map((table, idx) => {
                                        const xPct = typeof table.pos_x === 'number' ? table.pos_x : 15 + ((idx % 5) * 18);
                                        const yPct = typeof table.pos_y === 'number' ? table.pos_y : 18 + (Math.floor(idx / 5) * 24);
                                        const st = STATUS_COLORS[table.status] || STATUS_COLORS.free;
                                        const isMoving = movingTableId === table.table_id;
                                        const isRound = table.shape === 'round';
                                        const isRect = table.shape === 'rect';
                                        return (
                                            <button
                                                key={table.table_id}
                                                type="button"
                                                onClick={(ev) => {
                                                    ev.stopPropagation();
                                                    if (editPlanMode) {
                                                        setMovingTableId(curr => (curr === table.table_id ? null : table.table_id));
                                                    } else {
                                                        handleTableClick(table);
                                                    }
                                                }}
                                                onContextMenu={(ev) => handleContextMenu(table, ev)}
                                                style={{
                                                    left: `${xPct}%`,
                                                    top: `${yPct}%`,
                                                    transform: 'translate(-50%, -50%)',
                                                }}
                                                className={`absolute flex flex-col items-center justify-center border-2 px-3 py-2 text-center shadow-lg transition hover:scale-105 ${
                                                    isRound ? 'h-20 w-20 rounded-full' : isRect ? 'h-16 w-28 rounded-xl' : 'h-20 w-20 rounded-xl'
                                                } ${isMoving ? 'border-amber-400 bg-amber-500/30 ring-2 ring-amber-400/50' : `${st.border} bg-slate-900/90`}`}
                                            >
                                                <span className="max-w-full truncate text-xs font-black text-white">{table.name}</span>
                                                <span className={`text-[10px] font-bold ${st.text}`}>
                                                    {table.covers ? `${table.covers}/${table.capacity}p` : `${table.capacity}p`}
                                                </span>
                                                {table.current_amount ? (
                                                    <span className="text-[10px] font-bold text-slate-200">{formatAmount(table.current_amount)}</span>
                                                ) : null}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    }
                    return (
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                            {zoneFiltered.map(table => (
                                <TableCard
                                    key={table.table_id}
                                    table={table}
                                    onClick={handleTableClick}
                                    onContextMenu={handleContextMenu}
                                />
                            ))}
                        </div>
                    );
                })()}

                {mergeTarget && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
                        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0f172a] p-5 space-y-4 shadow-2xl">
                            <div className="flex items-center justify-between">
                                <h3 className="text-base font-black text-white flex items-center gap-2">
                                    <GitMerge size={16} className="text-violet-400" /> {trWeb('web_text.fusionner_vers_84df1c', 'Fusionner vers')} {mergeTarget.name}
                                </h3>
                                <button type="button" onClick={() => setMergeTarget(null)} className="text-slate-400 hover:text-white">
                                    <X size={18} />
                                </button>
                            </div>
                            <p className="text-xs text-slate-400">
                                {trWeb('web_text.les_commandes_ouvertes_et_les_couverts_3ae59e', 'Les commandes ouvertes et les couverts des tables sélectionnées seront regroupés sur')} {mergeTarget.name}.
                            </p>
                            <div className="max-h-60 overflow-y-auto space-y-2">
                                {tableList.filter(t => t.table_id !== mergeTarget.table_id).map(cand => {
                                    const checked = mergeSelectedIds.includes(cand.table_id);
                                    return (
                                        <button
                                            key={cand.table_id}
                                            type="button"
                                            onClick={() =>
                                                setMergeSelectedIds(prev =>
                                                    prev.includes(cand.table_id) ? prev.filter(id => id !== cand.table_id) : [...prev, cand.table_id]
                                                )
                                            }
                                            className={`w-full flex items-center justify-between rounded-xl border p-3 text-left transition ${
                                                checked ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                            }`}
                                        >
                                            <div>
                                                <div className="text-sm font-bold">{cand.name}</div>
                                                <div className="text-xs text-slate-400">
                                                    {STATUS_LABELS[cand.status]} · {cand.covers || 0} couv.{cand.current_amount ? ` · ${formatAmount(cand.current_amount)}` : ''}
                                                </div>
                                            </div>
                                            {checked && <Check size={16} className="text-primary" />}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setMergeTarget(null)} className="rounded-xl bg-white/5 px-4 py-2 text-xs font-bold text-slate-300">
                                    {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                <button
                                    type="button"
                                    disabled={mergeSelectedIds.length === 0}
                                    onClick={async () => {
                                        try {
                                            await tablesApi.merge(mergeTarget.table_id, mergeSelectedIds);
                                            setMergeTarget(null);
                                            setMergeSelectedIds([]);
                                            await load();
                                            notify(trWeb('web_text.tables_fusionnees_avec_succes_94bdcc', 'Tables fusionnées avec succès.'), 'success');
                                        } catch (err: any) {
                                            notify(err?.message || 'Fusion impossible.', 'error');
                                        }
                                    }}
                                    className="btn-primary rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40"
                                >
                                    Fusionner ({mergeSelectedIds.length})
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <p className="mt-8 text-center text-xs text-slate-700">
                    {trWeb('web_text.clic_gauche_pour_ouvrir_la_table_551680', 'Clic gauche pour ouvrir la table. Clic droit ou appui long pour lancer une action ou supprimer.')} </p>
            </div>
        </div>
    );
}
