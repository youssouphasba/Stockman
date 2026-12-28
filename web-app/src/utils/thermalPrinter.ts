/**
 * Transport d'impression thermique Web (ESC/POS direct via WebUSB, WebSerial,
 * pont HTTP local ou repli impression système CSS 58/80 mm).
 */

import {
    buildCashDrawerPulse,
    buildReceiptEscPos,
    buildTestTicketEscPos,
    buildThermalReceiptHtml,
    normalizeThermalPrinterConfig,
    type ReceiptBuildOptions,
    type ThermalPrinterConfig,
} from './escpos';
import { trWeb } from '../lib/webText';

interface PairedDeviceInfo {
    name: string;
    vendorId?: number;
    productId?: number;
}

export function getWebPrinterCapabilities() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return { webusb: false, webserial: false, secureContext: false };
    }
    return {
        webusb: Boolean((navigator as any).usb?.requestDevice),
        webserial: Boolean((navigator as any).serial?.requestPort),
        secureContext: Boolean(window.isSecureContext),
    };
}

let cachedSerialPort: any = null;

export async function pairWebUsbPrinter(): Promise<PairedDeviceInfo> {
    const usb = (navigator as any)?.usb;
    if (!usb?.requestDevice) {
        throw new Error(trWeb('web_text.webusb_non_supporte_par_ce_navigateur_66418e', 'WebUSB non supporté par ce navigateur. Utilisez Google Chrome ou Microsoft Edge.'));
    }
    const device = await usb.requestDevice({ filters: [] });
    return {
        name: device.productName || device.manufacturerName || `Imprimante USB (${device.vendorId?.toString(16)})`,
        vendorId: device.vendorId,
        productId: device.productId,
    };
}

export async function getPairedWebUsbPrinter(): Promise<PairedDeviceInfo | null> {
    const usb = (navigator as any)?.usb;
    if (!usb?.getDevices) return null;
    try {
        const devices = await usb.getDevices();
        if (!Array.isArray(devices) || devices.length === 0) return null;
        // Préfère une imprimante de classe 7 (USB Printer) si disponible
        const preferred = devices.find((d: any) =>
            d.configuration?.interfaces?.some((intf: any) =>
                intf.alternates?.some((alt: any) => alt.interfaceClass === 7)
            )
        ) || devices[0];
        return {
            name: preferred.productName || preferred.manufacturerName || trWeb('web_text.imprimante_usb_associee_c4f10a', 'Imprimante USB associée'),
            vendorId: preferred.vendorId,
            productId: preferred.productId,
        };
    } catch {
        return null;
    }
}

async function sendViaWebUsb(bytes: Uint8Array): Promise<void> {
    const usb = (navigator as any)?.usb;
    if (!usb?.getDevices) {
        throw new Error(trWeb('web_text.webusb_non_disponible_sur_ce_navigateur_252bdd', 'WebUSB non disponible sur ce navigateur.'));
    }
    const devices = await usb.getDevices();
    if (!Array.isArray(devices) || devices.length === 0) {
        throw new Error(trWeb('web_text.aucune_imprimante_usb_associee_cliquez_sur_c622d3', 'Aucune imprimante USB associée. Cliquez sur « Associer mon imprimante » dans Réglages.'));
    }
    const device = devices.find((d: any) =>
        d.configuration?.interfaces?.some((intf: any) =>
            intf.alternates?.some((alt: any) => alt.interfaceClass === 7)
        )
    ) || devices[0];

    await device.open();
    try {
        if (!device.configuration) {
            await device.selectConfiguration(1);
        }
        let targetInterface = -1;
        let outEndpoint = -1;
        for (const intf of device.configuration.interfaces || []) {
            for (const alt of intf.alternates || []) {
                const ep = (alt.endpoints || []).find((e: any) => e.direction === 'out' && e.type === 'bulk');
                if (ep) {
                    targetInterface = intf.interfaceNumber;
                    outEndpoint = ep.endpointNumber;
                    if (alt.interfaceClass === 7) break;
                }
            }
            if (targetInterface >= 0 && outEndpoint >= 0) break;
        }
        if (targetInterface < 0 || outEndpoint < 0) {
            throw new Error(trWeb('web_text.impossible_de_trouver_le_canal_de_141466', 'Impossible de trouver le canal de sortie USB de cette imprimante.'));
        }
        await device.claimInterface(targetInterface);
        const chunkSize = 512;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
            const chunk = bytes.slice(offset, offset + chunkSize);
            await device.transferOut(outEndpoint, chunk);
        }
        await device.releaseInterface(targetInterface).catch(() => {});
    } finally {
        await device.close().catch(() => {});
    }
}

