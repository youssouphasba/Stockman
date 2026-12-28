import { trWeb, getWebLocale } from '../lib/webText';

/**
 * Encodeur ESC/POS pur TypeScript (58 mm & 80 mm) + générateur HTML thermique.
 * Sans dépendance externe — fonctionne sur Web (WebUSB, WebSerial, Bridge, CSS) et Mobile.
 */

export type ThermalConnectionType =
    | 'system'
    | 'webusb'
    | 'webserial'
    | 'bluetooth'
    | 'ble'
    | 'lan'
    | 'bridge';

export type ThermalEncoding = 'cp1252' | 'cp858' | 'ascii';

export interface ThermalPrinterConfig {
    enabled: boolean;
    paper_width: 58 | 80;
    chars_per_line: number;
    connection_type: ThermalConnectionType;
    encoding: ThermalEncoding;
    auto_print_receipt: boolean;
    auto_cut: boolean;
    print_qr_code: boolean;
    cash_drawer_enabled: boolean;
    cash_drawer_auto_open: boolean;
    cash_drawer_pin: 0 | 1;
    lan_host: string;
    lan_port: number;
    bluetooth_address: string;
    bluetooth_name: string;
    bridge_url: string;
}

export interface ReceiptBuildOptions {
    businessName?: string;
    footer?: string;
    currency?: string;
    copyLabel?: string;
    fiscalSeq?: number | null;
    fiscalHashShort?: string;
    receiptUrl?: string;
    isTraining?: boolean;
    openDrawer?: boolean;
}

const VALID_CONNECTIONS = new Set<ThermalConnectionType>([
    'system', 'webusb', 'webserial', 'bluetooth', 'ble', 'lan', 'bridge',
]);

const VALID_ENCODINGS = new Set<ThermalEncoding>(['cp1252', 'cp858', 'ascii']);

export function defaultThermalPrinterConfig(): ThermalPrinterConfig {
    return {
        enabled: false,
        paper_width: 80,
        chars_per_line: 48,
        connection_type: 'system',
        encoding: 'cp1252',
        auto_print_receipt: false,
        auto_cut: true,
        print_qr_code: true,
        cash_drawer_enabled: false,
        cash_drawer_auto_open: true,
        cash_drawer_pin: 0,
        lan_host: '',
        lan_port: 9100,
        bluetooth_address: '',
        bluetooth_name: '',
        bridge_url: '',
    };
}

export function normalizeThermalPrinterConfig(raw?: Partial<ThermalPrinterConfig> | null): ThermalPrinterConfig {
    const def = defaultThermalPrinterConfig();
    if (!raw || typeof raw !== 'object') return def;

    const paperWidth: 58 | 80 = Number(raw.paper_width) === 58 ? 58 : 80;
    const defaultChars = paperWidth === 58 ? 32 : 48;
    const rawChars = Number(raw.chars_per_line);
    const charsPerLine = Number.isInteger(rawChars) && rawChars >= 28 && rawChars <= 64 ? rawChars : defaultChars;

    const connRaw = String(raw.connection_type || 'system').trim().toLowerCase() as ThermalConnectionType;
    const connectionType: ThermalConnectionType = VALID_CONNECTIONS.has(connRaw) ? connRaw : 'system';

    const encRaw = String(raw.encoding || 'cp1252').trim().toLowerCase() as ThermalEncoding;
    const encoding: ThermalEncoding = VALID_ENCODINGS.has(encRaw) ? encRaw : 'cp1252';

    const rawPort = Number(raw.lan_port);
    const lanPort = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 9100;

    return {
        enabled: Boolean(raw.enabled),
        paper_width: paperWidth,
        chars_per_line: charsPerLine,
        connection_type: connectionType,
        encoding,
        auto_print_receipt: Boolean(raw.auto_print_receipt),
        auto_cut: raw.auto_cut !== false,
        print_qr_code: raw.print_qr_code !== false,
        cash_drawer_enabled: Boolean(raw.cash_drawer_enabled),
        cash_drawer_auto_open: raw.cash_drawer_auto_open !== false,
        cash_drawer_pin: Number(raw.cash_drawer_pin) === 1 ? 1 : 0,
        lan_host: String(raw.lan_host || '').trim(),
        lan_port: lanPort,
        bluetooth_address: String(raw.bluetooth_address || '').trim(),
        bluetooth_name: String(raw.bluetooth_name || '').trim().slice(0, 80),
        bridge_url: String(raw.bridge_url || '').trim(),
    };
}

