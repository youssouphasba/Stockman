import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { Sale, OrderFull, Store, Product } from '../services/api';
import { formatCurrency } from './format';
import i18n from '../services/i18n';
import { formatSaleQuantity } from './measurement';
import { getActiveLocale } from '../utils/activeLocale';

type ReportSection = {
  title: string;
  headers: string[];
  rows: string[][];
  alignRight?: number[]; // column indices to align right
};

type ReportConfig = {
  storeName: string;
  storeAddress?: string;
  reportTitle: string;
  subtitle?: string;
  primaryColor?: string;
  kpis?: { label: string; value: string; color?: string }[];
  sections: ReportSection[];
};

function buildHtml(config: ReportConfig): string {
  const color = config.primaryColor || '#6C63FF';

  const kpisHtml = config.kpis?.length
    ? `<div class="kpi-grid">${config.kpis.map((k) => `
        <div class="kpi-card">
          <div class="kpi-label">${k.label}</div>
          <div class="kpi-value" ${k.color ? `style="color:${k.color}"` : ''}>${k.value}</div>
        </div>`).join('')}
      </div>`
    : '';

  const sectionsHtml = config.sections
    .map((s) => {
      const thHtml = s.headers
        .map((h, i) => `<th ${s.alignRight?.includes(i) ? 'style="text-align:right"' : ''}>${h}</th>`)
        .join('');

      const rowsHtml = s.rows.length > 0
        ? s.rows.map((row) =>
          `<tr>${row.map((cell, i) =>
            `<td style="padding:10px 5px; border-bottom:1px solid #eee; ${s.alignRight?.includes(i) ? 'text-align:right;' : ''}">${cell}</td>`
          ).join('')}</tr>`
        ).join('')
        : `<tr><td colspan="${s.headers.length}" style="text-align:center; padding:20px; color:#999;">${i18n.t('common.no_data') || 'Aucune donnée'}</td></tr>`;

      return `
        <section>
          <h3>${s.title}</h3>
          <table>
            <thead><tr>${thHtml}</tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </section>`;
    })
    .join('');

  return `
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica','Arial',sans-serif; color:#333; max-width:800px; margin:0 auto; padding:20px; line-height:1.5; }
        .header { text-align:center; margin-bottom:30px; padding-bottom:20px; border-bottom:2px solid ${color}; }
        .header h1 { margin:0; color:${color}; text-transform:uppercase; letter-spacing:1px; }
        .header p { margin:5px 0; color:#666; font-size:14px; }
        .report-title { text-align:center; background:#f4f4f4; padding:15px; border-radius:8px; margin-bottom:30px; }
        .report-title h2 { margin:0; color:#333; }
        .report-title p { margin:5px 0 0; color:#666; font-size:13px; }
        .kpi-grid { display:flex; flex-wrap:wrap; gap:15px; margin-bottom:30px; }
        .kpi-card { flex:1; min-width:120px; background:#fff; padding:12px; border-radius:8px; border:1px solid #eee; text-align:center; }
        .kpi-label { font-size:11px; color:#888; text-transform:uppercase; margin-bottom:4px; }
        .kpi-value { font-size:16px; font-weight:bold; color:${color}; }
        section { margin-bottom:35px; }
        h3 { border-left:4px solid ${color}; padding-left:10px; margin-bottom:15px; font-size:15px; }
        table { width:100%; border-collapse:collapse; }
        th { text-align:left; padding:10px 5px; background:${color}; color:white; font-size:11px; text-transform:uppercase; }
        td { font-size:12px; }
        .footer { margin-top:40px; text-align:center; font-size:10px; color:#999; border-top:1px solid #eee; padding-top:10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>${config.storeName}</h1>
        ${config.storeAddress ? `<p>${config.storeAddress}</p>` : ''}
      </div>
      <div class="report-title">
        <h2>${config.reportTitle}</h2>
        ${config.subtitle ? `<p>${config.subtitle}</p>` : ''}
      </div>
      ${kpisHtml}
      ${sectionsHtml}
      <div class="footer">${i18n.t('common.generated_by_stockman', {
    date: new Date().toLocaleDateString(i18n.language, { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  }) || `Généré le ${new Date().toLocaleDateString(getActiveLocale(), { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} par Stockman`}</div>
    </body>
    </html>
  `;
}

export async function generateAndSharePdf(config: ReportConfig): Promise<void> {
  const html = buildHtml(config);
  await printAndShare(html, config.reportTitle);
}

export async function printAndShare(html: string, title: string) {
  if (Platform.OS === 'web') {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);
    iframe.contentWindow?.document.open();
    iframe.contentWindow?.document.write(html);
    iframe.contentWindow?.document.close();
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => document.body.removeChild(iframe), 1000);
  } else {
    const { uri } = await Print.printToFileAsync({ html });
    await Sharing.shareAsync(uri, {
      UTI: '.pdf',
      mimeType: 'application/pdf',
      dialogTitle: title,
    });
  }
}

