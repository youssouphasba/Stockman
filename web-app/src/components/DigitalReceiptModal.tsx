'use client';

import React, { useState } from 'react';
import { Box, Printer, Share2 } from 'lucide-react';
import Modal from './Modal';
import { formatSaleQuantity } from '../utils/measurement';
import { fiscal as fiscalApi, sales as salesApi } from '../services/api';
import { normalizeThermalPrinterConfig, type ThermalPrinterConfig } from '../utils/escpos';
import { openCashDrawerWeb, printReceiptThermal } from '../utils/thermalPrinter';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

interface DigitalReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    sale: any;
    businessInfo?: { name?: string; footer?: string };
    printerConfig?: Partial<ThermalPrinterConfig> | null;
    currency?: string;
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

export default function DigitalReceiptModal({
    isOpen,
    onClose,
    sale,
    businessInfo,
    printerConfig,
    currency,
}: DigitalReceiptModalProps) {
    useTranslation();
    const [printing, setPrinting] = useState(false);
    const [drawerBusy, setDrawerBusy] = useState(false);
    const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
    const [lastPrintMeta, setLastPrintMeta] = useState<any>(null);

    if (!sale) return null;
    const resolvedConfig = normalizeThermalPrinterConfig(printerConfig);
    const resolvedCurrency = currency || sale.currency || 'F';
    const isTraining = Boolean(sale.is_training || sale.status === 'training');
    const saleDateText = sale.created_at ? new Date(sale.created_at).toLocaleString(getWebLocale()) : '';
    const offlineDateText = sale.offline_occurred_at ? new Date(sale.offline_occurred_at).toLocaleString(getWebLocale()) : '';
    const taxBreakdown = Number(sale.tax_total || 0) > 0 ? buildTaxBreakdown(sale) : [];
    const fiscalSeq = lastPrintMeta?.fiscal_seq ?? sale.fiscal_seq;
    const fiscalHashShort = lastPrintMeta?.fiscal_hash_short ?? (sale.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');

    const formatAmount = (value: number) =>
        `${new Intl.NumberFormat(getWebLocale()).format(Number(value || 0))} ${resolvedCurrency === 'EUR' ? '€' : resolvedCurrency}`;

    const handlePrint = async () => {
        setPrinting(true);
        setFeedback(null);
        let printMeta: any = null;
        if (sale.sale_id && !sale.is_offline && !String(sale.sale_id).startsWith('offline')) {
            try {
                printMeta = await salesApi.recordReceiptPrint(sale.sale_id);
                setLastPrintMeta(printMeta);
            } catch {
                // Hors ligne : on laisse imprimer avec la mention connue localement.
            }
        }
        const copyLabel = printMeta?.label
            ? printMeta.label
            : (Number(sale.receipt_print_count || 0) >= 1 ? `DUPLICATA N° ${Number(sale.receipt_print_count)}` : 'ORIGINAL');
        const resolvedSeq = printMeta?.fiscal_seq ?? sale.fiscal_seq;
        const resolvedHash = printMeta?.fiscal_hash_short ?? (sale.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');
        const receiptUrl = sale.public_receipt_token && typeof window !== 'undefined'
            ? `${window.location.origin}/api/public/receipts/t/${sale.public_receipt_token}?download=1`
            : '';

        try {
            const res = await printReceiptThermal(sale, resolvedConfig, {
                businessName: businessInfo?.name || 'Mon commerce',
                footer: businessInfo?.footer,
                currency: resolvedCurrency,
                copyLabel,
                fiscalSeq: resolvedSeq,
                fiscalHashShort: resolvedHash,
                receiptUrl,
                isTraining,
            });
            setFeedback({
                tone: 'ok',
                text: res.mode === 'escpos'
                    ? trWeb('web_text.ticket_envoye_a_l_imprimante_thermique_e4033f', 'Ticket envoyé à l\'imprimante thermique ({{v0}} mm).', { v0: (resolvedConfig.paper_width) })
                    : `Impression thermique ${resolvedConfig.paper_width} mm ouverte.`,
            });
        } catch (err: any) {
            setFeedback({ tone: 'error', text: err?.message || trWeb('web_text.impossible_d_imprimer_le_ticket_a0c314', 'Impossible d\'imprimer le ticket.') });
        } finally {
            setPrinting(false);
        }
    };

    const handleOpenDrawer = async () => {
        setDrawerBusy(true);
        setFeedback(null);
        try {
            await openCashDrawerWeb(resolvedConfig);
            await fiscalApi.logCashDrawerOpen('manual', sale.sale_id).catch(() => {});
            setFeedback({ tone: 'ok', text: trWeb('web_text.tiroir_caisse_ouvert_journalise_701bde', 'Tiroir-caisse ouvert (journalisé).') });
        } catch (err: any) {
            setFeedback({ tone: 'error', text: err?.message || trWeb('web_text.impossible_d_ouvrir_le_tiroir_caisse_03f29c', 'Impossible d\'ouvrir le tiroir-caisse.') });
        } finally {
            setDrawerBusy(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isTraining ? 'Ticket factice — Mode formation' : trWeb('web_text.recu_de_vente_b1cc1e', 'Reçu de Vente')}
            maxWidth="md"
        >
            <div className="py-4">
                <div className="bg-white text-slate-900 p-4 md:p-8 rounded-xl shadow-inner receipt-print-area">
                    {isTraining && (
                        <div className="mb-4 rounded-lg border-2 border-dashed border-rose-500 bg-rose-50 px-3 py-2 text-center text-xs font-black uppercase tracking-wider text-rose-700">
                            {trWeb('web_text.ticket_factice_mode_formation_hors_comptabilite_4a052c', 'Ticket factice — Mode formation (hors comptabilité)')} </div>
                    )}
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
                            {offlineDateText && <p>{trWeb('web_text.encaisse_hors_ligne_4970fe', 'Encaissé hors ligne :')} {offlineDateText}</p>}
                            <p>Ticket: #{sale.sale_id?.substring(0, 8).toUpperCase()}</p>
                            {fiscalSeq && <p>N° fiscal : #{fiscalSeq}</p>}
                            {sale.terminal_id && <p>Caisse: {sale.terminal_id}</p>}
                            {(sale.customer_name || sale.customer_id) && <p>Client: {sale.customer_name || sale.customer_id}</p>}
                        </div>
                    </div>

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

                    <div className="border-t-2 border-dashed border-slate-200 pt-6 space-y-2">
                        {sale.discount_amount > 0 && (
                            <>
                                <div className="flex justify-between text-sm font-medium">
                                    <span className="text-slate-500">{trWeb('web_text.sous_total_306e7e', 'Sous-total')}</span>
                                    <span>{formatAmount(sale.total_amount + sale.discount_amount)}</span>
                                </div>
                                <div className="flex justify-between text-sm font-medium text-rose-500">
                                    <span>{trWeb('web_text.remise_ce12d9', 'Remise')}</span>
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
                                        <span>{trWeb('web_text.tva_fb62cb', 'TVA')} {row.rate} % (base HT {formatAmount(row.base_ht)})</span>
                                        <span>{formatAmount(row.tax_amount)}</span>
                                    </div>
                                ))}
                            </>
                        )}
                        <div className="flex justify-between text-xl font-black pt-2">
                            <span>{trWeb('web_text.total_ttc_b4fb99', 'TOTAL TTC')}</span>
                            <span className="text-primary">{formatAmount(sale.total_amount)}</span>
                        </div>
                        <div className="pt-4 text-[10px] font-black uppercase tracking-widest text-slate-400 text-center space-y-1">
                            {sale.payments && sale.payments.length > 1 ? (
                                sale.payments.map((p: any, i: number) => (
                                    <p key={i}>{p.method?.replace('_', ' ').toUpperCase()}: {formatAmount(p.amount)}</p>
                                ))
                            ) : (
                                <p>Paiement: {sale.payment_method?.replace('_', ' ') || trWeb('web_text.cash_758ec5', 'Cash')}</p>
                            )}
                            {fiscalHashShort && (
                                <p className="font-mono text-[10px] tracking-normal text-slate-500">
                                    Empreinte : {fiscalHashShort}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="mt-10 pt-6 border-t border-slate-100 text-center">
                        <p className="text-xs font-bold text-slate-400 italic">
                            {businessInfo?.footer || trWeb('web_text.merci_de_votre_visite_04eb56', 'Merci de votre visite !')}
                        </p>
                        <p className="text-[8px] mt-2 text-slate-300 font-medium tracking-tight">{trWeb('web_text.logiciel_de_gestion_propulse_par_stockman_08f7e2', 'Logiciel de gestion propulsé par Stockman')}</p>
                    </div>
                </div>

                {feedback && (
                    <div
                        className={`mt-4 rounded-xl border px-3 py-2 text-xs font-semibold no-print ${
                            feedback.tone === 'ok'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                        }`}
                    >
                        {feedback.text}
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3 mt-6 no-print">
                    <button
                        onClick={() => void handlePrint()}
                        disabled={printing}
                        className="btn-primary py-3 rounded-xl font-black flex items-center justify-center gap-2 shadow-xl shadow-primary/20 disabled:opacity-60"
                    >
                        <Printer size={18} />
                        {printing ? 'Envoi…' : resolvedConfig.enabled ? `Imprimer (${resolvedConfig.paper_width} mm)` : trWeb('web_text.imprimer_5382c0', 'Imprimer')}
                    </button>
                    {resolvedConfig.cash_drawer_enabled && (
                        <button
                            type="button"
                            onClick={() => void handleOpenDrawer()}
                            disabled={drawerBusy}
                            className="bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/30 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                        >
                            <Box size={18} />
                            {drawerBusy ? trWeb('web_text.ouverture_3333ad', 'Ouverture…') : 'Tiroir-caisse'}
                        </button>
                    )}
                    {typeof navigator !== 'undefined' && navigator.share && (
                        <button
                            onClick={() => {
                                navigator.share({
                                    title: trWeb('web_text.recu_stockman_f1ad15', 'Reçu Stockman'),
                                    text: `Ticket #${sale.sale_id?.substring(0, 8).toUpperCase()} - Total: ${formatAmount(sale.total_amount)}`,
                                    url: window.location.href,
                                }).catch(() => { });
                            }}
                            className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                        >
                            <Share2 size={18} />
                            {trWeb('web_text.partager_cbcb7f', 'Partager')} </button>
                    )}
                    <button
                        onClick={onClose}
                        className="bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                    >
                        {trWeb('web_text.terminer_6bf1bd', 'Terminer')} </button>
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