// Tables d'encodage pour les caractères français et l'euro
const CP1252_MAP: Record<string, number> = {
    '€': 0x80, 'œ': 0x9c, 'Œ': 0x8c, '«': 0xab, '»': 0xbb, '°': 0xb0,
    '–': 0x96, '—': 0x97, '’': 0x92, '‘': 0x91, '…': 0x85, '\u00a0': 0x20, '\u202f': 0x20,
    'À': 0xc0, 'Â': 0xc2, 'Ä': 0xc4, 'Ç': 0xc7, 'È': 0xc8, 'É': 0xc9, 'Ê': 0xca, 'Ë': 0xcb,
    'Î': 0xce, 'Ï': 0xcf, 'Ô': 0xd4, 'Ö': 0xd6, 'Ù': 0xd9, 'Û': 0xdb, 'Ü': 0xdc,
    'à': 0xe0, 'â': 0xe2, 'ä': 0xe4, 'ç': 0xe7, 'è': 0xe8, 'é': 0xe9, 'ê': 0xea, 'ë': 0xeb,
    'î': 0xee, 'ï': 0xef, 'ô': 0xf4, 'ö': 0xf6, 'ù': 0xf9, 'û': 0xfb, 'ü': 0xfc, 'ÿ': 0xff,
};

const CP858_MAP: Record<string, number> = {
    '€': 0xd5, '«': 0xae, '»': 0xaf, '°': 0xf8,
    '–': 0x2d, '—': 0x2d, '’': 0x27, '‘': 0x27, '…': 0x2e, '\u00a0': 0x20, '\u202f': 0x20,
    'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'ç': 0x87,
    'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'Ä': 0x8e,
    'É': 0x90, 'ô': 0x93, 'ö': 0x94, 'û': 0x96, 'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a,
    'È': 0xd4, 'À': 0xb7, 'Â': 0xb6, 'Ê': 0xd2, 'Ë': 0xd3, 'Î': 0xd7, 'Ï': 0xd8, 'Ô': 0xe2, 'Ù': 0xeb, 'Û': 0xea,
};