export async function generateSalePdf(
  sale: Sale,
  store: Store,
  currency?: string,
  options?: { duplicateNumber?: number; fiscalSeq?: number; fiscalHashShort?: string; isTraining?: boolean },
): Promise<void> {
  const itemsHtml = sale.items.map(item => {
    const hasDiscount = item.discount_amount && item.discount_amount > 0;
    const subtotal = item.selling_price * item.quantity;

    return `
    <tr>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee;">
        <div>${escapeHtml(item.product_name)}</div>
        ${hasDiscount ? `<div style="font-size: 10px; color: #666;">${i18n.t('pos.discount')} : -${formatCurrency(item.discount_amount!, currency)}</div>` : ''}
      </td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:center">${formatSaleQuantity(item)}</td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:right">
        ${hasDiscount ? `<div style="text-decoration: line-through; font-size: 10px; color: #999;">${formatCurrency(item.selling_price, currency)}</div>` : ''}
        <div>${formatCurrency(hasDiscount ? (subtotal - item.discount_amount!) / item.quantity : item.selling_price, currency)}</div>
      </td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:right">${formatCurrency(item.total, currency)}</td>
    </tr>
  `;
  }).join('');

  const isTraining = Boolean(options?.isTraining || (sale as any).is_training || sale.status === 'training');
  const dupNumber = Number(options?.duplicateNumber || 0);
  const baseTitle = isTraining
    ? 'TICKET FACTICE — MODE FORMATION'
    : (i18n.t('accounting.sale_receipt') || 'REÇU DE VENTE');
  const title = dupNumber > 0 ? `${baseTitle} — DUPLICATA N° ${dupNumber}` : baseTitle;

  const date = new Date(sale.created_at).toLocaleDateString(i18n.language);
  const ref = `REC-${sale.sale_id.slice(-6).toUpperCase()}`;

  const taxBuckets: Record<string, { tax_rate: number; base_ht: number; tax_amount: number }> = {};
  const mode = (sale as any).tax_mode === 'ht' ? 'ht' : 'ttc';
  if (Number((sale as any).tax_total || 0) > 0) {
    for (const item of sale.items || []) {
      if ((item as any).voided) continue;
      const rate = Number((item as any).tax_rate || 0);
      const lineTotal = Number(item.total || 0);
      const lineTax = (item as any).tax_amount != null
        ? Number((item as any).tax_amount)
        : (rate > 0 ? (mode === 'ttc' ? lineTotal * rate / (100 + rate) : lineTotal * rate / 100) : 0);
      const baseHt = mode === 'ttc' ? lineTotal - lineTax : lineTotal;
      const key = String(rate);
      if (!taxBuckets[key]) taxBuckets[key] = { tax_rate: rate, base_ht: 0, tax_amount: 0 };
      taxBuckets[key].base_ht = Math.round((taxBuckets[key].base_ht + baseHt) * 100) / 100;
      taxBuckets[key].tax_amount = Math.round((taxBuckets[key].tax_amount + lineTax) * 100) / 100;
    }
  }
  const taxBreakdown = Object.values(taxBuckets).sort((a, b) => a.tax_rate - b.tax_rate);
  const legalMentions: string[] = [];
  const fiscalSeq = options?.fiscalSeq ?? (sale as any).fiscal_seq;
  const fiscalHashShort = options?.fiscalHashShort ?? ((sale as any).fiscal_hash ? String((sale as any).fiscal_hash).slice(0, 12) : undefined);
  if (isTraining) legalMentions.push('TICKET FACTICE — MODE FORMATION (HORS COMPTABILITÉ ET HORS STOCK)');
  if (fiscalSeq || fiscalHashShort) {
    legalMentions.push([
      fiscalSeq ? `N° fiscal : #${fiscalSeq}` : '',
      fiscalHashShort ? `Empreinte : ${fiscalHashShort}` : '',
    ].filter(Boolean).join(' · '));
  }
  if ((sale as any).offline_occurred_at) {
    legalMentions.push(`Encaissé hors ligne : ${new Date((sale as any).offline_occurred_at).toLocaleString(i18n.language)}`);
  }

  const html = buildProfessionalInvoiceHtml({
    store,
    title,
    ref,
    date,
    recipientLabel: i18n.t('common.customer') || "Client",
    recipientName: sale.customer_name || sale.customer_id || i18n.t('common.diverse_customer') || "Client Divers",
    itemsHtml,
    total: sale.total_amount,
    subtotalHt: Number((sale as any).tax_total || 0) > 0 ? Number((sale as any).subtotal_ht || 0) : undefined,
    taxBreakdown: taxBreakdown.length > 0 ? taxBreakdown : undefined,
    currency,
    paymentMethod: sale.payment_method,
    legalMentions: legalMentions.length > 0 ? legalMentions : undefined,
    footer: store.receipt_footer,
    brandingMode: 'receipt'
  });

  await printAndShare(html, `Recu_${ref}`);
}

