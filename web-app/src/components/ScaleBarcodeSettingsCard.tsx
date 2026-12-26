'use client';

import React, { useMemo, useState } from 'react';
import { Scale, Save, ChevronDown, CheckCircle2, AlertTriangle, ScanBarcode } from 'lucide-react';
import { settings as settingsApi } from '../services/api';
import {
    buildScalePresetEurope,
    buildScalePresetPlu4,
    buildScalePresetUemoa,
    isZeroDecimalCurrency,
    normalizeScaleBarcodeConfig,
    parseScaleBarcode,
    validateEan13CheckDigit,
    type ScaleBarcodeConfig,
    type ScaleBarcodeMode,
    type ScaleBarcodeUnit,
} from '../utils/scaleBarcode';

export default function ScaleBarcodeSettingsCard({
    initialConfig,
    currency,
    onSaved,
    onFeedback,
}: {
    initialConfig?: Partial<ScaleBarcodeConfig> | null;
    currency?: string | null;
    onSaved: (updated: any) => void;
    onFeedback: (tone: 'success' | 'error', message: string) => void;
}) {
    const [config, setConfig] = useState<ScaleBarcodeConfig>(() =>
        normalizeScaleBarcodeConfig(initialConfig, currency)
    );
    const [showRules, setShowRules] = useState(false);
    const [saving, setSaving] = useState(false);
    const [testCode, setTestCode] = useState('');

    const currencyCode = String(currency || '').trim().toUpperCase();
    const zeroDec = isZeroDecimalCurrency(currencyCode);

    const presetButtons = useMemo(() => {
        if (zeroDec) {
            return [
                { id: 'uemoa' as const, label: `${currencyCode || 'FCFA'} · 0 déc. (Recommandé)`, recommended: true },
                { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
                { id: 'europe' as const, label: '2 décimales (EUR / USD)', recommended: false },
            ];
        }
        if (currencyCode === 'EUR') {
            return [
                { id: 'europe' as const, label: 'Europe / EUR · 2 déc. (Recommandé)', recommended: true },
                { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
                { id: 'uemoa' as const, label: '0 décimale (FCFA)', recommended: false },
            ];
        }
        return [
            { id: 'europe' as const, label: `Standard ${currencyCode || ''} · 2 déc. (Recommandé)`.replace(/\s+/g, ' '), recommended: true },
            { id: 'plu4' as const, label: 'PLU 4 chiffres', recommended: false },
            { id: 'uemoa' as const, label: '0 décimale', recommended: false },
        ];
    }, [currencyCode, zeroDec]);

    const applyPreset = (preset: 'europe' | 'uemoa' | 'plu4') => {
        if (preset === 'europe') setConfig(buildScalePresetEurope());
        else if (preset === 'uemoa') setConfig(buildScalePresetUemoa());
        else setConfig(buildScalePresetPlu4(currency));
    };

    const updateRule = (prefix: string, patch: Record<string, any>) => {
        setConfig((prev) => ({
            ...prev,
            presets: prev.presets.map((rule) => {
                if (rule.prefix !== prefix) return rule;
                const next = { ...rule, ...patch };
                if (patch.mode === 'price') {
                    next.unit = 'currency';
                } else if (patch.mode === 'weight' && next.unit === 'currency') {
                    next.unit = 'kg';
                    next.decimals = 3;
                }
                if (patch.plu_digits === 4) {
                    next.has_value_check_digit = true;
                    next.value_digits = 5;
                } else if (patch.plu_digits === 5) {
                    next.has_value_check_digit = false;
                    next.value_digits = 5;
                }
                return next;
            }),
        }));
    };

    const testResult = useMemo(() => {
        const clean = testCode.replace(/\s+/g, '');
        if (!clean) return null;
        if (!/^\d{13}$/.test(clean)) {
            return { ok: false, message: 'Saisissez ou scannez un code-barres de 13 chiffres.' };
        }
        const checkValid = validateEan13CheckDigit(clean);
        const parsed = parseScaleBarcode(clean, config, currency);
        if (!parsed) {
            return {
                ok: false,
                message: !checkValid && config.verify_check_digit
                    ? 'Clé de contrôle EAN-13 invalide pour ce code.'
                    : !config.enabled
                        ? 'Le décodage des balances est désactivé.'
                        : `Préfixe « ${clean.slice(0, 2)} » non reconnu ou désactivé (attendu : 20 à 29).`,
            };
        }
        return {
            ok: true,
            checkValid,
            parsed,
        };
    }, [config, currency, testCode]);

    const handleSave = async () => {
        setSaving(true);
        try {
            const updated = await settingsApi.update({ scale_barcode_config: config });
            onSaved(updated);
            onFeedback('success', 'Réglages des balances poids-prix enregistrés.');
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'enregistrer les réglages de balance.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
                        <Scale size={20} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-white">Balances poids-prix (EAN-13 préfixes 20–29)</p>
                        <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
                            Décode automatiquement le poids ou le prix imprimé par votre balance sur les étiquettes EAN-13
                            commençant par 20 à 29, sans ouvrir la saisie manuelle en caisse.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${config.enabled ? 'bg-teal-500' : 'bg-white/10'}`}
                    aria-label="Activer le décodage des codes-barres balances"
                >
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${config.enabled ? 'left-6' : 'left-1'}`} />
                </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">Préréglages :</span>
                {presetButtons.map((btn) => (
                    <button
                        key={btn.id}
                        type="button"
                        onClick={() => applyPreset(btn.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                            btn.recommended
                                ? 'border-teal-400/40 bg-teal-500/10 text-teal-200 hover:bg-teal-500/20'
                                : 'border-white/10 bg-white/5 text-slate-200 hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-white'
                        }`}
                    >
                        {btn.label}
                    </button>
                ))}

                <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
                    <input
                        type="checkbox"
                        checked={config.verify_check_digit}
                        onChange={(e) => setConfig((prev) => ({ ...prev, verify_check_digit: e.target.checked }))}
                        className="rounded border-white/20 bg-slate-900 text-teal-400 focus:ring-teal-500"
                    />
                    Vérifier la clé EAN-13
                </label>
            </div>

            <div className="mt-5 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                <label className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-slate-300">
                    <ScanBarcode size={14} className="text-teal-300" />
                    Testeur d&apos;étiquette balance en direct
                </label>
                <input
                    type="text"
                    inputMode="numeric"
                    value={testCode}
                    onChange={(e) => setTestCode(e.target.value)}
                    placeholder="Scannez ou collez ici une vraie étiquette de votre balance (13 chiffres)…"
                    className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
                />
                {testResult && (
                    <div
                        className={`mt-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                            testResult.ok
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                                : 'border-amber-500/30 bg-amber-500/10 text-amber-100'
                        }`}
                    >
                        {testResult.ok && testResult.parsed ? (
                            <>
                                <CheckCircle2 size={15} className="text-emerald-300 shrink-0" />
                                <span className="font-bold">Étiquette valide</span>
                                <span className="text-slate-400">·</span>
                                <span>Préfixe <strong>{testResult.parsed.prefix}</strong></span>
                                <span className="text-slate-400">·</span>
                                <span>PLU <strong>{testResult.parsed.plu}</strong> (court : {testResult.parsed.plu_normalized})</span>
                                <span className="text-slate-400">·</span>
                                <span>
                                    {testResult.parsed.mode === 'weight'
                                        ? `Poids : ${testResult.parsed.value} ${testResult.parsed.unit}`
                                        : `Prix : ${testResult.parsed.value.toLocaleString('fr-FR')} ${currency || ''}`}
                                </span>
                            </>
                        ) : (
                            <>
                                <AlertTriangle size={15} className="text-amber-300 shrink-0" />
                                <span>{testResult.message}</span>
                            </>
                        )}
                    </div>
                )}
            </div>

            <div className="mt-4">
                <button
                    type="button"
                    onClick={() => setShowRules((v) => !v)}
                    className="inline-flex items-center gap-2 text-xs font-bold text-slate-300 transition hover:text-white"
                >
                    Règles par préfixe (20 à 29)
                    <ChevronDown size={14} className={`transition-transform ${showRules ? 'rotate-180' : ''}`} />
                </button>
                {showRules && (
                    <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
                        <table className="w-full min-w-[540px] text-left text-xs">
                            <thead className="bg-white/5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                <tr>
                                    <th className="px-3 py-2.5">Préfixe</th>
                                    <th className="px-3 py-2.5">Type</th>
                                    <th className="px-3 py-2.5">PLU</th>
                                    <th className="px-3 py-2.5">Unité</th>
                                    <th className="px-3 py-2.5">Décimales</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                                {config.presets.map((rule) => (
                                    <tr key={rule.prefix} className="hover:bg-white/[0.02]">
                                        <td className="px-3 py-2 font-mono font-bold text-white">{rule.prefix}</td>
                                        <td className="px-3 py-2">
                                            <select
                                                value={rule.mode}
                                                onChange={(e) => updateRule(rule.prefix, { mode: e.target.value as ScaleBarcodeMode })}
                                                className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                                            >
                                                <option value="weight">Poids</option>
                                                <option value="price">Prix</option>
                                                <option value="disabled">Ignoré</option>
                                            </select>
                                        </td>
                                        <td className="px-3 py-2">
                                            <select
                                                value={rule.plu_digits}
                                                onChange={(e) => updateRule(rule.prefix, { plu_digits: Number(e.target.value) as 4 | 5 })}
                                                className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                                            >
                                                <option value={5}>5 chiffres</option>
                                                <option value={4}>4 chiffres (+ clé)</option>
                                            </select>
                                        </td>
                                        <td className="px-3 py-2">
                                            {rule.mode === 'weight' ? (
                                                <select
                                                    value={rule.unit}
                                                    onChange={(e) => updateRule(rule.prefix, { unit: e.target.value as ScaleBarcodeUnit })}
                                                    className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                                                >
                                                    <option value="kg">kg</option>
                                                    <option value="g">g</option>
                                                </select>
                                            ) : rule.mode === 'price' ? (
                                                <span className="text-slate-400">{currency || 'Devise'}</span>
                                            ) : (
                                                <span className="text-slate-600">—</span>
                                            )}
                                        </td>
                                        <td className="px-3 py-2">
                                            <select
                                                value={rule.decimals}
                                                onChange={(e) => updateRule(rule.prefix, { decimals: Number(e.target.value) as 0 | 1 | 2 | 3 })}
                                                className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                                            >
                                                <option value={0}>0</option>
                                                <option value={1}>1</option>
                                                <option value={2}>2</option>
                                                <option value={3}>3</option>
                                            </select>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <div>
                    <p className="text-xs font-bold text-white">Mode douchette USB / Bluetooth actif par défaut en caisse</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                        Active automatiquement le champ de scan continu dès l&apos;ouverture de la caisse.
                    </p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(config.default_scanner_gun)}
                    aria-label="Activer le mode douchette par défaut en caisse"
                    onClick={() => setConfig((prev) => ({ ...prev, default_scanner_gun: !prev.default_scanner_gun }))}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${config.default_scanner_gun ? 'bg-teal-500' : 'bg-white/10'}`}
                >
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${config.default_scanner_gun ? 'left-6' : 'left-1'}`} />
                </button>
            </div>

            <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="btn-primary mt-5 inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
            >
                <Save size={18} />
                {saving ? 'Enregistrement…' : 'Enregistrer les règles de balance'}
            </button>
        </div>
    );
}