function toAscii(text: string): string {
    return text
        .replace(/€/g, 'EUR')
        .replace(/[œ]/g, 'oe')
        .replace(/[Œ]/g, 'OE')
        .replace(/[–—]/g, '-')
        .replace(/[’‘]/g, "'")
        .replace(/[«»]/g, '"')
        .replace(/…/g, '...')
        .replace(/[\u00a0\u202f]/g, ' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function encodeTextBytes(text: string, encoding: ThermalEncoding): number[] {
    if (encoding === 'ascii') {
        const clean = toAscii(text);
        const out: number[] = [];
        for (let i = 0; i < clean.length; i += 1) {
            const c = clean.charCodeAt(i);
            out.push(c >= 0x20 && c <= 0x7e ? c : c === 0x0a ? 0x0a : 0x20);
        }
        return out;
    }
    const table = encoding === 'cp858' ? CP858_MAP : CP1252_MAP;
    const out: number[] = [];
    for (const ch of text) {
        const code = ch.charCodeAt(0);
        if (code >= 0x20 && code <= 0x7e) {
            out.push(code);
        } else if (code === 0x0a) {
            out.push(0x0a);
        } else if (ch in table) {
            out.push(table[ch]);
        } else {
            const fallback = toAscii(ch);
            for (let j = 0; j < fallback.length; j += 1) {
                const fc = fallback.charCodeAt(j);
                out.push(fc >= 0x20 && fc <= 0x7e ? fc : 0x20);
            }
        }
    }
    return out;
}

class EscPosBuilder {
    private bytes: number[] = [];
    private encoding: ThermalEncoding;
    readonly width: number;

    constructor(config: ThermalPrinterConfig) {
        this.encoding = config.encoding;
        this.width = config.chars_per_line || (config.paper_width === 58 ? 32 : 48);
    }

    init(): this {
        this.bytes.push(0x1b, 0x40); // ESC @
        // ESC t n : CP1252 = 16, CP858 = 19, PC437/ASCII = 0
        const page = this.encoding === 'cp1252' ? 16 : this.encoding === 'cp858' ? 19 : 0;
        this.bytes.push(0x1b, 0x74, page);
        return this;
    }

    align(mode: 'left' | 'center' | 'right'): this {
        this.bytes.push(0x1b, 0x61, mode === 'center' ? 1 : mode === 'right' ? 2 : 0);
        return this;
    }

    bold(on: boolean): this {
        this.bytes.push(0x1b, 0x45, on ? 1 : 0);
        return this;
    }

    size(doubleWidth: boolean, doubleHeight: boolean): this {
        const val = (doubleWidth ? 0x10 : 0) | (doubleHeight ? 0x01 : 0);
        this.bytes.push(0x1d, 0x21, val);
        return this;
    }

    text(content: string): this {
        this.bytes.push(...encodeTextBytes(content, this.encoding));
        return this;
    }

    line(content = ''): this {
        return this.text(content).text('\n');
    }

    separator(char = '-'): this {
        return this.line(char.repeat(this.width));
    }

    pair(left: string, right: string): this {
        const r = right.trim();
        const maxLeft = Math.max(4, this.width - r.length - 1);
        const l = left.length > maxLeft ? left.slice(0, maxLeft) : left;
        const spaces = Math.max(1, this.width - l.length - r.length);
        return this.line(`${l}${' '.repeat(spaces)}${r}`);
    }

    feed(lines = 1): this {
        for (let i = 0; i < lines; i += 1) this.bytes.push(0x0a);
        return this;
    }

    qrCode(url: string, moduleSize = 5): this {
        const trimmed = url.trim();
        if (!trimmed) return this;
        const data = encodeTextBytes(trimmed, 'ascii');
        const storeLen = data.length + 3;
        const pL = storeLen & 0xff;
        const pH = (storeLen >> 8) & 0xff;
        // Modèle 2
        this.bytes.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
        // Taille du module
        this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, Math.max(3, Math.min(8, moduleSize)));
        // Niveau de correction M
        this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
        // Données
        this.bytes.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...data);
        // Impression
        this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
        this.feed(1);
        return this;
    }

    drawerPulse(pin: 0 | 1): this {
        this.bytes.push(0x1b, 0x70, pin === 1 ? 1 : 0, 0x19, 0xfa);
        return this;
    }

    cut(): this {
        this.feed(3);
        this.bytes.push(0x1d, 0x56, 0x42, 0x03); // GS V 66 3 (coupe partielle)
        return this;
    }

    build(): Uint8Array {
        return new Uint8Array(this.bytes);
    }
}

export function buildCashDrawerPulse(pin: 0 | 1 = 0): Uint8Array {
    return new Uint8Array([0x1b, 0x70, pin === 1 ? 1 : 0, 0x19, 0xfa]);
}

function fmtMoneyPlain(value: number, currency?: string): string {
    const num = Number(value || 0);
    const cur = String(currency || 'F').trim();
    const formatted = new Intl.NumberFormat(getWebLocale(), {
        minimumFractionDigits: cur === 'EUR' || cur === 'USD' ? 2 : 0,
        maximumFractionDigits: 2,
    })
        .format(num)
        .replace(/[\u00a0\u202f]/g, ' ');
    return `${formatted} ${cur === 'EUR' ? '€' : cur}`;
}

export function saleHasCashPayment(sale: any): boolean {
    if (!sale) return false;
    if (Array.isArray(sale.payments) && sale.payments.length > 0) {
        return sale.payments.some((p: any) => String(p?.method || '').toLowerCase() === 'cash' && Number(p?.amount || 0) > 0);
    }
    return String(sale.payment_method || '').toLowerCase() === 'cash';
}