export async function generatePurchaseOrderPdf(order: OrderFull, store: Store, currency?: string): Promise<void> {
  const itemsHtml = order.items.map(item => `
    <tr>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee;">${item.product_name}</td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:center">${item.quantity}</td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:right">${formatCurrency(item.unit_price, currency)}</td>
      <td style="padding: 10px 5px; border-bottom: 1px solid #eee; text-align:right">${formatCurrency(item.total_price, currency)}</td>
    </tr>
  `).join('');

  const date = new Date(order.created_at).toLocaleDateString(i18n.language);
  const ref = `CMD-${order.order_id.slice(-6).toUpperCase()}`;

  const html = buildProfessionalInvoiceHtml({
    store,
    title: i18n.t('orders.purchase_order') || "BON DE COMMANDE",
    ref,
    date,
    recipientLabel: i18n.t('common.supplier') || "Fournisseur",
    recipientName: order.supplier.name,
    itemsHtml,
    total: order.total_amount,
    currency,
    notes: order.notes,
    paymentTerms: store.invoice_payment_terms,
    footer: store.invoice_footer
  });

  await printAndShare(html, `Commande_${ref}`);
}

export type InvoiceData = {
  store: Store;
  title: string;
  ref: string;
  date: string;
  recipientLabel: string;
  recipientName: string;
  itemsHtml: string;
  total: number;
  currency?: string;
  paymentMethod?: string;
  notes?: string;
  footer?: string;
  paymentTerms?: string;
  brandingMode?: 'invoice' | 'receipt';
  businessLegalLines?: string[];
  legalMentions?: string[];
  recipientLines?: string[];
  saleDate?: string;
  paymentDueDate?: string;
  purchaseOrderNumber?: string;
  originalInvoiceNumber?: string;
  subtotalHt?: number;
  taxBreakdown?: { tax_rate: number; base_ht: number; tax_amount: number }[];
  discountAmount?: number;
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch] as string));
}

