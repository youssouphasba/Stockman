'use client';

import React from 'react';
import { Receipt, FileText } from 'lucide-react';
import Modal from './Modal';
import { type AccountingSaleHistoryItem } from '../services/api';

type Props = {
    sale: AccountingSaleHistoryItem | null;
    onClose: () => void;
    formatCurrency: (amount: number) => string;
    formatDate: (date: string) => string;
    paymentLabel: (method: string) => string;
    onOpenInvoice?: (sale: AccountingSaleHistoryItem) => void;
    invoiceActionLabel?: string;
};

export default function SaleDetailModal({
    sale,
    onClose,
    formatCurrency,
    formatDate,
    paymentLabel,
    onOpenInvoice,
    invoiceActionLabel,
}: Props) {
    if (!sale) return null;

    const isCancelled = sale.status === 'cancelled';
    const items = Array.isArray(sale.items) ? sale.items : [];
    const payments = Array.isArray(sale.payments) ? sale.payments : [];
    const discountAmount = Number(sale.discount_amount || 0);
    const refCode = sale.sale_id ? `#${sale.sale_id.slice(-4).toUpperCase()}` : '';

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
                        {sale.source === 'ecommerce' && (
                            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-sky-300">
                                E-com
                            </span>
                        )}
                        {(sale as any).source === 'import' && (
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
                        Articles vendus ({items.length})
                    </p>
                    <div className="divide-y divide-white/5 rounded-xl border border-white/10 bg-white/[0.03]">
                        {items.length === 0 ? (
                            <p className="py-6 text-center text-xs text-slate-500">Aucun détail d&apos;article disponible pour cette vente.</p>
                        ) : (
                            items.map((item: any, idx: number) => {
                                const qtyText = item.sold_quantity_input != null && item.sold_unit
                                    ? `${item.sold_quantity_input} ${item.sold_unit}`
                                    : `${item.quantity}`;
                                const lineDiscount = Number(item.discount_amount || 0);
                                return (
                                    <div key={`${item.product_id || 'item'}-${idx}`} className="flex items-center justify-between gap-4 px-4 py-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-white">{item.product_name || 'Article'}</p>
                                            <p className="text-xs text-slate-400">
                                                {qtyText} × {formatCurrency(item.selling_price || 0)}
                                                {lineDiscount > 0 ? ` · Remise -${formatCurrency(lineDiscount)}` : ''}
                                            </p>
                                        </div>
                                        <span className="shrink-0 text-sm font-black text-primary">
                                            {formatCurrency(item.total || 0)}
                                        </span>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-2">
                    {discountAmount > 0 && (
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-300">Remise globale</span>
                            <span className="font-bold text-amber-300">-{formatCurrency(discountAmount)}</span>
                        </div>
                    )}
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white flex items-center gap-2">
                            <Receipt size={16} className="text-primary" /> Total
                        </span>
                        <span className="text-xl font-black text-white">{formatCurrency(sale.total_amount)}</span>
                    </div>
                </div>

                {isCancelled && sale.cancelled_at && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                        Vente annulée le {formatDate(sale.cancelled_at)}
                        {sale.cancellation_reason ? ` — ${sale.cancellation_reason}` : ''}
                    </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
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
            </div>
        </Modal>
    );
}