function extractTaxBreakdown(sale: any): Array<{ rate: number; baseHt: number; taxAmount: number }> {
    const items = Array.isArray(sale?.items) ? sale.items : [];
    const buckets = new Map<string, { rate: number; baseHt: number; taxAmount: number }>();
    const mode = sale?.tax_mode === 'ht' ? 'ht' : 'ttc';
    for (const item of items) {
        if (item?.voided) continue;
        const rate = Number(item?.tax_rate || 0);
        const unit = Number(item?.selling_price ?? item?.price ?? item?.product?.selling_price ?? 0);
        const lineTotal = Number(item?.total ?? Number(item?.quantity || 0) * unit);
        if (lineTotal <= 0 && !Number(item?.tax_amount || 0)) continue;
        const lineTax = item?.tax_amount !== undefined && item?.tax_amount !== null
            ? Number(item.tax_amount)
            : rate > 0 ? (mode === 'ttc' ? (lineTotal * rate) / (100 + rate) : (lineTotal * rate) / 100) : 0;
        const baseHt = mode === 'ttc' ? lineTotal - lineTax : lineTotal;
        const key = String(rate);
        const prev = buckets.get(key) || { rate, baseHt: 0, taxAmount: 0 };
        prev.baseHt = Math.round((prev.baseHt + baseHt) * 100) / 100;
        prev.taxAmount = Math.round((prev.taxAmount + lineTax) * 100) / 100;
        buckets.set(key, prev);
    }
    return Array.from(buckets.values()).sort((a, b) => a.rate - b.rate);
}

