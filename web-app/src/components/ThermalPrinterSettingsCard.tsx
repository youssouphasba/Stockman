'use client';

import React, { useEffect, useState } from 'react';
import { Printer, Save, Usb, CheckCircle2, AlertTriangle, Box, FileText } from 'lucide-react';
import { fiscal as fiscalApi, settings as settingsApi } from '../services/api';
import {
    normalizeThermalPrinterConfig,
    type ThermalConnectionType,
    type ThermalEncoding,
    type ThermalPrinterConfig,
} from '../utils/escpos';
import {
    getPairedWebSerialPrinter,
    getPairedWebUsbPrinter,
    getWebPrinterCapabilities,
    openCashDrawerWeb,
    pairWebSerialPrinter,
    pairWebUsbPrinter,
    printTestTicketWeb,
} from '../utils/thermalPrinter';

export default function ThermalPrinterSettingsCard({
    initialConfig,
    storeName,
    onSaved,
    onFeedback,
}: {
    initialConfig?: Partial<ThermalPrinterConfig> | null;
    storeName?: string;
    onSaved: (updated: any) => void;
    onFeedback: (tone: 'success' | 'error', message: string) => void;
}) {
    const [config, setConfig] = useState<ThermalPrinterConfig>(() =>
        normalizeThermalPrinterConfig(initialConfig),
    );
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState<'print' | 'drawer' | null>(null);
    const [pairedName, setPairedName] = useState<string>('');
    const [caps, setCaps] = useState({ webusb: false, webserial: false, secureContext: false });

    useEffect(() => {
        setCaps(getWebPrinterCapabilities());
    }, []);

    useEffect(() => {
        let cancelled = false;
        if (config.connection_type === 'webusb') {
            void getPairedWebUsbPrinter().then((d) => {
                if (!cancelled) setPairedName(d?.name || '');
            });
        } else if (config.connection_type === 'webserial') {
            void getPairedWebSerialPrinter().then((d) => {
                if (!cancelled) setPairedName(d?.name || '');
            });
        } else {
            setPairedName('');
        }
        return () => { cancelled = true; };
    }, [config.connection_type]);

    const handlePair = async () => {
        try {
            const dev = config.connection_type === 'webserial'
                ? await pairWebSerialPrinter()
                : await pairWebUsbPrinter();
            setPairedName(dev.name);
            onFeedback('success', `Imprimante associée : ${dev.name}`);
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'associer l'imprimante.");
        }
    };

    const handleTestPrint = async () => {
        setTesting('print');
        try {
            const res = await printTestTicketWeb(storeName || 'Mon commerce', config);
            onFeedback(
                'success',
                res.mode === 'escpos'
                    ? 'Ticket de test ESC/POS envoyé à l’imprimante.'
                    : 'Aperçu de test thermique ouvert (format exact du rouleau).',
            );
        } catch (err: any) {
            onFeedback('error', err?.message || "Échec de l'impression de test.");
        } finally {
            setTesting(null);
        }
    };

    const handleTestDrawer = async () => {
        setTesting('drawer');
        try {
            await openCashDrawerWeb(config);
            await fiscalApi.logCashDrawerOpen('test').catch(() => {});
            onFeedback('success', 'Impulsion envoyée au tiroir-caisse RJ11 (journalisée dans le JET).');
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'ouvrir le tiroir-caisse.");
        } finally {
            setTesting(null);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const updated = await settingsApi.update({ thermal_printer_config: config });
            onSaved(updated);
            onFeedback('success', "Réglages d'imprimante thermique et tiroir-caisse enregistrés.");
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'enregistrer ces réglages.");
        } finally {
            setSaving(false);
        }
    };

    const connections: Array<{ id: ThermalConnectionType; label: string; hint: string }> = [
        { id: 'system', label: 'Système 58/80 mm', hint: 'Pilote Windows/macOS' },
        { id: 'webusb', label: 'USB direct (WebUSB)', hint: 'Chrome / Edge' },
        { id: 'webserial', label: 'Port Série / COM', hint: 'Chrome / Edge' },
        { id: 'bridge', label: 'Pont réseau HTTP', hint: 'LAN / Wi-Fi local' },
    ];

    const needsEscPosLink = config.connection_type === 'webusb' || config.connection_type === 'webserial' || config.connection_type === 'bridge';

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                        <Printer size={20} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-white">Imprimante thermique ESC/POS &amp; tiroir-caisse</p>
                        <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
                            Imprimez des tickets nets en 58 mm ou 80 mm (Epson, Bixolon, Xprinter, Rongta, Munbyn…)
                            et ouvrez le tiroir-caisse RJ11 automatiquement ou à la demande.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${config.enabled ? 'bg-sky-500' : 'bg-white/10'}`}
                    aria-label="Activer l'imprimante thermique"
                >
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${config.enabled ? 'left-6' : 'left-1'}`} />
                </button>
            </div>

            {/* Largeur papier & Encodage */}
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                    <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Largeur du rouleau</p>
                    <div className="grid grid-cols-2 gap-2">
                        {([58, 80] as const).map((width) => (
                            <button
                                key={width}
                                type="button"
                                onClick={() => setConfig((prev) => ({ ...prev, paper_width: width, chars_per_line: width === 58 ? 32 : 48 }))}
                                className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                                    config.paper_width === width
                                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                                        : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                                }`}
                            >
                                {width} mm ({width === 58 ? '32 col.' : '48 col.'})
                            </button>
                        ))}
                    </div>
                </div>
                <div>
                    <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Encodage caractères</p>
                    <div className="grid grid-cols-3 gap-2">
                        {([
                            { id: 'cp1252', label: 'CP1252 (€)' },
                            { id: 'cp858', label: 'CP858' },
                            { id: 'ascii', label: 'ASCII' },
                        ] as Array<{ id: ThermalEncoding; label: string }>).map((enc) => (
                            <button
                                key={enc.id}
                                type="button"
                                onClick={() => setConfig((prev) => ({ ...prev, encoding: enc.id }))}
                                className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                                    config.encoding === enc.id
                                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                                        : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                                }`}
                            >
                                {enc.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Type de connexion */}
            <div className="mt-5">
                <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Mode de connexion</p>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {connections.map((conn) => (
                        <button
                            key={conn.id}
                            type="button"
                            onClick={() => setConfig((prev) => ({ ...prev, connection_type: conn.id }))}
                            className={`rounded-xl border p-3 text-left transition ${
                                config.connection_type === conn.id
                                    ? 'border-sky-400/50 bg-sky-500/15 text-white'
                                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/5'
                            }`}
                        >
                            <p className="text-xs font-black">{conn.label}</p>
                            <p className="mt-0.5 text-[10px] text-slate-400">{conn.hint}</p>
                        </button>
                    ))}
                </div>
            </div>

            {/* Bloc d'association WebUSB / WebSerial */}
            {(config.connection_type === 'webusb' || config.connection_type === 'webserial') && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                    {(config.connection_type === 'webusb' && !caps.webusb) || (config.connection_type === 'webserial' && !caps.webserial) ? (
                        <p className="flex items-start gap-2 text-xs text-amber-200">
                            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-300" />
                            <span>
                                Ce navigateur ne prend pas en charge {config.connection_type === 'webusb' ? 'WebUSB' : 'WebSerial'}.
                                Ouvrez Stockman dans <strong>Google Chrome</strong> ou <strong>Microsoft Edge</strong> (en HTTPS), ou choisissez « Système 58/80 mm ».
                            </span>
                        </p>
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-xs">
                                {pairedName ? (
                                    <>
                                        <CheckCircle2 size={15} className="text-emerald-300" />
                                        <span className="font-bold text-emerald-200">Associée : {pairedName}</span>
                                    </>
                                ) : (
                                    <span className="text-slate-400">Aucune imprimante associée sur ce poste.</span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => void handlePair()}
                                className="inline-flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-black text-sky-200 transition hover:bg-sky-500/25"
                            >
                                <Usb size={14} />
                                {pairedName ? 'Changer d’imprimante' : 'Associer mon imprimante'}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* URL du pont HTTP local */}
            {config.connection_type === 'bridge' && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                    <label className="block text-[11px] font-black uppercase tracking-wider text-slate-300">
                        URL du pont d&apos;impression local (POST binaire ESC/POS)
                    </label>
                    <input
                        type="url"
                        value={config.bridge_url}
                        onChange={(e) => setConfig((prev) => ({ ...prev, bridge_url: e.target.value }))}
                        placeholder="http://adresse-locale:port/print"
                        className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                </div>
            )}

            {/* Options ticket & tiroir-caisse */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                    { key: 'auto_print_receipt' as const, label: 'Imprimer automatiquement après vente' },
                    { key: 'auto_cut' as const, label: 'Coupe papier automatique' },
                    { key: 'print_qr_code' as const, label: 'QR code du reçu numérique' },
                    { key: 'cash_drawer_enabled' as const, label: 'Tiroir-caisse RJ11 activé' },
                    { key: 'cash_drawer_auto_open' as const, label: 'Ouvrir auto. sur espèces' },
                ].map((opt) => (
                    <label
                        key={opt.key}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs font-semibold text-slate-200"
                    >
                        <span>{opt.label}</span>
                        <input
                            type="checkbox"
                            checked={Boolean(config[opt.key])}
                            onChange={(e) => setConfig((prev) => ({ ...prev, [opt.key]: e.target.checked }))}
                            className="rounded border-white/20 bg-slate-900 text-sky-400 focus:ring-sky-500"
                        />
                    </label>
                ))}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-slate-200">Broche tiroir</span>
                    <div className="flex gap-1">
                        {([0, 1] as const).map((pin) => (
                            <button
                                key={pin}
                                type="button"
                                onClick={() => setConfig((prev) => ({ ...prev, cash_drawer_pin: pin }))}
                                className={`rounded-lg px-2 py-1 text-[11px] font-black ${
                                    config.cash_drawer_pin === pin
                                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                                        : 'bg-white/5 text-slate-400 border border-white/10'
                                }`}
                            >
                                Pin {pin === 0 ? '2' : '5'}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                >
                    <Save size={18} />
                    {saving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
                <button
                    type="button"
                    onClick={() => void handleTestPrint()}
                    disabled={testing !== null}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                    <FileText size={15} />
                    {testing === 'print' ? 'Envoi…' : 'Ticket de test'}
                </button>
                {config.cash_drawer_enabled && (
                    <button
                        type="button"
                        onClick={() => void handleTestDrawer()}
                        disabled={testing !== null || !needsEscPosLink}
                        title={!needsEscPosLink ? 'Sélectionnez WebUSB, WebSerial ou Pont HTTP pour envoyer l’impulsion tiroir.' : undefined}
                        className="inline-flex items-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                    >
                        <Box size={15} />
                        {testing === 'drawer' ? 'Ouverture…' : 'Tester le tiroir-caisse'}
                    </button>
                )}
            </div>
        </div>
    );
}
