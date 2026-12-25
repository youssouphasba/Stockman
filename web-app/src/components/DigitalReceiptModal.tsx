'use client';

import React, { useState } from 'react';
import { Printer, Share2 } from 'lucide-react';
import Modal from './Modal';
import { formatSaleQuantity } from '../utils/measurement';
import { sales as salesApi } from '../services/api';

interface DigitalReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    sale: any;
    businessInfo?: { name?: string; footer?: string };
}

function buildTaxBreakdown(sale: any): { rate: number; base_ht: number; tax_amount: number }[] {
    const items = Array.isArray(sale?.items) ? sale.items : [];
    const buckets: Record<string, { rate: number; base_ht: number; tax_amount: number }> = {};
    const mode = sale?.tax_mode === 'ht' ? 'ht' : 'ttc';
    for (const item of items) {
        if (item?.voided) continue;
        const rate = Number(item?.tax_rate || 0);
        const lineTotal = Number(item?.total ?? (Number(item?.quantity || 0) * Number(item?.selling_price ?? item?.price ?? item?.product?.selling_price ?? 0)));
        if (lineTotal <= 0 && !Number(item?.tax_amount || 0)) continue;
        const lineTax = item?.tax_amount !== undefined && item?.tax_amount !== null
            ? Number(item.tax_amount)
            : (rate > 0 ? (mode === 'ttc' ? (lineTotal * rate) / (100 + rate) : (lineTotal * rate) / 100) : 0);
        const baseHt = mode === 'ttc' ? lineTotal - lineTax : lineTotal;
        const key = String(rate);
        if (!buckets[key]) buckets[key] = { rate, base_ht: 0, tax_amount: 0 };
        buckets[key].base_ht = Math.round((buckets[key].base_ht + baseHt) * 100) / 100;
        buckets[key].tax_amount = Math.round((buckets[key].tax_amount + lineTax) * 100) / 100;
    }
    return Object.values(buckets).sort((a, b) => a.rate - b.rate);
}

