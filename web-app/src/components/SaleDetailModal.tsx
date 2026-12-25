'use client';

import React, { useEffect, useState } from 'react';
import { Receipt, FileText, RotateCcw, Minus, Plus } from 'lucide-react';
import Modal from './Modal';
import { sales as salesApi, type AccountingSaleHistoryItem } from '../services/api';
import { useFeedback } from './ui/Feedback';

type Props = {
    sale: AccountingSaleHistoryItem | null;
    onClose: () => void;
    formatCurrency: (amount: number) => string;
    formatDate: (date: string) => string;
    paymentLabel: (method: string) => string;
    onOpenInvoice?: (sale: AccountingSaleHistoryItem) => void;
    onOpenReceipt?: (sale: AccountingSaleHistoryItem) => void;
    invoiceActionLabel?: string;
    onSaleUpdated?: (updatedSale: any) => void;
};

const RETURN_REASONS = ['Défectueux', "Erreur d'article", "Changement d'avis", 'Autre'];

export default function SaleDetailModal({
    sale,
    onClose,
    formatCurrency,
    formatDate,
    paymentLabel,
    onOpenInvoice,
    onOpenReceipt,
    invoiceActionLabel,
    onSaleUpdated,
}: Props) {
    const { notify } = useFeedback();
    const [returnMode, setReturnMode] = useState(false);
    const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});
    const [restock, setRestock] = useState(true);
    const [reasonChip, setReasonChip] = useState('Défectueux');
    const [reasonNote, setReasonNote] = useState('');
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        setReturnMode(false);
        setReturnQtys({});
        setRestock(true);
        setReasonChip('Défectueux');
        setReasonNote('');
        setSubmitting(false);
    }, [sale?.sale_id]);

    if (!sale) return null;

    const isCancelled = sale.status === 'cancelled';
    const items = Array.isArray(sale.items) ? sale.items : [];
    const payments = Array.isArray(sale.payments) ? sale.payments : [];
    const discountAmount = Number(sale.discount_amount || 0);
    const returnedTotal = Number(sale.returned_total || 0);
    const returnsHistory = Array.isArray(sale.returns) ? sale.returns : [];
    const refCode = sale.sale_id ? `#${sale.sale_id.slice(-4).toUpperCase()}` : '';
    const isImported = (sale as any).source === 'import';
    const canReturn = !isCancelled && !isImported && items.some((item) => Number(item.quantity || 0) > 0);

    const estimatedRefund = items.reduce((sum, item, idx) => {
        const qty = returnQtys[idx] || 0;
        const rem = Number(item.quantity || 0);
        if (qty <= 0 || rem <= 0) return sum;
        const itemTotal = Number(item.total || 0);
        const part = Math.abs(qty - rem) <= 1e-6 ? itemTotal : (itemTotal / rem) * qty;
        return sum + part;
    }, 0);
    const roundedEstimatedRefund = Math.min(Number(sale.total_amount || 0), Math.round(estimatedRefund * 100) / 100);
    const selectedCount = Object.values(returnQtys).filter((q) => q > 0).length;

    const setItemReturnQty = (idx: number, nextQty: number, maxQty: number) => {
        const clamped = Math.max(0, Math.min(maxQty, Math.round(nextQty * 1000) / 1000));
        setReturnQtys((prev) => ({ ...prev, [idx]: clamped }));
    };

    const handleSubmitReturn = async () => {
        const selectedItems = Object.entries(returnQtys)
            .filter(([, qty]) => qty > 0)
            .map(([idx, qty]) => ({ item_index: Number(idx), quantity: qty }));
        if (selectedItems.length === 0) {
            notify('Sélectionnez au moins un article à retourner.', 'error');
            return;
        }
        const finalReason = reasonNote.trim() ? `${reasonChip} — ${reasonNote.trim()}` : reasonChip;
        setSubmitting(true);
        try {
            const updated = await salesApi.returnItems(sale.sale_id, {
                items: selectedItems,
                restock,
                reason: finalReason,
            });
            setReturnMode(false);
            setReturnQtys({});
            onSaleUpdated?.(updated);
            notify(`Retour enregistré (-${formatCurrency(roundedEstimatedRefund)}).`, 'success');
        } catch (err: any) {
            notify(err?.message || "Impossible d'enregistrer le retour.", 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal isOpen={!!sale} onClose={onClose} title={`Détail de la vente ${refCode}`} maxWidth="lg">
            <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">{formatDate(sale.created_at)}</span>
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest ${
                                isCancelled
                                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            }`}
                        >
                            {isCancelled ? 'Annulée' : 'Validée'}
                        </span>
                        {returnedTotal > 0 && !isCancelled && (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-amber-300">
                                Retour partiel (-{formatCurrency(returnedTotal)})
                            </span>
                        )}
                        {sale.source === 'ecommerce' && (
                            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-sky-300">
                                E-com
                            </span>
                        )}
                        {isImported && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-primary">
                                Reprise
                            </span>
                        )}
                    </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-400">Client</span>
                        <span className="font-bold text-white">{sale.customer_name || 'Client divers'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-400">Paiement</span>
                        <span className="font-bold text-white">{paymentLabel(sale.payment_method)}</span>
                    </div>
                    {payments.length > 1 && (
                        <div className="border-t border-white/10 pt-2 space-y-1 text-xs text-slate-300">
                            {payments.map((p, idx) => (
                                <div key={idx} className="flex justify-between">
                                    <span>{paymentLabel(p.method)}</span>
                                    <span className="font-semibold text-white">{formatCurrency(p.amount)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div>
                    <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
                        {returnMode ? 'Sélectionnez les articles retournés' : `Articles vendus (${items.length})`}
                    </p>
                    <div className="divide-y divide-white/5 rounded-xl border border-white/10 bg-white/[0.03]">
                        {items.length === 0 ? (
                            <p className="py-6 text-center text-xs text-slate-500">Aucun détail d&apos;article disponible pour cette vente.</p>
                        ) : (
                            items.map((item: any, idx: number) => {
                                const qtyRemaining = Number(item.quantity || 0);
                                const qtyText = item.sold_quantity_input != null && item.sold_unit
                                    ? `${item.sold_quantity_input} ${item.sold_unit}`
                                    : `${qtyRemaining}`;
                                const lineDiscount = Number(item.discount_amount || 0);
                                const returnedQty = Number(item.returned_quantity || 0);
                                const selectedQty = returnQtys[idx] || 0;
                                const step = Number.isInteger(qtyRemaining) ? 1 : 0.5;
                                return (
                                    <div key={`${item.product_id || 'item'}-${idx}`} className="px-4 py-3 space-y-2.5">
                                        <div className="flex items-center justify-between gap-4">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-white">{item.product_name || 'Article'}{item.variant_name ? ` — ${item.variant_name}` : ''}</p>
                                                <p className="text-xs text-slate-400">
                                                    {qtyText} × {formatCurrency(item.selling_price || 0)}
                                                    {lineDiscount > 0 ? ` · Remise -${formatCurrency(lineDiscount)}` : ''}
                                                </p>
                                                {returnedQty > 0 && (
                                                    <p className="text-[11px] font-semibold text-amber-300 mt-0.5">
                                                        Déjà retourné : {returnedQty}
                                                    </p>
                                                )}
                                            </div>
                                            <span className="shrink-0 text-sm font-black text-primary">
                                                {formatCurrency(item.total || 0)}
                                            </span>
                                        </div>

                                        {returnMode && qtyRemaining > 0 && (
                                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                                                <span className="text-xs text-slate-400">Quantité à retourner :</span>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => setItemReturnQty(idx, selectedQty - step, qtyRemaining)}
                                                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-white hover:bg-white/10"
                                                    >
                                                        <Minus size={14} />
                                                    </button>
                                                    <span className="min-w-[2rem] text-center text-sm font-bold text-white">{selectedQty}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setItemReturnQty(idx, selectedQty + step, qtyRemaining)}
                                                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-white hover:bg-white/10"
                                                    >
                                                        <Plus size={14} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setItemReturnQty(idx, Math.abs(selectedQty - qtyRemaining) <= 1e-6 ? 0 : qtyRemaining, qtyRemaining)}
                                                        className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                                                            Math.abs(selectedQty - qtyRemaining) <= 1e-6
                                                                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                                                                : 'border-white/10 text-slate-300 hover:bg-white/10'
                                                        }`}
                                                    >
                                                        Tout ({qtyRemaining})
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {returnMode && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
                        <label className="flex items-start justify-between gap-3 cursor-pointer">
                            <div>
                                <p className="text-sm font-bold text-white">Remettre en stock</p>
                                <p className="text-xs text-slate-300 mt-0.5">
                                    {restock
                                        ? 'Les quantités retournées reviendront dans votre stock.'
                                        : 'Produit abîmé / non revendable : compté en perte sans remettre en stock.'}
                                </p>
                            </div>
                            <input
                                type="checkbox"
                                checked={restock}
                                onChange={(e) => setRestock(e.target.checked)}
                                className="mt-1 h-4 w-4 rounded border-white/20 bg-slate-900 text-amber-400"
                            />
                        </label>

                        <div>
                            <p className="mb-1.5 text-xs font-bold text-slate-300">Motif du retour</p>
                            <div className="flex flex-wrap gap-1.5">
                                {RETURN_REASONS.map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        onClick={() => setReasonChip(r)}
                                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                                            reasonChip === r
                                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                        }`}
                                    >
                                        {r}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <input
                            type="text"
                            value={reasonNote}
                            onChange={(e) => setReasonNote(e.target.value)}
                            placeholder="Précision optionnelle (ex. emballage ouvert)..."
                            className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                        />

                        <div className="flex items-center justify-between pt-1">
                            <span className="text-xs font-semibold text-slate-300">
                                {sale.payment_method === 'credit' ? 'Réduction dette / remboursement' : 'Montant du retour'}
                            </span>
                            <span className="text-base font-black text-amber-300">-{formatCurrency(roundedEstimatedRefund)}</span>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => { setReturnMode(false); setReturnQtys({}); }}
                                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
                            >
                                Annuler
                            </button>
                            <button
                                type="button"
                                disabled={selectedCount === 0 || submitting}
                                onClick={() => void handleSubmitReturn()}
                                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                            >
                                {submitting ? 'Enregistrement…' : 'Valider le retour'}
                            </button>
                        </div>
                    </div>
                )}

                <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-2">
                    {discountAmount > 0 && (
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-300">Remise globale</span>
                            <span className="font-bold text-amber-300">-{formatCurrency(discountAmount)}</span>
                        </div>
                    )}
                    {returnedTotal > 0 && (
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-300">Total déjà retourné</span>
                            <span className="font-bold text-amber-300">-{formatCurrency(returnedTotal)}</span>
                        </div>
                    )}
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white flex items-center gap-2">
                            <Receipt size={16} className="text-primary" /> {returnedTotal > 0 ? 'Total net' : 'Total'}
                        </span>
                        <span className="text-xl font-black text-white">{formatCurrency(sale.total_amount)}</span>
                    </div>
                </div>

                {returnsHistory.length > 0 && (
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 space-y-2 text-xs">
                        <p className="font-black uppercase tracking-widest text-slate-400 text-[10px]">
                            Retours effectués ({returnsHistory.length})
                        </p>
                        <div className="divide-y divide-white/5 space-y-2">
                            {returnsHistory.map((ret: any, idx: number) => (
                                <div key={ret.return_id || idx} className={idx > 0 ? 'pt-2' : ''}>
                                    <p className="font-bold text-white">
                                        {formatDate(ret.created_at)} · <span className="text-amber-300">-{formatCurrency(ret.total_refund)}</span> · {ret.restock ? 'Remis en stock' : 'Perte (abîmé)'}
                                    </p>
                                    <p className="text-slate-400 mt-0.5">
                                        {(ret.items || []).map((ri: any) => `${ri.product_name} (×${ri.quantity})`).join(', ')}
                                        {ret.reason ? ` — ${ret.reason}` : ''}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {isCancelled && sale.cancelled_at && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                        Vente annulée le {formatDate(sale.cancelled_at)}
                        {sale.cancellation_reason ? ` — ${sale.cancellation_reason}` : ''}
                    </div>
                )}

                {!returnMode && (
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                        {canReturn && (
                            <button
                                type="button"
                                onClick={() => setReturnMode(true)}
                                className="mr-auto flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25 transition-all"
                            >
                                <RotateCcw size={14} /> Retour produit
                            </button>
                        )}
                        {onOpenReceipt && (
                            <button
                                type="button"
                                onClick={() => onOpenReceipt(sale)}
                                className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 transition-all"
                            >
                                <Receipt size={14} /> Reçu / Duplicata
                            </button>
                        )}
                        {onOpenInvoice && (
                            <button
                                type="button"
                                onClick={() => onOpenInvoice(sale)}
                                className="flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/15 px-4 py-2 text-xs font-bold text-primary hover:bg-primary/25 transition-all"
                            >
                                <FileText size={14} /> {invoiceActionLabel || 'Facture'}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/10 transition-all"
                        >
                            Fermer
                        </button>
                    </div>
                )}
            </div>
        </Modal>
    );
}