export function buildProfessionalInvoiceHtml(data: InvoiceData) {
  const primaryColor = '#6C63FF';
  const brandingMode = data.brandingMode || 'invoice';
  const businessName = brandingMode === 'receipt'
    ? (data.store.receipt_business_name || data.store.name)
    : (data.store.invoice_business_name || data.store.receipt_business_name || data.store.name);
  const businessAddress = brandingMode === 'receipt'
    ? (data.store.address || '')
    : (data.store.invoice_business_address || data.store.address || '');
  const footer = data.footer || (
    brandingMode === 'receipt'
      ? data.store.receipt_footer
      : data.store.invoice_footer || data.store.receipt_footer
  );
  return `
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica', 'Arial', sans-serif; color: #333; max-width: 800px; margin: 0 auto; padding: 20px; line-height: 1.5; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 40px; padding-bottom: 20px; border-bottom: 2px solid ${primaryColor}; }
        .company-info h1 { margin: 0; color: ${primaryColor}; font-size: 28px; text-transform: uppercase; letter-spacing: 1px; }
        .company-info p { margin: 5px 0; color: #666; font-size: 14px; }
        .invoice-details { text-align: right; }
        .invoice-details h2 { margin: 0 0 10px 0; color: #333; font-size: 24px; }
        .meta-item { margin-bottom: 5px; font-size: 14px; }
        .meta-label { font-weight: bold; color: #555; }
        
        .client-section { background: #f9fafb; padding: 20px; border-radius: 8px; margin-bottom: 30px; border-left: 4px solid ${primaryColor}; }
        .client-label { font-size: 12px; text-transform: uppercase; color: #888; font-weight: bold; margin-bottom: 5px; }
        .client-name { font-size: 18px; font-weight: bold; color: #333; }
        
        table { width: 100%; border-collapse: collapse; margin-bottom: 30px; }
        th { text-align: left; padding: 12px 15px; background-color: ${primaryColor}; color: white; font-weight: 600; text-transform: uppercase; font-size: 12px; }
        td { padding: 12px 15px; border-bottom: 1px solid #eee; font-size: 14px; }
        tr:nth-child(even) { background-color: #f8f9fa; }
        
        .total-section { display: flex; justify-content: flex-end; margin-bottom: 30px; }
        .total-box { width: 250px; background: #f9fafb; padding: 20px; border-radius: 8px; }
        .total-row { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 14px; }
        .grand-total { border-top: 2px solid ${primaryColor}; padding-top: 10px; margin-top: 10px; font-weight: bold; font-size: 18px; color: ${primaryColor}; }
        
        .footer { margin-top: 50px; padding-top: 20px; border-top: 1px solid #eee; text-align: center; font-size: 11px; color: #999; }
        .notes { margin-top: 20px; font-style: italic; color: #666; font-size: 12px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company-info">
          <h1>${escapeHtml(businessName)}</h1>
          <p>${escapeHtml(businessAddress)}</p>
          ${(data.businessLegalLines || []).map((line) => `<p>${escapeHtml(line)}</p>`).join('')}
        </div>
        <div class="invoice-details">
          <h2>${data.title}</h2>
          <div class="meta-item"><span class="meta-label">Réf:</span> ${escapeHtml(data.ref)}</div>
          <div class="meta-item"><span class="meta-label">Date d'émission:</span> ${escapeHtml(data.date)}</div>
          ${data.saleDate ? `<div class="meta-item"><span class="meta-label">Date de vente/prestation:</span> ${escapeHtml(data.saleDate)}</div>` : ''}
          ${data.purchaseOrderNumber ? `<div class="meta-item"><span class="meta-label">Bon de commande:</span> ${escapeHtml(data.purchaseOrderNumber)}</div>` : ''}
          ${data.originalInvoiceNumber ? `<div class="meta-item"><span class="meta-label">Facture d'origine:</span> ${escapeHtml(data.originalInvoiceNumber)}</div>` : ''}
          ${data.paymentDueDate ? `<div class="meta-item"><span class="meta-label">Échéance de paiement:</span> ${escapeHtml(data.paymentDueDate)}</div>` : ''}
        </div>
      </div>

      <div class="client-section">
        <div class="client-label">${data.recipientLabel}</div>
        <div class="client-name">${data.recipientName}</div>
      </div>

      <table>
        <thead>
          <tr>
            <th>${i18n.t('common.description') || 'Description'}</th>
            <th style="text-align:center">${i18n.t('common.qty_short') || 'Qté'}</th>
            <th style="text-align:right">${i18n.t('common.unit_price') || 'Prix Unitaire'}</th>
            <th style="text-align:right">${i18n.t('common.total') || 'Total'}</th>
          </tr>
        </thead>
        <tbody>${data.itemsHtml}</tbody>
      </table>

      <div class="total-section">
        <div class="total-box">
          ${data.subtotalHt != null ? `<div class="total-row"><span>Total HT:</span><span>${formatCurrency(data.subtotalHt, data.currency)}</span></div>` : ''}
          ${(data.taxBreakdown || []).map((row) => `<div class="total-row"><span>TVA ${row.tax_rate} % (base ${formatCurrency(row.base_ht, data.currency)}):</span><span>${formatCurrency(row.tax_amount, data.currency)}</span></div>`).join('')}
          ${data.discountAmount ? `<div class="total-row"><span>Remise:</span><span>-${formatCurrency(data.discountAmount, data.currency)}</span></div>` : ''}
          <div class="total-row">
            <span>Total TTC:</span>
            <span class="grand-total">${formatCurrency(data.total, data.currency)}</span>
          </div>
          ${data.paymentMethod ? `<div style="margin-top: 10px; font-size: 12px; color: #666; text-align: right;">${i18n.t('accounting.paid_by') || 'Payé par'}: ${data.paymentMethod}</div>` : ''}
        </div>
      </div>

      ${data.paymentTerms ? `<div class="notes">${i18n.t('invoice.payment_terms', { defaultValue: 'Conditions de paiement' })}: ${escapeHtml(data.paymentTerms)}</div>` : ''}
      ${(data.legalMentions || []).map((line) => `<div class="notes">${escapeHtml(line)}</div>`).join('')}
      ${data.notes ? `<div class="notes">${i18n.t('common.notes') || 'Notes'}: ${escapeHtml(data.notes)}</div>` : ''}

      <div class="footer">
        ${footer ? `<div>${escapeHtml(footer)}</div>` : ''}
        ${i18n.t('common.generated_by_stockman_at', {
    date: new Date().toLocaleDateString(i18n.language),
    time: new Date().toLocaleTimeString(i18n.language)
  }) || `Généré par Stockman le ${new Date().toLocaleDateString(getActiveLocale())} à ${new Date().toLocaleTimeString(getActiveLocale())}`}
      </div>
    </body>
    </html>
  `;
}


export async function generateProductLabelPdf(product: Product, storeName: string): Promise<void> {
  const html = `
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { 
          font-family: 'Helvetica', 'Arial', sans-serif; 
          margin: 0; 
          padding: 10px; 
          width: 200px;
          height: 120px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          text-align: center;
        }
        .store { font-size: 8px; color: #666; margin-bottom: 2px; text-transform: uppercase; }
        .name { font-size: 14px; font-weight: bold; margin-bottom: 5px; }
        .barcode-container { margin-bottom: 5px; }
        .barcode-svg { width: 150px; height: 40px; }
        .sku { font-size: 10px; font-family: monospace; }

      </style>
    </head>
    <body>
      <div class="store">${storeName}</div>
      <div class="name">${product.name.substring(0, 25)}${product.name.length > 25 ? '...' : ''}</div>
      
      ${product.sku ? `
        <div class="barcode-container">
          <div class="sku">${product.sku}</div>
        </div>
      ` : ''}


      
      <div style="font-size: 8px; margin-top: 4px; color: #999;">Stockman</div>
    </body>
    </html>
  `;

  await printAndShare(html, `Label_${product.name}`);
}