export function buildReceiptEscPos(
    sale: any,
    rawConfig?: Partial<ThermalPrinterConfig> | null,
    options: ReceiptBuildOptions = {},
): Uint8Array {
    const config = normalizeThermalPrinterConfig(rawConfig);
    const b = new EscPosBuilder(config).init();
    const cur = options.currency || sale?.currency || 'F';
    const isTraining = Boolean(options.isTraining || sale?.is_training || sale?.status === 'training');

    if (options.openDrawer) {
        b.drawerPulse(config.cash_drawer_pin);
    }

    b.align('center');
    if (isTraining) {
        b.bold(true).line('*** TICKET FACTICE ***').line('MODE FORMATION - HORS COMPTA').bold(false);
        b.separator('=');
    }

    b.bold(true).size(false, true).line((options.businessName || trWeb('web_text.mon_commerce', 'Mon commerce')).toUpperCase()).size(false, false).bold(false);
    if (options.copyLabel) {
        b.bold(true).line(`[ ${options.copyLabel} ]`).bold(false);
    }

    b.feed(1);
    const dt = sale?.created_at ? new Date(sale.created_at) : new Date();
    b.line(`Date : ${dt.toLocaleString(getWebLocale())}`);
    if (sale?.offline_occurred_at) {
        b.line(`Hors ligne : ${new Date(sale.offline_occurred_at).toLocaleString(getWebLocale())}`);
    }
    const ticketId = String(sale?.sale_id || '').slice(0, 8).toUpperCase();
    if (ticketId) b.line(`Ticket : #${ticketId}`);
    const seq = options.fiscalSeq ?? sale?.fiscal_seq;
    if (seq) b.line(`N° fiscal : #${seq}`);
    if (sale?.terminal_id) b.line(`Caisse : ${sale.terminal_id}`);
    if (sale?.customer_name) b.line(`Client : ${sale.customer_name}`);

    b.separator('-').align('left');

    const items = Array.isArray(sale?.items) ? sale.items : [];
    for (const item of items) {
        if (item?.voided) continue;
        const name = String(item?.product_name || item?.product?.name || 'Article')
            + (item?.variant_name ? ` - ${item.variant_name}` : '');
        const qty = Number(item?.quantity || 0);
        const unit = Number(item?.selling_price ?? item?.price ?? item?.product?.selling_price ?? 0);
        const lineTotal = Number(item?.total ?? qty * unit);
        const unitLabel = item?.sold_unit || item?.pricing_unit || item?.unit || '';
        const qtyText = item?.sold_quantity_input != null
            ? `${item.sold_quantity_input} ${unitLabel}`.trim()
            : `${qty}`;
        b.bold(true).line(name).bold(false);
        b.pair(`  ${qtyText} x ${fmtMoneyPlain(unit, cur)}`, fmtMoneyPlain(lineTotal, cur));
    }

    b.separator('-');

    if (Number(sale?.discount_amount || 0) > 0) {
        b.pair('Sous-total', fmtMoneyPlain(Number(sale.total_amount || 0) + Number(sale.discount_amount || 0), cur));
        b.pair('Remise', `-${fmtMoneyPlain(Number(sale.discount_amount || 0), cur)}`);
    }

    if (Number(sale?.tax_total || 0) > 0) {
        const breakdown = extractTaxBreakdown(sale);
        b.pair('Total HT', fmtMoneyPlain(Number(sale.subtotal_ht || 0), cur));
        for (const row of breakdown) {
            b.pair(`TVA ${row.rate}% (HT ${fmtMoneyPlain(row.baseHt, cur)})`, fmtMoneyPlain(row.taxAmount, cur));
        }
    }

    b.bold(true).size(false, true).pair('TOTAL TTC', fmtMoneyPlain(Number(sale?.total_amount || 0), cur)).size(false, false).bold(false);

    b.separator('-').align('center');
    if (Array.isArray(sale?.payments) && sale.payments.length > 1) {
        for (const p of sale.payments) {
            b.pair(String(p?.method || '').replace('_', ' ').toUpperCase(), fmtMoneyPlain(Number(p?.amount || 0), cur));
        }
    } else {
        b.line(`Paiement : ${String(sale?.payment_method || 'cash').replace('_', ' ')}`);
    }

    const hashShort = options.fiscalHashShort || (sale?.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');
    if (hashShort) {
        b.line(`Empreinte : ${hashShort}`);
    }

    if (config.print_qr_code && options.receiptUrl && !isTraining) {
        b.feed(1).line('Recu numerique :').qrCode(options.receiptUrl, config.paper_width === 58 ? 4 : 5);
    }

    b.feed(1).line(options.footer || trWeb('web_text.merci_visite', 'Merci de votre visite !'));
    b.line('Propulse par Stockman');

    if (config.auto_cut) {
        b.cut();
    } else {
        b.feed(4);
    }
    return b.build();
}

export function buildKitchenTicketEscPos(
    order: {
        order_number?: string | number;
        table_name?: string;
        service_type?: string;
        covers?: number;
        notes?: string;
        items: Array<{ name: string; quantity: number; modifiers?: string[]; notes?: string }>;
    },
    rawConfig?: Partial<ThermalPrinterConfig> | null,
): Uint8Array {
    const config = normalizeThermalPrinterConfig(rawConfig);
    const b = new EscPosBuilder(config).init().align('center');
    b.bold(true).size(true, true).line(`COMMANDE #${order.order_number || ''}`).size(false, false).bold(false);
    if (order.table_name) b.bold(true).size(false, true).line(order.table_name).size(false, false).bold(false);
    if (order.service_type) b.line(order.service_type.toUpperCase());
    if (order.covers) b.line(`Couverts : ${order.covers}`);
    b.line(new Date().toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit' }));
    b.separator('=').align('left');

    for (const item of order.items || []) {
        b.bold(true).size(false, true).line(`${item.quantity}x ${item.name}`).size(false, false).bold(false);
        for (const mod of item.modifiers || []) {
            b.line(`   + ${mod}`);
        }
        if (item.notes) {
            b.line(`   Note : ${item.notes}`);
        }
    }
    if (order.notes) {
        b.separator('-').bold(true).line(`Note commande : ${order.notes}`).bold(false);
    }
    if (config.auto_cut) b.cut();
    else b.feed(4);
    return b.build();
}

export function buildTestTicketEscPos(
    storeName: string,
    rawConfig?: Partial<ThermalPrinterConfig> | null,
): Uint8Array {
    const config = normalizeThermalPrinterConfig(rawConfig);
    const b = new EscPosBuilder(config).init().align('center');
    b.bold(true).size(false, true).line('TEST IMPRIMANTE').size(false, false).bold(false);
    b.line(storeName || 'Stockman');
    b.separator('-').align('left');
    b.pair('Largeur papier', `${config.paper_width} mm (${config.chars_per_line} col.)`);
    b.pair('Encodage', config.encoding.toUpperCase());
    b.pair('Coupe auto', config.auto_cut ? 'Oui' : 'Non');
    b.pair('Tiroir RJ11', config.cash_drawer_enabled ? `Pin ${config.cash_drawer_pin === 1 ? '5' : '2'}` : 'Desactive');
    b.pair('Date', new Date().toLocaleString(getWebLocale()));
    b.separator('-').align('center');
    b.line('Test accents : éèêàç €');
    b.line('0123456789 ABCDEFGHIJ');
    b.line('Impression ESC/POS OK');
    if (config.auto_cut) b.cut();
    else b.feed(4);
    return b.build();
}

function escapeHtml(value: string): string {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function buildThermalReceiptHtml(
    sale: any,
    rawConfig?: Partial<ThermalPrinterConfig> | null,
    options: ReceiptBuildOptions = {},
): string {
    const config = normalizeThermalPrinterConfig(rawConfig);
    const widthMm = config.paper_width === 58 ? 58 : 80;
    const contentMm = config.paper_width === 58 ? 48 : 72;
    const cur = options.currency || sale?.currency || 'F';
    const isTraining = Boolean(options.isTraining || sale?.is_training || sale?.status === 'training');
    const taxBreakdown = Number(sale?.tax_total || 0) > 0 ? extractTaxBreakdown(sale) : [];
    const copyLabel = options.copyLabel || (Number(sale?.receipt_print_count || 0) >= 1 ? `DUPLICATA N° ${Number(sale.receipt_print_count)}` : 'ORIGINAL');
    const seq = options.fiscalSeq ?? sale?.fiscal_seq;
    const hashShort = options.fiscalHashShort || (sale?.fiscal_hash ? String(sale.fiscal_hash).slice(0, 12) : '');

    const itemsHtml = (Array.isArray(sale?.items) ? sale.items : []).map((item: any) => {
        if (item?.voided) return '';
        const unitPrice = Number(item?.selling_price ?? item?.price ?? item?.product?.selling_price ?? 0);
        const lineTotal = Number(item?.total ?? Number(item?.quantity || 0) * unitPrice);
        const name = (item?.product_name || item?.product?.name || trWeb('web_text.article_4360c2', 'Article')) + (item?.variant_name ? ` — ${item.variant_name}` : '');
        const qtyText = item?.sold_quantity_input != null
            ? `${item.sold_quantity_input} ${item.sold_unit || ''}`.trim()
            : `${item?.quantity || 0}`;
        return `
            <div class="line">
                <div class="line-main">
                    <div class="item-name">${escapeHtml(name)}</div>
                    <div class="item-meta">${escapeHtml(qtyText)} x ${escapeHtml(fmtMoneyPlain(unitPrice, cur))}</div>
                </div>
                <div class="item-total">${escapeHtml(fmtMoneyPlain(lineTotal, cur))}</div>
            </div>`;
    }).join('');

    const taxHtml = taxBreakdown.length > 0
        ? `<div class="row muted"><span>Total HT</span><span>${escapeHtml(fmtMoneyPlain(Number(sale?.subtotal_ht || 0), cur))}</span></div>`
            + taxBreakdown.map((r) => `<div class="row muted"><span>TVA ${escapeHtml(String(r.rate))} % (HT ${escapeHtml(fmtMoneyPlain(r.baseHt, cur))})</span><span>${escapeHtml(fmtMoneyPlain(r.taxAmount, cur))}</span></div>`).join('')
        : '';

    const paymentsHtml = Array.isArray(sale?.payments) && sale.payments.length > 1
        ? sale.payments.map((p: any) => `<div class="row muted"><span>${escapeHtml(String(p?.method || '').replace('_', ' ').toUpperCase())}</span><span>${escapeHtml(fmtMoneyPlain(Number(p?.amount || 0), cur))}</span></div>`).join('')
        : `<p class="center muted">Paiement : ${escapeHtml(String(sale?.payment_method || 'cash').replace('_', ' '))}</p>`;

    return `<!DOCTYPE html>
<html lang="${getWebLocale()}">
<head>
<meta charset="utf-8" />
<title>${trWeb('web_text.ticket_label', 'Ticket')} ${escapeHtml(String(sale?.sale_id || ''))}</title>
<style>
  @page { size: ${widthMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2mm; width: ${widthMm}mm; background: #fff; color: #000; font-family: 'Courier New', monospace; font-size: ${widthMm === 58 ? '10px' : '11px'}; line-height: 1.35; }
  .ticket { width: ${contentMm}mm; margin: 0 auto; }
  .center { text-align: center; }
  .muted { color: #333; font-size: ${widthMm === 58 ? '9px' : '10px'}; }
  .sep { border-top: 1px dashed #000; margin: 6px 0; }
  h1 { margin: 0 0 3px; font-size: ${widthMm === 58 ? '13px' : '15px'}; text-transform: uppercase; text-align: center; }
  .badge { display: inline-block; border: 1px solid #000; padding: 1px 6px; font-weight: bold; font-size: 9px; margin: 2px 0 4px; }
  .training { border: 2px dashed #000; padding: 4px; font-weight: bold; text-align: center; margin-bottom: 6px; }
  .line { display: flex; justify-content: space-between; gap: 4px; margin-bottom: 4px; }
  .line-main { flex: 1; min-width: 0; }
  .item-name { font-weight: bold; word-break: break-word; }
  .item-meta { font-size: 9px; color: #333; }
  .item-total { white-space: nowrap; font-weight: bold; }
  .row { display: flex; justify-content: space-between; gap: 4px; margin-bottom: 2px; }
  .total { font-size: ${widthMm === 58 ? '13px' : '15px'}; font-weight: bold; margin-top: 4px; }
  .hash { font-size: 9px; word-break: break-all; text-align: center; margin-top: 4px; }
  p { margin: 2px 0; }
</style>
</head>
<body>
<div class="ticket">
  ${isTraining ? `<div class="training">${trWeb('web_text.ticket_factice', '*** TICKET FACTICE ***')}<br/>${trWeb('web_text.mode_formation', 'MODE FORMATION')}</div>` : ''}
  <h1>${escapeHtml(options.businessName || trWeb('web_text.mon_commerce', 'Mon commerce'))}</h1>
  <div class="center"><span class="badge">${escapeHtml(copyLabel)}</span></div>
  <div class="center muted">
    <p>${escapeHtml(new Date(sale?.created_at || Date.now()).toLocaleString(getWebLocale()))}</p>
    ${sale?.offline_occurred_at ? `<p>${trWeb('web_text.hors_ligne', 'Hors ligne')} : ${escapeHtml(new Date(sale.offline_occurred_at).toLocaleString(getWebLocale()))}</p>` : ''}
    ${sale?.sale_id ? `<p>${trWeb('web_text.ticket_label', 'Ticket')} : #${escapeHtml(String(sale.sale_id).slice(0, 8).toUpperCase())}</p>` : ''}
    ${seq ? `<p>${trWeb('web_text.numero_fiscal', 'N° fiscal')} : #${escapeHtml(String(seq))}</p>` : ''}
    ${sale?.terminal_id ? `<p>${trWeb('web_text.caisse_label', 'Caisse')} : ${escapeHtml(String(sale.terminal_id))}</p>` : ''}
    ${sale?.customer_name ? `<p>${trWeb('web_text.client_label', 'Client')} : ${escapeHtml(String(sale.customer_name))}</p>` : ''}
  </div>
  <div class="sep"></div>
  ${itemsHtml}
  <div class="sep"></div>
  ${Number(sale?.discount_amount || 0) > 0 ? `<div class="row muted"><span>${trWeb('web_text.remise_label', 'Remise')}</span><span>-${escapeHtml(fmtMoneyPlain(Number(sale.discount_amount || 0), cur))}</span></div>` : ''}
  ${taxHtml}
  <div class="row total"><span>${trWeb('web_text.total_ttc', 'TOTAL TTC')}</span><span>${escapeHtml(fmtMoneyPlain(Number(sale?.total_amount || 0), cur))}</span></div>
  <div class="sep"></div>
  ${paymentsHtml}
  ${hashShort ? `<p class="hash">${trWeb('web_text.empreinte_label', 'Empreinte')} : ${escapeHtml(hashShort)}</p>` : ''}
  <div class="sep"></div>
  <p class="center">${escapeHtml(options.footer || trWeb('web_text.merci_visite', 'Merci de votre visite !'))}</p>
  <p class="center muted">${trWeb('web_text.propulse_par_stockman', 'Logiciel propulsé par Stockman')}</p>
</div>
</body>
</html>`;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b1 = bytes[i];
        const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        const triplet = (b1 << 16) | (b2 << 8) | b3;
        out += chars[(triplet >> 18) & 0x3f];
        out += chars[(triplet >> 12) & 0x3f];
        out += i + 1 < bytes.length ? chars[(triplet >> 6) & 0x3f] : '=';
        out += i + 2 < bytes.length ? chars[triplet & 0x3f] : '=';
    }
    return out;
}
