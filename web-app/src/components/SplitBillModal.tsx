'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Users, Divide, ListChecks } from 'lucide-react';
import {
    computeByItemsSplitTotals,
    computeEqualSplitShares,
    initialGuestCount,
    splitMethodChoices,
    type RestaurantPaymentMethod,
    type RestaurantPaymentOptions,
} from '../../../shared/restaurant';

export type WebSplitPaymentEntry = {
    method: RestaurantPaymentMethod;
    amount: number;
    client_payment_id?: string;
    reference?: string;
    guest_index?: number;
};

type SplitMode = 'equal' | 'custom' | 'by_items';

type Props = {
    isOpen: boolean;
    total: number;
    paidAmount?: number;
    covers?: number;
    items: Array<{ name: string; quantity: number; selling_price: number; total?: number }>;
    formatCurrency: (val: number) => string;
    paymentOptions?: RestaurantPaymentOptions | null;
    onClose: () => void;
    onConfirm: (payments: WebSplitPaymentEntry[]) => void;
    onOrangeMoneyQr?: (payments: WebSplitPaymentEntry[]) => void;
    onWaveQr?: (payments: WebSplitPaymentEntry[]) => void;
};

export default function SplitBillModal({
    isOpen,
    total,
    paidAmount = 0,
    covers,
    items,
    formatCurrency,
    paymentOptions,
    onClose,
    onConfirm,
    onOrangeMoneyQr,
    onWaveQr,
}: Props) {
    const methods = splitMethodChoices(paymentOptions);
    const remainingTotal = Math.max(0, Math.round((total - paidAmount) * 100) / 100);
    const [mode, setMode] = useState<SplitMode>('equal');
    const [guestCount, setGuestCount] = useState(2);
    const [customAmounts, setCustomAmounts] = useState<string[]>([]);
    const [assignments, setAssignments] = useState<Record<number, number>>({});
    const [shareMethods, setShareMethods] = useState<RestaurantPaymentMethod[]>([]);
    const [payNow, setPayNow] = useState<boolean[]>([]);
    const [reference, setReference] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        const count = initialGuestCount(covers);
        setGuestCount(count);
        const shares = computeEqualSplitShares(remainingTotal, count);
        setCustomAmounts(shares.map((s) => String(Math.round(s))));
        setShareMethods(Array.from({ length: count }, () => 'cash' as RestaurantPaymentMethod));
        setPayNow(Array.from({ length: count }, (_, idx) => idx === 0));
        setReference('');
        const initAssign: Record<number, number> = {};
        items.forEach((_, idx) => {
            initAssign[idx] = idx % count;
        });
        setAssignments(initAssign);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const computedShares = useMemo(() => {
        if (mode === 'equal') {
            return computeEqualSplitShares(remainingTotal, guestCount);
        }
        if (mode === 'by_items') {
            const normalized = items.map((it) => ({
                total: typeof it.total === 'number' ? it.total : Number(it.selling_price || 0) * Number(it.quantity || 1),
            }));
            const raw = computeByItemsSplitTotals(normalized, assignments, guestCount);
            const rawSum = raw.reduce((s, v) => s + v, 0);
            const diff = Math.round((remainingTotal - rawSum) * 100) / 100;
            if (Math.abs(diff) > 0.01 && raw.length > 0) {
                raw[0] = Math.max(0, Math.round((raw[0] + diff) * 100) / 100);
            }
            return raw;
        }
        return Array.from({ length: guestCount }, (_, i) => Math.max(0, Number(customAmounts[i] || 0)));
    }, [mode, remainingTotal, guestCount, items, assignments, customAmounts]);

    const sharesSum = useMemo(
        () => Math.round(computedShares.reduce((s, v) => s + v, 0) * 100) / 100,
        [computedShares]
    );
    const remaining = Math.round((remainingTotal - sharesSum) * 100) / 100;
    const isBalanced = Math.abs(remaining) <= 1;
    const selectedShares = computedShares
        .map((amount, idx) => ({ amount, idx }))
        .filter(({ amount, idx }) => payNow[idx] && amount > 0);
    const selectedSum = Math.round(selectedShares.reduce((sum, share) => sum + share.amount, 0) * 100) / 100;
    const remainingAfter = Math.max(0, Math.round((remainingTotal - selectedSum) * 100) / 100);
    const canConfirm = isBalanced && selectedShares.length > 0 && selectedSum <= remainingTotal + 0.01;
    const selectedHasWave = selectedShares.some(({ idx }) => shareMethods[idx] === 'wave');
    const selectedHasOrangeMoney = selectedShares.some(({ idx }) => shareMethods[idx] === 'orange_money');
    // Le QR Wave encaisse exactement les parts cochées : elles doivent toutes être Wave.
    const selectedAllWave = selectedShares.length > 0 && selectedShares.every(({ idx }) => shareMethods[idx] === 'wave');

    if (!isOpen) return null;

    const buildPayments = (): WebSplitPaymentEntry[] =>
        selectedShares.map(({ amount, idx }) => ({
            method: shareMethods[idx] || 'cash',
            amount: Math.round(amount * 100) / 100,
            guest_index: idx,
            client_payment_id: `split-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
            reference: reference.trim() || undefined,
        }));

    const handleConfirm = () => {
        if (!canConfirm) return;
        onConfirm(buildPayments());
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#121622] p-6 space-y-5 max-h-[90vh] overflow-y-auto custom-scrollbar">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-black text-white">Partager l’addition</h3>
                        <p className="text-xs text-slate-400">
                            Reste dû : {formatCurrency(remainingTotal)}
                            {paidAmount > 0 ? ` · déjà encaissé ${formatCurrency(paidAmount)} sur ${formatCurrency(total)}` : ''}
                            {' · cochez les parts à encaisser, la table reste ouverte'}
                        </p>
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
                            onClick={() => { const next = Math.max(2, guestCount - 1); setGuestCount(next); setPayNow((prev) => Array.from({ length: next }, (_, i) => prev[i] ?? i === 0)); setShareMethods((prev) => Array.from({ length: next }, (_, i) => prev[i] || 'cash')); }}
                            className="h-8 w-8 rounded-lg bg-white/10 text-white font-bold hover:bg-white/20"
                        >
                            -
                        </button>
                        <span className="text-base font-black text-white w-6 text-center">{guestCount}</span>
                        <button
                            type="button"
                            onClick={() => { const next = Math.min(12, guestCount + 1); setGuestCount(next); setPayNow((prev) => Array.from({ length: next }, (_, i) => prev[i] ?? i === 0)); setShareMethods((prev) => Array.from({ length: next }, (_, i) => prev[i] || 'cash')); }}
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
                            <label className="flex items-center gap-2 text-xs font-bold text-white">
                                <input
                                    type="checkbox"
                                    checked={Boolean(payNow[idx])}
                                    onChange={(e) => setPayNow((prev) => prev.map((v, i) => (i === idx ? e.target.checked : v)))}
                                />
                                Convive {idx + 1}
                            </label>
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
                                value={shareMethods[idx] || 'cash'}
                                onChange={(e) => {
                                    const next = [...shareMethods];
                                    next[idx] = e.target.value as RestaurantPaymentMethod;
                                    setShareMethods(next);
                                }}
                                className="rounded-lg border border-white/10 bg-[#1a2030] px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                            >
                                {methods.map((m) => (
                                    <option key={m.key} value={m.key}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    ))}
                </div>

                {(selectedHasWave || selectedHasOrangeMoney) && (
                    <div className="space-y-2">
                        {selectedHasWave && paymentOptions?.wave?.qr_available && !selectedAllWave && (
                            <p className="text-xs text-slate-400">
                                QR Wave : cochez uniquement des parts Wave pour générer le QR code du montant exact.
                            </p>
                        )}
                        {selectedHasWave && paymentOptions?.wave?.available && (
                            <p className="text-xs text-slate-400">
                                Wave{paymentOptions.wave.phone ? ` · ${paymentOptions.wave.phone}` : ''}
                                {paymentOptions.wave.link ? (
                                    <>
                                        {' · '}
                                        <a href={paymentOptions.wave.link} target="_blank" rel="noreferrer" className="text-primary font-bold">
                                            Ouvrir le lien Wave
                                        </a>
                                    </>
                                ) : null}
                            </p>
                        )}
                        {selectedHasOrangeMoney && paymentOptions?.orange_money?.available && (
                            <p className="text-xs text-slate-400">
                                Orange Money
                                {paymentOptions.orange_money.merchant_code
                                    ? ` · code marchand ${paymentOptions.orange_money.merchant_code}`
                                    : paymentOptions.orange_money.phone
                                      ? ` · ${paymentOptions.orange_money.phone}`
                                      : ''}
                            </p>
                        )}
                        <input
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder="Référence Wave / Orange Money (optionnel)"
                            className="w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-primary"
                        />
                    </div>
                )}

                {!isBalanced && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
                        Écart restant : {formatCurrency(remaining)} (les parts doivent couvrir le reste dû).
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
                    {selectedAllWave && paymentOptions?.wave?.qr_available && onWaveQr ? (
                        <button
                            type="button"
                            disabled={!canConfirm}
                            onClick={() => onWaveQr(buildPayments())}
                            className="flex-1 rounded-xl bg-[#1DC3FF] py-3 text-sm font-bold text-[#06202E] hover:opacity-90 disabled:opacity-40"
                        >
                            QR Wave · {formatCurrency(selectedSum)}
                        </button>
                    ) : null}
                    {selectedHasOrangeMoney && paymentOptions?.orange_money?.qr_available && onOrangeMoneyQr ? (
                        <button
                            type="button"
                            disabled={!canConfirm}
                            onClick={() => onOrangeMoneyQr(buildPayments())}
                            className="flex-1 rounded-xl bg-[#FF7900] py-3 text-sm font-bold text-white hover:opacity-90 disabled:opacity-40"
                        >
                            QR Orange Money · {formatCurrency(selectedSum)}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        disabled={!canConfirm}
                        onClick={handleConfirm}
                        className="flex-1 rounded-xl bg-primary py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-40"
                    >
                        {remainingAfter > 0
                            ? `Encaisser ${formatCurrency(selectedSum)} · reste dû ${formatCurrency(remainingAfter)}`
                            : `Encaisser ${formatCurrency(selectedSum)} et clôturer`}
                    </button>
                </div>
            </div>
        </div>
    );
}