export async function pairWebSerialPrinter(): Promise<PairedDeviceInfo> {
    const serial = (navigator as any)?.serial;
    if (!serial?.requestPort) {
        throw new Error(trWeb('web_text.webserial_non_supporte_par_ce_navigateur_32ac5a', 'WebSerial non supporté par ce navigateur. Utilisez Google Chrome ou Microsoft Edge.'));
    }
    const port = await serial.requestPort();
    cachedSerialPort = port;
    const info = port.getInfo?.() || {};
    return {
        name: info.usbVendorId
            ? trWeb('web_text.port_serie_usb_fc4e1d', 'Port Série USB ({{v0}}:{{v1}})', { v0: (Number(info.usbVendorId).toString(16)), v1: (Number(info.usbProductId || 0).toString(16)) })
            : trWeb('web_text.port_serie_com_associe_cbf878', 'Port Série / COM associé'),
        vendorId: info.usbVendorId,
        productId: info.usbProductId,
    };
}

export async function getPairedWebSerialPrinter(): Promise<PairedDeviceInfo | null> {
    const serial = (navigator as any)?.serial;
    if (!serial?.getPorts) return null;
    try {
        const ports = await serial.getPorts();
        if (!Array.isArray(ports) || ports.length === 0) return null;
        cachedSerialPort = ports[0];
        const info = ports[0].getInfo?.() || {};
        return {
            name: info.usbVendorId
                ? trWeb('web_text.port_serie_usb_069753', 'Port Série USB ({{v0}})', { v0: (Number(info.usbVendorId).toString(16)) })
                : trWeb('web_text.port_serie_com_associe_cbf878', 'Port Série / COM associé'),
            vendorId: info.usbVendorId,
            productId: info.usbProductId,
        };
    } catch {
        return null;
    }
}

async function sendViaWebSerial(bytes: Uint8Array): Promise<void> {
    const serial = (navigator as any)?.serial;
    if (!serial?.getPorts) {
        throw new Error(trWeb('web_text.webserial_non_disponible_sur_ce_navigateur_d47b1f', 'WebSerial non disponible sur ce navigateur.'));
    }
    let port = cachedSerialPort;
    if (!port) {
        const ports = await serial.getPorts();
        port = Array.isArray(ports) && ports.length > 0 ? ports[0] : null;
    }
    if (!port) {
        throw new Error(trWeb('web_text.aucun_port_serie_associe_cliquez_sur_e8ea2c', 'Aucun port série associé. Cliquez sur « Associer mon imprimante » dans Réglages.'));
    }
    const wasOpen = Boolean(port.writable);
    if (!wasOpen) {
        await port.open({ baudRate: 9600 });
    }
    const writer = port.writable.getWriter();
    try {
        await writer.write(bytes);
    } finally {
        writer.releaseLock();
        if (!wasOpen) {
            await port.close().catch(() => {});
        }
    }
}

async function sendViaBridge(bridgeUrl: string, bytes: Uint8Array): Promise<void> {
    const url = String(bridgeUrl || '').trim();
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
        throw new Error(trWeb('web_text.renseignez_une_url_de_pont_reseau_a7de25', 'Renseignez une URL de pont réseau locale valide (http:// ou https://).'));
    }
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    if (!res.ok) {
        throw new Error(trWeb('web_text.le_pont_d_impression_a_repondu_26e780', 'Le pont d\'impression a répondu avec le code HTTP {{v0}}.', { v0: (res.status) }));
    }
}