export default function DigitalReceiptModal({ isOpen, onClose, sale, businessInfo }: DigitalReceiptModalProps) {
    const [printing, setPrinting] = useState(false);
    const [lastPrintMeta, setLastPrintMeta] = useState<any>(null);

    if (!sale) return null;
    const isTraining = Boolean(sale.is_training || sale.status === 'training');
    const saleDateText = sale.created_at ? new Date(sale.created_at).toLocaleString('fr-FR') : '';
    const offlineDateText = sale.offline_occurred_at ? new Date(sale.offline_occurred_at).toLocaleString('fr-FR') : '';
    const taxBreakdown = Number(sale.tax_total || 0) > 0 ? buildTaxBreakdown(sale) : [];
    const fiscalSeq = lastPrintMeta?.fiscal_seq ?? sale.fiscal_seq;
    const fiscalHashShort = lastPrintMeta?.fiscal_hash_short ?? (sale.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');

    const formatAmount = (value: number) =>
        `${new Intl.NumberFormat('fr-FR').format(Number(value || 0))} F`;

    const escapeHtml = (value: string) =>
        String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

    const handlePrint = async () => {
        setPrinting(true);
        let printMeta: any = null;
        if (sale.sale_id && !sale.is_offline && !String(sale.sale_id).startsWith('offline')) {
            try {
                printMeta = await salesApi.recordReceiptPrint(sale.sale_id);
                setLastPrintMeta(printMeta);
            } catch {
                // Hors ligne ou erreur réseau : on laisse imprimer avec la mention connue localement.
            }
        }
        setPrinting(false);

        const receiptWindow = window.open('', '_blank', 'width=420,height=820');
        if (!receiptWindow) return;

        const copyLabel = printMeta?.label
            ? printMeta.label
            : (Number(sale.receipt_print_count || 0) >= 1 ? `DUPLICATA N° ${Number(sale.receipt_print_count)}` : 'ORIGINAL');
        const resolvedSeq = printMeta?.fiscal_seq ?? sale.fiscal_seq;
        const resolvedHash = printMeta?.fiscal_hash_short ?? (sale.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');

        const itemsHtml = (sale.items || []).map((item: any) => {
            const unitPrice = item.selling_price ?? item.price ?? item.product?.selling_price ?? 0;
            const lineTotal = item.total ?? (item.quantity * unitPrice);
            return `
                <div class="line">
                    <div class="line-main">
                        <p class="item-name">${escapeHtml((item.product_name || item.product?.name || 'Article') + (item.variant_name ? ` — ${item.variant_name}` : ''))}</p>
                        <p class="item-meta">${escapeHtml(formatSaleQuantity(item))} x ${escapeHtml(formatAmount(unitPrice))}</p>
                    </div>
                    <span class="item-total">${escapeHtml(formatAmount(lineTotal))}</span>
                </div>
            `;
        }).join('');

        const taxHtml = taxBreakdown.length > 0
            ? `
                <div class="row muted"><span>Total HT</span><span>${escapeHtml(formatAmount(sale.subtotal_ht || 0))}</span></div>
                ${taxBreakdown.map((row) => `<div class="row muted"><span>TVA ${escapeHtml(String(row.rate))} % (HT ${escapeHtml(formatAmount(row.base_ht))})</span><span>${escapeHtml(formatAmount(row.tax_amount))}</span></div>`).join('')}
            `
            : '';

        const paymentsHtml = Array.isArray(sale.payments) && sale.payments.length > 1
            ? sale.payments.map((payment: any) => `<p>${escapeHtml(String(payment.method || '').replace('_', ' ').toUpperCase())}: ${escapeHtml(formatAmount(payment.amount))}</p>`).join('')
            : `<p>Paiement : ${escapeHtml((sale.payment_method?.replace('_', ' ')) || 'Cash')}</p>`;

        const trainingHtml = isTraining
            ? `<div style="margin-bottom:12px;padding:8px;border:2px dashed #dc2626;background:#fef2f2;color:#991b1b;font-weight:800;font-size:12px;text-align:center;">*** TICKET FACTICE — MODE FORMATION ***</div>`
            : '';

        receiptWindow.document.write(`
            <!DOCTYPE html>
            <html lang="fr">
                <head>
                    <meta charset="utf-8" />
                    <title>Reçu ${escapeHtml(sale.sale_id || '')}</title>
                    <style>
                        body { margin: 0; padding: 24px; background: #ffffff; color: #0f172a; font-family: Arial, sans-serif; }
                        .ticket { width: 100%; max-width: 360px; margin: 0 auto; }
                        .header, .totals, .footer { border-bottom: 1px dashed #cbd5e1; padding-bottom: 16px; margin-bottom: 16px; }
                        .header h1 { margin: 0; font-size: 24px; font-weight: 800; text-transform: uppercase; text-align: center; }
                        .copy-badge { margin: 8px auto 0; display: inline-block; padding: 2px 8px; border: 1px solid #0f172a; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; }
                        .meta, .payment { text-align: center; color: #475569; font-size: 12px; line-height: 1.6; }
                        .line { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
                        .line-main { flex: 1; }
                        .item-name { margin: 0; font-size: 14px; font-weight: 700; }
                        .item-meta { margin: 4px 0 0; color: #64748b; font-size: 11px; }
                        .item-total { font-size: 13px; font-weight: 700; white-space: nowrap; }
                        .row { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; margin-bottom: 8px; }
                        .row.muted { color: #475569; font-size: 12px; }
                        .row.discount { color: #e11d48; }
                        .row.total { margin-top: 12px; font-size: 22px; font-weight: 800; }
                        .fiscal-foot { margin-top: 8px; font-size: 10px; color: #475569; text-align: center; font-family: monospace; }
                        .footer { border-bottom: 0; margin-bottom: 0; text-align: center; color: #64748b; font-size: 12px; }
                        .brand { margin-top: 8px; color: #94a3b8; font-size: 10px; }
                        @media print { body { padding: 0; } }
                    </style>
                </head>
                <body>
                    <div class="ticket">
                        ${trainingHtml}
                        <div class="header">
                            <h1>${escapeHtml(businessInfo?.name || 'Mon commerce')}</h1>
                            <div style="text-align:center;"><span class="copy-badge">${escapeHtml(copyLabel)}</span></div>
                            <div class="meta">
                                <p>Date : ${escapeHtml(new Date(sale.created_at || Date.now()).toLocaleString('fr-FR'))}</p>
                                ${offlineDateText ? `<p>Encaissé hors ligne : ${escapeHtml(offlineDateText)}</p>` : ''}
                                <p>Ticket : #${escapeHtml((sale.sale_id || '').substring(0, 8).toUpperCase())}</p>
                                ${resolvedSeq ? `<p>N° fiscal : #${escapeHtml(String(resolvedSeq))}</p>` : ''}
                                ${sale.terminal_id ? `<p>Caisse : ${escapeHtml(sale.terminal_id)}</p>` : ''}
                                ${sale.customer_name || sale.customer_id ? `<p>Client : ${escapeHtml(sale.customer_name || sale.customer_id)}</p>` : ''}
                            </div>
                        </div>
                        <div class="items">${itemsHtml}</div>
                        <div class="totals">
                            ${sale.discount_amount > 0 ? `
                                <div class="row muted"><span>Sous-total</span><span>${escapeHtml(formatAmount(sale.total_amount + sale.discount_amount))}</span></div>
                                <div class="row discount"><span>Remise</span><span>-${escapeHtml(formatAmount(sale.discount_amount))}</span></div>
                            ` : ''}
                            ${taxHtml}
                            <div class="row total"><span>Total TTC</span><span>${escapeHtml(formatAmount(sale.total_amount))}</span></div>
                            <div class="payment">${paymentsHtml}</div>
                            ${resolvedHash ? `<p class="fiscal-foot">Empreinte : ${escapeHtml(resolvedHash)}</p>` : ''}
                        </div>
                        <div class="footer">
                            <p>${escapeHtml(businessInfo?.footer || 'Merci de votre visite !')}</p>
                            <p class="brand">Logiciel de gestion propulsé par Stockman</p>
                        </div>
                    </div>
                </body>
            </html>
        `);
        receiptWindow.document.close();
        receiptWindow.focus();
        receiptWindow.print();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isTraining ? 'Ticket factice — Mode formation' : 'Reçu de Vente'}
            maxWidth="md"
        >
            <div className="py-4">
                <div className="bg-white text-slate-900 p-4 md:p-8 rounded-xl shadow-inner receipt-print-area">
                    {isTraining && (
                        <div className="mb-4 rounded-lg border-2 border-dashed border-rose-500 bg-rose-50 px-3 py-2 text-center text-xs font-black uppercase tracking-wider text-rose-700">
                            Ticket factice — Mode formation (hors comptabilité)
                        </div>
                    )}
                    {/* Receipt Header */}
                    <div className="text-center border-b-2 border-dashed border-slate-200 pb-6 mb-6">
                        <h2 className="text-2xl font-black uppercase tracking-tighter mb-1">
                            {businessInfo?.name || 'Mon Commerce'}
                        </h2>
                        {lastPrintMeta?.is_duplicate && (
                            <span className="inline-block mt-1 rounded border border-slate-900 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest">
                                {lastPrintMeta.label}
                            </span>
                        )}
                        <div className="mt-4 text-xs font-medium text-slate-400">
                            <p>Date: {saleDateText}</p>
                            {offlineDateText && <p>Encaissé hors ligne : {offlineDateText}</p>}
                            <p>Ticket: #{sale.sale_id?.substring(0, 8).toUpperCase()}</p>
                            {fiscalSeq && <p>N° fiscal : #{fiscalSeq}</p>}
                            {sale.terminal_id && <p>Caisse: {sale.terminal_id}</p>}
                            {(sale.customer_name || sale.customer_id) && <p>Client: {sale.customer_name || sale.customer_id}</p>}
                        </div>
                    </div>

                    {/* Items */}
                    <div className="space-y-4 mb-8">
                        {sale.items?.map((item: any, i: number) => (
                            <div key={i} className="flex justify-between items-start text-sm">
                                <div className="flex-1 pr-4">
                                    <p className="font-bold">{item.product_name || item.product?.name}{item.variant_name ? ` — ${item.variant_name}` : ''}</p>
                                    <p className="text-[10px] text-slate-400 font-bold uppercase">
                                        {formatSaleQuantity(item)} x {formatAmount(item.selling_price ?? item.price ?? item.product?.selling_price ?? 0)}
                                    </p>
                                </div>
                                <span className="font-bold">{formatAmount(item.total ?? (item.quantity * (item.selling_price ?? item.price ?? item.product?.selling_price ?? 0)))}</span>
                            </div>
                        ))}
                    </div>

                    {/* Totals */}
                    <div className="border-t-2 border-dashed border-slate-200 pt-6 space-y-2">
                        {sale.discount_amount > 0 && (
                            <>
                                <div className="flex justify-between text-sm font-medium">
                                    <span className="text-slate-500">Sous-total</span>
                                    <span>{formatAmount(sale.total_amount + sale.discount_amount)}</span>
                                </div>
                                <div className="flex justify-between text-sm font-medium text-rose-500">
                                    <span>Remise</span>
                                    <span>-{formatAmount(sale.discount_amount)}</span>
                                </div>
                            </>
                        )}
                        {taxBreakdown.length > 0 && (
                            <>
                                <div className="flex justify-between text-xs font-medium text-slate-500">
                                    <span>Total HT</span>
                                    <span>{formatAmount(sale.subtotal_ht || 0)}</span>
                                </div>
                                {taxBreakdown.map((row) => (
                                    <div key={row.rate} className="flex justify-between text-xs font-medium text-slate-500">
                                        <span>TVA {row.rate} % (base HT {formatAmount(row.base_ht)})</span>
                                        <span>{formatAmount(row.tax_amount)}</span>
                                    </div>
                                ))}
                            </>
                        )}
                        <div className="flex justify-between text-xl font-black pt-2">
                            <span>TOTAL TTC</span>
                            <span className="text-primary">{formatAmount(sale.total_amount)}</span>
                        </div>
                        <div className="pt-4 text-[10px] font-black uppercase tracking-widest text-slate-400 text-center space-y-1">
                            {sale.payments && sale.payments.length > 1 ? (
                                sale.payments.map((p: any, i: number) => (
                                    <p key={i}>{p.method?.replace('_', ' ').toUpperCase()}: {formatAmount(p.amount)}</p>
                                ))
                            ) : (
                                <p>Paiement: {sale.payment_method?.replace('_', ' ') || 'Cash'}</p>
                            )}
                            {fiscalHashShort && (
                                <p className="font-mono text-[10px] tracking-normal text-slate-500">
                                    Empreinte : {fiscalHashShort}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="mt-10 pt-6 border-t border-slate-100 text-center">
                        <p className="text-xs font-bold text-slate-400 italic">
                            {businessInfo?.footer || 'Merci de votre visite !'}
                        </p>
                        <p className="text-[8px] mt-2 text-slate-300 font-medium tracking-tight">Logiciel de gestion propulsé par Stockman</p>
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-3 mt-8 no-print">
                    <button
                        onClick={() => void handlePrint()}
                        disabled={printing}
                        className="btn-primary py-3 rounded-xl font-black flex items-center justify-center gap-2 shadow-xl shadow-primary/20 disabled:opacity-60"
                    >
                        <Printer size={18} />
                        {printing ? 'Préparation…' : 'Imprimer'}
                    </button>
                    {typeof navigator !== 'undefined' && navigator.share && (
                        <button
                            onClick={() => {
                                navigator.share({
                                    title: 'Reçu Stockman',
                                    text: `Ticket #${sale.sale_id?.substring(0, 8).toUpperCase()} - Total: ${sale.total_amount} F`,
                                    url: window.location.href,
                                }).catch(() => { });
                            }}
                            className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                        >
                            <Share2 size={18} />
                            Partager
                        </button>
                    )}
                    <button
                        onClick={onClose}
                        className="bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all col-span-2 md:col-span-1"
                    >
                        Terminer
                    </button>
                </div>
            </div>

            <style jsx>{`
                @media print {
                    .no-print { display: none !important; }
                    body * { visibility: hidden; }
                    .receipt-print-area, .receipt-print-area * { visibility: visible; }
                    .receipt-print-area { position: absolute; left: 0; top: 0; width: 100%; }
                }
            `}</style>
        </Modal>
    );
}
