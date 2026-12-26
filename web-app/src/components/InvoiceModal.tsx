'use client';

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Printer, Share2, FileCheck2, FileCode2, AlertTriangle } from 'lucide-react';
import jsPDF from 'jspdf/dist/jspdf.es.min.js';
import autoTable from 'jspdf-autotable';
import Modal from './Modal';
import { accounting as accountingApi, type CustomerInvoice } from '../services/api';

interface InvoiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    invoice: CustomerInvoice | null;
}

const FACTURX_ELIGIBLE_COUNTRIES = new Set([
    'FR', 'GP', 'MQ', 'GF', 'RE', 'YT', 'PM', 'BL', 'MF',
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'GR', 'HR',
    'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

function isFacturxEligibleCountry(code?: string | null) {
    return FACTURX_ELIGIBLE_COUNTRIES.has(String(code || '').trim().toUpperCase());
}

function formatMoney(value: number, currency?: string) {
    const safeValue = Number.isFinite(value) ? value : 0;
    return `${safeValue.toLocaleString('fr-FR')} ${currency || 'F'}`;
}

export default function InvoiceModal({ isOpen, onClose, invoice }: InvoiceModalProps) {
    const { t } = useTranslation();
    const [readiness, setReadiness] = useState<any>(null);
    const [fxLoading, setFxLoading] = useState<'pdf' | 'xml' | null>(null);
    const [fxError, setFxError] = useState('');
    const precheckEligible = isFacturxEligibleCountry(invoice?.country_code);

    useEffect(() => {
        if (!isOpen || !invoice?.invoice_id || (invoice as any).offline_pending || (invoice?.country_code && !isFacturxEligibleCountry(invoice.country_code))) {
            setReadiness(null);
            setFxError('');
            return;
        }
        let cancelled = false;
        accountingApi.getFacturxReadiness(invoice.invoice_id)
            .then((res) => { if (!cancelled) setReadiness(res); })
            .catch(() => { if (!cancelled) setReadiness(null); });
        return () => { cancelled = true; };
    }, [isOpen, invoice]);

    if (!invoice) {
        return null;
    }
    const facturxApplicable = !(invoice as any).offline_pending && (
        typeof readiness?.applicable === 'boolean' ? readiness.applicable : precheckEligible
    );

    const handleDownloadFacturx = async (format: 'pdf' | 'xml') => {
        setFxLoading(format);
        setFxError('');
        try {
            await accountingApi.downloadFacturx(invoice.invoice_id, format);
        } catch (err: any) {
            setFxError(err?.message || `Impossible de générer le fichier Factur-X (${format.toUpperCase()}).`);
        } finally {
            setFxLoading(null);
        }
    };
    const resolvedBusinessName = invoice.business_name || t('invoice.business_name_not_configured', { defaultValue: "Nom de l'établissement à configurer" });

    const handlePrint = () => {
        window.print();
    };

    const handleDownload = () => {
        const doc = new jsPDF();
        const businessName = resolvedBusinessName;
        const businessAddress = invoice.business_address || '';
        const label = invoice.invoice_label || 'Facture';

        doc.setFontSize(20);
        doc.setFont('helvetica', 'bold');
        doc.text(label.toUpperCase(), 14, 22);
        doc.setFontSize(11);
        doc.setFont('helvetica', 'normal');
        doc.text(businessName, 14, 32);
        let headerY = 38;
        if (businessAddress) {
            doc.text(businessAddress, 14, headerY);
            headerY += 6;
        }
        (invoice.business_legal_lines || []).forEach((line) => {
            doc.text(line, 14, headerY);
            headerY += 6;
        });

        doc.setFont('helvetica', 'bold');
        doc.text(`${t('invoice.reference', { defaultValue: 'Reference' })}: ${invoice.invoice_number}`, 140, 22, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.text(`${t('common.date', { defaultValue: 'Date' })}: ${new Date(invoice.issued_at).toLocaleDateString('fr-FR')}`, 140, 28, { align: 'right' });
        doc.text(`${t('invoice.client', { defaultValue: 'Client' })}: ${invoice.customer_name || t('accounting.client_diverse', { defaultValue: 'Client divers' })}`, 140, 34, { align: 'right' });
        let metaY = 40;
        const metaLines = [
            invoice.sale_created_at ? `Date de vente/prestation : ${new Date(invoice.sale_created_at).toLocaleDateString('fr-FR')}` : null,
            invoice.purchase_order_number ? `Bon de commande : ${invoice.purchase_order_number}` : null,
            invoice.original_invoice_number ? `Facture d'origine : ${invoice.original_invoice_number}${invoice.original_invoice_issued_at ? ` du ${new Date(invoice.original_invoice_issued_at).toLocaleDateString('fr-FR')}` : ''}` : null,
            invoice.credit_reason ? `Motif : ${invoice.credit_reason}` : null,
            invoice.ecommerce_order_number ? `Commande : ${invoice.ecommerce_order_number}` : null,
            invoice.payment_due_date ? `Échéance de paiement : ${new Date(invoice.payment_due_date).toLocaleDateString('fr-FR')}` : null,
            invoice.customer_address || null,
            invoice.customer_billing_address && invoice.customer_billing_address !== invoice.customer_address
                ? `Adresse de facturation : ${invoice.customer_billing_address}` : null,
            invoice.customer_delivery_address && invoice.customer_delivery_address !== invoice.customer_address
                ? `Adresse de livraison : ${invoice.customer_delivery_address}` : null,
            ...(invoice.customer_legal_lines || []),
        ].filter(Boolean) as string[];
        metaLines.forEach((line) => { doc.text(line, 196, metaY, { align: 'right' }); metaY += 6; });

        autoTable(doc, {
            startY: Math.max(48, headerY + 6, metaY + 4),
            head: [[
                t('common.description', { defaultValue: 'Description' }),
                t('common.qty_short', { defaultValue: 'Qte' }),
                t('common.unit_price', { defaultValue: 'Prix unitaire' }),
                t('common.total', { defaultValue: 'Total' }),
            ]],
            body: invoice.items.map((item) => [
                `${item.description}${item.tax_rate ? ` (TVA ${item.tax_rate} %)` : ''}${item.discount_amount ? ` — remise ${formatMoney(item.discount_amount, invoice.currency)}` : ''}`,
                item.quantity.toString(),
                `${formatMoney(item.unit_price_ht ?? item.unit_price, invoice.currency)} HT`,
                `${formatMoney(item.line_total_ht ?? item.line_total, invoice.currency)} HT`,
            ]),
            theme: 'grid',
            headStyles: { fillColor: [59, 130, 246] },
            styles: { fontSize: 9 },
        });

        const finalY = (doc as any).lastAutoTable?.finalY || 120;
        doc.setFont('helvetica', 'normal');
        doc.text(`${t('invoice.subtotal_ht', { defaultValue: 'Sous-total HT' })}: ${formatMoney(invoice.subtotal_ht || 0, invoice.currency)}`, 196, finalY + 10, { align: 'right' });
        (invoice.tax_breakdown?.length ? invoice.tax_breakdown : [{ tax_rate: 0, base_ht: invoice.subtotal_ht || 0, tax_amount: invoice.tax_total || 0 }])
            .forEach((row, index) => {
                doc.text(`TVA ${row.tax_rate} % (base ${formatMoney(row.base_ht, invoice.currency)}): ${formatMoney(row.tax_amount, invoice.currency)}`, 196, finalY + 16 + index * 6, { align: 'right' });
            });
        if ((invoice.discount_amount || 0) !== 0) {
            doc.text(`Remise déjà déduite : ${formatMoney(Math.abs(invoice.discount_amount || 0), invoice.currency)}`, 196, finalY + 22, { align: 'right' });
        }
        doc.setFont('helvetica', 'bold');
        doc.text(`${t('invoice.total', { defaultValue: 'Total' })}: ${formatMoney(invoice.total_amount, invoice.currency)}`, 196, finalY + 32, { align: 'right' });

        let footerY = finalY + 48;
        doc.setFont('helvetica', 'normal');
        if (invoice.payment_terms) {
            doc.text(`${t('invoice.payment_terms', { defaultValue: 'Conditions de paiement' })}: ${invoice.payment_terms}`, 14, footerY, { maxWidth: 180 });
            footerY += 10;
        }
        if (invoice.notes) {
            doc.text(`${t('common.notes', { defaultValue: 'Notes' })}: ${invoice.notes}`, 14, footerY, { maxWidth: 180 });
            footerY += 10;
        }
        (invoice.legal_mentions || []).forEach((line) => {
            doc.text(line, 14, footerY, { maxWidth: 180 });
            footerY += 10;
        });
        if (invoice.footer) {
            doc.text(invoice.footer, 14, footerY, { maxWidth: 180 });
        }

        doc.save(`${invoice.invoice_number}.pdf`);
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title={invoice.invoice_label || 'Facture'} maxWidth="xl">
            <div className="py-4">
                <div className="bg-white text-slate-900 p-8 rounded-2xl shadow-inner invoice-print-area">
                    <div className="flex items-start justify-between border-b border-slate-200 pb-6 mb-6">
                        <div>
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                                <p className="text-xs font-black uppercase tracking-[0.25em] text-slate-400">{invoice.invoice_label || 'Facture'}</p>
                                {facturxApplicable && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-700">
                                        <FileCheck2 size={11} />
                                        Factur-X EN 16931
                                    </span>
                                )}
                            </div>
                            <h2 className="text-3xl font-black tracking-tight">{resolvedBusinessName}</h2>
                            {invoice.business_address && (
                                <p className="text-sm text-slate-500 mt-2 max-w-md">{invoice.business_address}</p>
                            )}
                            {(invoice.business_legal_lines || []).map((line) => (
                                <p key={line} className="text-sm text-slate-500 max-w-md">{line}</p>
                            ))}
                        </div>
                        <div className="text-right">
                            <p className="text-xs font-black uppercase tracking-[0.25em] text-slate-400 mb-2">{t('invoice.reference', { defaultValue: 'Reference' })}</p>
                            <p className="text-xl font-black">{invoice.invoice_number}</p>
                            <p className="text-sm text-slate-500 mt-2">Date d&apos;émission : {new Date(invoice.issued_at).toLocaleString('fr-FR')}</p>
                            {invoice.sale_created_at && <p className="text-sm text-slate-500">Date de vente/prestation : {new Date(invoice.sale_created_at).toLocaleDateString('fr-FR')}</p>}
                            {invoice.purchase_order_number && <p className="text-sm text-slate-500">Bon de commande : {invoice.purchase_order_number}</p>}
                            {invoice.original_invoice_number && <p className="text-sm text-slate-500">Facture d&apos;origine : {invoice.original_invoice_number}{invoice.original_invoice_issued_at ? ` du ${new Date(invoice.original_invoice_issued_at).toLocaleDateString('fr-FR')}` : ''}</p>}
                            {invoice.credit_reason && <p className="text-sm text-slate-500">Motif : {invoice.credit_reason}</p>}
                            {invoice.ecommerce_order_number && <p className="text-sm text-slate-500">Commande : {invoice.ecommerce_order_number}</p>}
                            <p className="text-sm font-bold text-slate-700">{invoice.document_type === 'credit_note' ? 'Avoir' : invoice.status === 'paid' ? 'Payée' : invoice.status === 'credited' ? 'Annulée par un avoir' : invoice.status === 'partially_credited' ? 'Partiellement annulée par un avoir' : 'À payer'}</p>
                            {invoice.payment_due_date && <p className="text-sm text-slate-500">Échéance de paiement : {new Date(invoice.payment_due_date).toLocaleDateString('fr-FR')}</p>}
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 mb-6">
                        <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2">{t('invoice.client', { defaultValue: 'Client' })}</p>
                        <p className="text-lg font-bold text-slate-900">{invoice.customer_name || t('accounting.client_diverse', { defaultValue: 'Client divers' })}</p>
                        {invoice.customer_address && <p className="text-sm text-slate-500">{invoice.customer_address}</p>}
                        {invoice.customer_billing_address && invoice.customer_billing_address !== invoice.customer_address && (
                            <p className="text-sm text-slate-500">Adresse de facturation : {invoice.customer_billing_address}</p>
                        )}
                        {invoice.customer_delivery_address && invoice.customer_delivery_address !== invoice.customer_address && (
                            <p className="text-sm text-slate-500">Adresse de livraison : {invoice.customer_delivery_address}</p>
                        )}
                        {(invoice.customer_legal_lines || []).map((line) => (
                            <p key={line} className="text-sm text-slate-500">{line}</p>
                        ))}
                    </div>

                    <div className="space-y-3 mb-8">
                        {invoice.items.map((item, index) => (
                            <div key={`${item.description}-${index}`} className="flex items-start justify-between border-b border-slate-100 pb-3">
                                <div className="pr-4">
                                    <p className="font-bold">{item.description}</p>
                                    <p className="text-xs text-slate-500">{item.quantity} x {formatMoney(item.unit_price_ht ?? item.unit_price, invoice.currency)} HT{item.tax_rate ? ` · TVA ${item.tax_rate} %` : ''}{item.discount_amount ? ` · remise ${formatMoney(item.discount_amount, invoice.currency)}` : ''}</p>
                                </div>
                                <span className="font-bold">{formatMoney(item.line_total_ht ?? item.line_total, invoice.currency)} HT</span>
                            </div>
                        ))}
                    </div>

                    <div className="ml-auto w-full max-w-sm space-y-2 border-t border-slate-200 pt-4">
                        <div className="flex justify-between text-sm">
                            <span className="text-slate-500">{t('invoice.subtotal_ht', { defaultValue: 'Sous-total HT' })}</span>
                            <span>{formatMoney(invoice.subtotal_ht || 0, invoice.currency)}</span>
                        </div>
                        {(invoice.tax_breakdown?.length ? invoice.tax_breakdown : [{ tax_rate: 0, base_ht: invoice.subtotal_ht || 0, tax_amount: invoice.tax_total || 0 }]).map((row) => (
                            <div key={row.tax_rate} className="flex justify-between text-sm">
                                <span className="text-slate-500">TVA {row.tax_rate} % (base {formatMoney(row.base_ht, invoice.currency)})</span>
                                <span>{formatMoney(row.tax_amount, invoice.currency)}</span>
                            </div>
                        ))}
                        {(invoice.discount_amount || 0) !== 0 && (
                            <div className="flex justify-between text-sm text-rose-500">
                                <span>Remise déjà déduite</span>
                                <span>{formatMoney(Math.abs(invoice.discount_amount || 0), invoice.currency)}</span>
                            </div>
                        )}
                        <div className="flex justify-between text-lg font-black pt-2">
                            <span>{t('invoice.total', { defaultValue: 'Total TTC' })}</span>
                            <span className="text-primary">{formatMoney(invoice.total_amount, invoice.currency)}</span>
                        </div>
                    </div>

                    {(invoice.payment_terms || invoice.notes || invoice.footer || invoice.legal_mentions?.length) && (
                        <div className="border-t border-slate-200 pt-6 mt-8 space-y-2 text-sm text-slate-500">
                            {invoice.payment_terms && (
                                <p><span className="font-bold text-slate-700">{t('invoice.payment_terms', { defaultValue: 'Conditions de paiement' })}:</span> {invoice.payment_terms}</p>
                            )}
                            {invoice.notes && (
                                <p><span className="font-bold text-slate-700">{t('common.notes', { defaultValue: 'Notes' })}:</span> {invoice.notes}</p>
                            )}
                            {(invoice.legal_mentions || []).map((line) => <p key={line}>{line}</p>)}
                            {invoice.footer && <p>{invoice.footer}</p>}
                        </div>
                    )}
                </div>

                {facturxApplicable && Array.isArray(readiness?.warnings) && readiness.warnings.length > 0 && (
                    <div className="mt-4 space-y-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100 no-print">
                        <p className="flex items-center gap-1.5 font-bold text-amber-200">
                            <AlertTriangle size={14} /> Points à compléter pour une transmission B2B optimale :
                        </p>
                        {readiness.warnings.map((w: string, i: number) => (
                            <p key={i} className="pl-5 text-amber-100/90">• {w}</p>
                        ))}
                    </div>
                )}
                {fxError && (
                    <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 no-print">
                        {fxError}
                    </div>
                )}

                <div className="mt-6 flex flex-wrap gap-2.5 no-print">
                    {facturxApplicable && (
                        <>
                            <button
                                type="button"
                                onClick={() => void handleDownloadFacturx('pdf')}
                                disabled={fxLoading !== null}
                                className="flex-1 min-w-[180px] btn-primary py-3 px-4 rounded-xl font-black flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                            >
                                <FileCheck2 size={18} />
                                {fxLoading === 'pdf' ? 'Génération…' : 'Factur-X (PDF/A-3)'}
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDownloadFacturx('xml')}
                                disabled={fxLoading !== null}
                                className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 py-3 px-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                            >
                                <FileCode2 size={18} />
                                {fxLoading === 'xml' ? 'XML…' : 'XML CII'}
                            </button>
                        </>
                    )}
                    <button
                        onClick={handlePrint}
                        className="bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3 px-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                    >
                        <Printer size={18} />
                        {t('common.print', { defaultValue: 'Imprimer' })}
                    </button>
                    <button
                        onClick={handleDownload}
                        className={facturxApplicable
                            ? 'bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-3 px-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all'
                            : 'flex-1 min-w-[160px] btn-primary py-3 px-4 rounded-xl font-black flex items-center justify-center gap-2 transition-all'}
                    >
                        <Download size={18} />
                        {facturxApplicable ? 'PDF simple' : 'Télécharger PDF'}
                    </button>
                    <button
                        onClick={() => {
                            if (navigator.share) {
                                navigator.share({
                                    title: invoice.invoice_number,
                                    text: `${invoice.invoice_label || 'Facture'} ${invoice.invoice_number} - ${formatMoney(invoice.total_amount, invoice.currency)}`,
                                }).catch(() => { });
                            }
                        }}
                        className="bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3 px-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                    >
                        <Share2 size={18} />
                        {t('common.share', { defaultValue: 'Partager' })}
                    </button>
                </div>
            </div>

            <style jsx global>{`
                @media print {
                    body * {
                        visibility: hidden;
                    }
                    .invoice-print-area, .invoice-print-area * {
                        visibility: visible;
                    }
                    .invoice-print-area {
                        position: absolute;
                        left: 0;
                        top: 0;
                        width: 100%;
                    }
                }
            `}</style>
        </Modal>
    );
}
