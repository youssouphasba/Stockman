'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Users, Divide, ListChecks } from 'lucide-react';
import { computeByItemsSplitTotals, computeEqualSplitShares } from '../../../shared/restaurant';

export type WebSplitPaymentEntry = {
    method: 'cash' | 'mobile_money' | 'card' | 'credit';
    amount: number;
};

type SplitMode = 'equal' | 'custom' | 'by_items';

type Props = {
    isOpen: boolean;
    total: number;
    items: Array<{ name: string; quantity: number; selling_price: number; total?: number }>;
    formatCurrency: (val: number) => string;
    onClose: () => void;
    onConfirm: (payments: WebSplitPaymentEntry[]) => void;
};

const METHODS: Array<{ key: WebSplitPaymentEntry['method']; label: string }> = [
    { key: 'cash', label: 'Espèces' },
    { key: 'mobile_money', label: 'Mobile Money' },
    { key: 'card', label: 'Carte' },
    { key: 'credit', label: 'Ardoise' },
];

export default function SplitBillModal({
    isOpen,
    total,
    items,
    formatCurrency,
    onClose,
    onConfirm,
}: Props) {
    const [mode, setMode] = useState<SplitMode>('equal');
    const [guestCount, setGuestCount] = useState(2);
    const [customAmounts, setCustomAmounts] = useState<string[]>([]);
    const [assignments, setAssignments] = useState<Record<number, number>>({});
    const [methods, setMethods] = useState<WebSplitPaymentEntry['method'][]>([]);

    useEffect(() => {
        if (!isOpen) return;
        const count = Math.max(2, guestCount);
        const shares = computeEqualSplitShares(total, count);
        setCustomAmounts(shares.map((s) => String(Math.round(s))));
        setMethods(Array.from({ length: count }, () => 'cash'));
        const initAssign: Record<number, number> = {};
        items.forEach((_, idx) => {
            initAssign[idx] = idx % count;
        });
        setAssignments(initAssign);
    }, [isOpen, total, guestCount, items]);

    const computedShares = useMemo(() => {
        if (mode === 'equal') {
            return computeEqualSplitShares(total, guestCount);
        }
        if (mode === 'by_items') {
            const normalized = items.map((it) => ({
                total: typeof it.total === 'number' ? it.total : Number(it.selling_price || 0) * Number(it.quantity || 1),
            }));
            const raw = computeByItemsSplitTotals(normalized, assignments, guestCount);
            const rawSum = raw.reduce((s, v) => s + v, 0);
            const diff = Math.round((total - rawSum) * 100) / 100;
            if (Math.abs(diff) > 0.01 && raw.length > 0) {
                raw[0] = Math.max(0, Math.round((raw[0] + diff) * 100) / 100);
            }
            return raw;
        }
        return Array.from({ length: guestCount }, (_, i) => Math.max(0, Number(customAmounts[i] || 0)));
    }, [mode, total, guestCount, items, assignments, customAmounts]);

    const sharesSum = useMemo(
        () => Math.round(computedShares.reduce((s, v) => s + v, 0) * 100) / 100,
        [computedShares]
    );
    const remaining = Math.round((total - sharesSum) * 100) / 100;
    const isBalanced = Math.abs(remaining) <= 1;

    if (!isOpen) return null;

    const handleConfirm = () => {
        const payments: WebSplitPaymentEntry[] = computedShares
            .map((amount, idx) => ({
                method: methods[idx] || 'cash',
                amount: Math.round(amount * 100) / 100,
            }))
            .filter((p) => p.amount > 0);
        if (payments.length === 0) return;
        onConfirm(payments);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#121622] p-6 space-y-5 max-h-[90vh] overflow-y-auto custom-scrollbar">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-black text-white">Partager l’addition</h3>
                        <p className="text-xs text-slate-400">Total à régler : {formatCurrency(total)}</p>
                    </div>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
                        <X size={20} />
                    </button>
                </div>

                {/* Mode selector */}
                <div className="grid grid-cols-3 gap-2">
                    {[
                        { key: 'equal' as const, label: 'Parts égales', icon: Divide },
                        { key: 'by_items' as const, label: 'Par plats', icon: ListChecks },
                        { key: 'custom' as const, label: 'Montants libres', icon: Users },
                    ].map((tab) => {
                        const Icon = tab.icon;
                        const active = mode === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setMode(tab.key)}
                                className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                                    active
                                        ? 'border-primary bg-primary/20 text-primary'
                                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                }`}
                            >
                                <Icon size={14} /> {tab.label}
                            </button>
                        );
                    })}
                </div>

                {/* Guest count */}
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <span className="text-sm font-bold text-white">Nombre de convives</span>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setGuestCount((c) => Math.max(2, c - 1))}
                            className="h-8 w-8 rounded-lg bg-white/10 text-white font-bold hover:bg-white/20"
                        >
                            -
                        </button>
                        <span className="text-base font-black text-white w-6 text-center">{guestCount}</span>
                        <button
                            type="button"
                            onClick={() => setGuestCount((c) => Math.min(12, c + 1))}
                            className="h-8 w-8 rounded-lg bg-white/10 text-white font-bold hover:bg-white/20"
                        >
                            +
                        </button>
                    </div>
                </div>

                {/* By items assignment */}
                {mode === 'by_items' && (
                    <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                        {items.map((it, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-white truncate">
                                        {it.quantity} × {it.name}
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                        {formatCurrency(typeof it.total === 'number' ? it.total : it.selling_price * it.quantity)}
                                    </p>
                                </div>
                                <div className="flex gap-1 shrink-0">
                                    {Array.from({ length: guestCount }, (_, gIdx) => {
                                        const selected = (assignments[idx] ?? 0) === gIdx;
                                        return (
                                            <button
                                                key={gIdx}
                                                type="button"
                                                onClick={() => setAssignments((prev) => ({ ...prev, [idx]: gIdx }))}
                                                className={`h-7 w-7 rounded-lg text-xs font-black border transition ${
                                                    selected
                                                        ? 'border-primary bg-primary text-white'
                                                        : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10'
                                                }`}
                                            >
                                                C{gIdx + 1}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Per-guest shares & payment method */}
                <div className="space-y-2">
                    {computedShares.map((share, idx) => (
                        <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3">
                            <span className="text-xs font-bold text-white">Convive {idx + 1}</span>
                            {mode === 'custom' ? (
                                <input
                                    type="number"
                                    min={0}
                                    value={customAmounts[idx] ?? ''}
                                    onChange={(e) => {
                                        const next = [...customAmounts];
                                        next[idx] = e.target.value;
                                        setCustomAmounts(next);
                                    }}
                                    className="w-28 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-right text-sm font-bold text-white outline-none focus:border-primary"
                                />
                            ) : (
                                <span className="text-sm font-black text-primary">{formatCurrency(share)}</span>
                            )}
                            <select
                                value={methods[idx] || 'cash'}
                                onChange={(e) => {
                                    const next = [...methods];
                                    next[idx] = e.target.value as WebSplitPaymentEntry['method'];
                                    setMethods(next);
                                }}
                                className="rounded-lg border border-white/10 bg-[#1a2030] px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                            >
                                {METHODS.map((m) => (
                                    <option key={m.key} value={m.key}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    ))}
                </div>

                {!isBalanced && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
                        Écart restant : {formatCurrency(remaining)} (les parts doivent couvrir le total).
                    </div>
                )}

                <div className="flex gap-3 pt-1">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 rounded-xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-slate-300 hover:bg-white/10"
                    >
                        Annuler
                    </button>
                    <button
                        type="button"
                        disabled={!isBalanced}
                        onClick={handleConfirm}
                        className="flex-1 rounded-xl bg-primary py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-40"
                    >
                        Encaisser l’addition partagée
                    </button>
                </div>
            </div>
        </div>
    );
}