export function printHtmlThermal(html: string, widthMm: 58 | 80): boolean {
    if (typeof window === 'undefined') return false;
    const win = window.open('', '_blank', `width=${widthMm === 58 ? 320 : 420},height=820`);
    if (!win) return false;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => {
        win.print();
    }, 150);
    return true;
}

async function dispatchEscPosWeb(bytes: Uint8Array, config: ThermalPrinterConfig): Promise<void> {
    if (config.connection_type === 'webusb') {
        await sendViaWebUsb(bytes);
        return;
    }
    if (config.connection_type === 'webserial') {
        await sendViaWebSerial(bytes);
        return;
    }
    if (config.connection_type === 'bridge') {
        await sendViaBridge(config.bridge_url, bytes);
        return;
    }
    throw new Error(trWeb('web_text.selectionnez_usb_direct_webusb_port_serie_e18b22', 'Sélectionnez USB direct (WebUSB), Port Série (WebSerial) ou Pont réseau HTTP pour envoyer des commandes ESC/POS.'));
}

export async function printReceiptThermal(
    sale: any,
    rawConfig?: Partial<ThermalPrinterConfig> | null,
    options: ReceiptBuildOptions = {},
): Promise<{ mode: 'escpos' | 'system' }> {
    const config = normalizeThermalPrinterConfig(rawConfig);
    if (
        config.enabled &&
        (config.connection_type === 'webusb' || config.connection_type === 'webserial' || config.connection_type === 'bridge')
    ) {
        const bytes = buildReceiptEscPos(sale, config, options);
        await dispatchEscPosWeb(bytes, config);
        return { mode: 'escpos' };
    }
    const html = buildThermalReceiptHtml(sale, config, options);
    const opened = printHtmlThermal(html, config.paper_width);
    if (!opened) {
        throw new Error(trWeb('web_text.autorisez_l_ouverture_des_fenetres_pop_041ad2', 'Autorisez l\'ouverture des fenêtres pop-up pour imprimer le ticket thermique.'));
    }
    return { mode: 'system' };
}

export async function openCashDrawerWeb(rawConfig?: Partial<ThermalPrinterConfig> | null): Promise<void> {
    const config = normalizeThermalPrinterConfig(rawConfig);
    if (!config.cash_drawer_enabled) {
        throw new Error(trWeb('web_text.activez_d_abord_le_tiroir_caisse_78ecf2', 'Activez d\'abord le tiroir-caisse dans Réglages → Boutique → Matériel de caisse.'));
    }
    const pulse = buildCashDrawerPulse(config.cash_drawer_pin);
    await dispatchEscPosWeb(pulse, config);
}

export async function printTestTicketWeb(
    storeName: string,
    rawConfig?: Partial<ThermalPrinterConfig> | null,
): Promise<{ mode: 'escpos' | 'system' }> {
    const config = normalizeThermalPrinterConfig(rawConfig);
    if (
        config.connection_type === 'webusb' ||
        config.connection_type === 'webserial' ||
        config.connection_type === 'bridge'
    ) {
        const bytes = buildTestTicketEscPos(storeName, config);
        await dispatchEscPosWeb(bytes, config);
        return { mode: 'escpos' };
    }
    const html = buildThermalReceiptHtml(
        {
            sale_id: 'TEST',
            created_at: new Date().toISOString(),
            payment_method: 'test',
            total_amount: 0,
            items: [{ product_name: `Test accents : éèêàç € (${config.paper_width} mm)`, quantity: 1, selling_price: 0, total: 0 }],
        },
        config,
        { businessName: storeName, copyLabel: 'TICKET DE TEST', footer: 'Impression thermique opérationnelle' },
    );
    const opened = printHtmlThermal(html, config.paper_width);
    if (!opened) {
        throw new Error(trWeb('web_text.autorisez_l_ouverture_des_fenetres_pop_786c4b', 'Autorisez l\'ouverture des fenêtres pop-up pour imprimer le ticket de test.'));
    }
    return { mode: 'system' };
}
