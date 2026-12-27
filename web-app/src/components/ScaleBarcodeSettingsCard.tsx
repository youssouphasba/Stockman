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
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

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
    useTranslation();
    const [savedSnapshot, setSavedSnapshot] = useState<ScaleBarcodeConfig>(() =>
        normalizeScaleBarcodeConfig(initialConfig, currency)
    );
    const [config, setConfig] = useState<ScaleBarcodeConfig>(() =>
        normalizeScaleBarcodeConfig(initialConfig, currency)
    );
    const [showRules, setShowRules] = useState(false);
    const [saving, setSaving] = useState(false);
    const [savingReader, setSavingReader] = useState(false);
    const [testCode, setTestCode] = useState('');

    const isScaleDirty =
        config.enabled !== savedSnapshot.enabled ||
        config.verify_check_digit !== savedSnapshot.verify_check_digit ||
        JSON.stringify(config.presets) !== JSON.stringify(savedSnapshot.presets);

    const currencyCode = String(currency || '').trim().toUpperCase();
    const zeroDec = isZeroDecimalCurrency(currencyCode);

    const presetButtons = useMemo(() => {
        if (zeroDec) {
            return [
                { id: 'uemoa' as const, label: trWeb('web_text.sans_centimes_recommande_c025f0', '{{v0}} sans centimes (Recommandé)', { v0: (currencyCode || 'FCFA') }), recommended: true },
                { id: 'plu4' as const, label: trWeb('web_text.code_article_a_4_chiffres_f01636', 'Code article à 4 chiffres'), recommended: false },
                { id: 'europe' as const, label: trWeb('web_text.format_2_decimales_eur_usd_bc71c4', 'Format 2 décimales (EUR / USD)'), recommended: false },
            ];
        }
        if (currencyCode === 'EUR') {
            return [
                { id: 'europe' as const, label: trWeb('web_text.france_europe_eur_recommande_7fff67', 'France / Europe — EUR (Recommandé)'), recommended: true },
                { id: 'plu4' as const, label: trWeb('web_text.code_article_a_4_chiffres_f01636', 'Code article à 4 chiffres'), recommended: false },
                { id: 'uemoa' as const, label: trWeb('web_text.sans_centimes_fcfa_746392', 'Sans centimes (FCFA)'), recommended: false },
            ];
        }
        return [
            { id: 'europe' as const, label: `Standard ${currencyCode || ''} — 2 décimales (Recommandé)`.replace(/\s+/g, ' '), recommended: true },
            { id: 'plu4' as const, label: trWeb('web_text.code_article_a_4_chiffres_f01636', 'Code article à 4 chiffres'), recommended: false },
            { id: 'uemoa' as const, label: trWeb('web_text.sans_centimes_28ffb6', 'Sans centimes'), recommended: false },
        ];
    }, [currencyCode, zeroDec]);

    const applyPreset = (preset: 'europe' | 'uemoa' | 'plu4') => {
        const nextPreset =
            preset === 'europe'
                ? buildScalePresetEurope()
                : preset === 'uemoa'
                    ? buildScalePresetUemoa()
                    : buildScalePresetPlu4(currency);
        setConfig((prev) => ({
            ...nextPreset,
            enabled: prev.enabled,
            default_scanner_gun: prev.default_scanner_gun,
        }));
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
            return { ok: false, message: trWeb('web_text.saisissez_ou_scannez_les_13_chiffres_b5171c', 'Saisissez ou scannez les 13 chiffres imprimés sur l\'étiquette.') };
        }
        const checkValid = validateEan13CheckDigit(clean);
        const parsed = parseScaleBarcode(clean, config, currency);
        if (!parsed) {
            return {
                ok: false,
                message: !checkValid && config.verify_check_digit
                    ? trWeb('web_text.ce_code_ne_semble_pas_valide_b6580a', 'Ce code ne semble pas valide (vérifiez les 13 chiffres de l\'étiquette).')
                    : !config.enabled
                        ? trWeb('web_text.la_lecture_des_etiquettes_de_balance_484d61', 'La lecture des étiquettes de balance est désactivée.')
                        : trWeb('web_text.le_debut_n_est_pas_reconnu_a69736', 'Le début « {{v0}} » n\'est pas reconnu comme une étiquette de balance (attendu : 20 à 29).', { v0: (clean.slice(0, 2)) }),
            };
        }
        return {
            ok: true,
            checkValid,
            parsed,
        };
    }, [config, currency, testCode]);

    const handleToggleReaderDefault = async () => {
        if (savingReader) return;
        const prevValue = Boolean(config.default_scanner_gun);
        const nextValue = !prevValue;
        setConfig((prev) => ({ ...prev, default_scanner_gun: nextValue }));
        setSavingReader(true);
        try {
            const payload: ScaleBarcodeConfig = { ...savedSnapshot, default_scanner_gun: nextValue };
            const updated = await settingsApi.update({ scale_barcode_config: payload });
            setSavedSnapshot(normalizeScaleBarcodeConfig(payload, currency));
            onSaved(updated);
            onFeedback(
                'success',
                nextValue
                    ? 'Mode lecteur par défaut activé en caisse.'
                    : 'Mode lecteur par défaut désactivé.',
            );
        } catch (err: any) {
            setConfig((prev) => ({ ...prev, default_scanner_gun: prevValue }));
            onFeedback('error', err?.message || "Impossible d'enregistrer le mode lecteur.");
        } finally {
            setSavingReader(false);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const updated = await settingsApi.update({ scale_barcode_config: config });
            setSavedSnapshot(normalizeScaleBarcodeConfig(config, currency));
            onSaved(updated);
            onFeedback('success', 'Réglages des balances enregistrés.');
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'enregistrer les réglages de balance.");
        } finally {
            setSaving(false);
        }
    };

    const readerActive = Boolean(config.default_scanner_gun);

    return (
        <div className="space-y-4">
            {/* Carte 1 : Lecteur de codes-barres externe */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
                            <ScanBarcode size={20} />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-black text-white">{trWeb('web_text.lecteur_de_codes_barres_usb_bluetooth_324784', 'Lecteur de codes-barres (USB / Bluetooth)')}</p>
                                <span
                                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                        readerActive
                                            ? 'border-teal-500/30 bg-teal-500/15 text-teal-200'
                                            : 'border-white/10 bg-white/5 text-slate-400'
                                    }`}
                                >
                                    {readerActive ? trWeb('web_text.actif_par_defaut_e6d235', 'Actif par défaut') : 'Manuel'}
                                </span>
                            </div>
                            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
                                {trWeb('web_text.active_automatiquement_la_capture_continue_en_6d76e0', 'Active automatiquement la capture continue en caisse dès l\'ouverture, sans avoir à cliquer dans la barre de recherche.')} </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={readerActive}
                        aria-label={trWeb('web_text.activer_le_mode_lecteur_par_defaut_005cf9', 'Activer le mode lecteur par défaut en caisse')}
                        disabled={savingReader}
                        onClick={() => void handleToggleReaderDefault()}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${readerActive ? 'bg-teal-500' : 'bg-white/10'}`}
                    >
                        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${readerActive ? 'left-6' : 'left-1'}`} />
                    </button>
                </div>
            </div>

            {/* Carte 2 : Balances poids-prix */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
                            <Scale size={20} />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-black text-white">Balances poids-prix</p>
                                <span
                                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                        config.enabled
                                            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200'
                                            : 'border-white/10 bg-white/5 text-slate-400'
                                    }`}
                                >
                                    {config.enabled ? trWeb('web_text.active_a733b8', 'Active') : trWeb('web_text.desactivee_74cc3b', 'Désactivée')}
                                </span>
                            </div>
                            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
                                {trWeb('web_text.lit_automatiquement_le_poids_ou_le_e4e7fc', 'Lit automatiquement le poids ou le prix imprimé par votre balance (boucherie, primeur, épicerie en vrac) sans saisie manuelle.')} </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={config.enabled}
                        onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${config.enabled ? 'bg-teal-500' : 'bg-white/10'}`}
                        aria-label={trWeb('web_text.activer_la_lecture_des_etiquettes_de_d0bf5e', 'Activer la lecture des étiquettes de balance')}
                    >
                        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${config.enabled ? 'left-6' : 'left-1'}`} />
                    </button>
                </div>

                {!config.enabled ? (
                    isScaleDirty ? (
                        <div className="mt-4">
                            <button
                                type="button"
                                onClick={() => void handleSave()}
                                disabled={saving}
                                className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                            >
                                <Save size={18} />
                                {saving ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}
                            </button>
                        </div>
                    ) : null
                ) : (
                    <>
                        <div className="mt-5">
                            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">{trWeb('web_text.format_de_votre_balance_1968c3', 'Format de votre balance')}</p>
                            <div className="flex flex-wrap items-center gap-2">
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
                            </div>
                        </div>

                        <div className="mt-5 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                            <label className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-slate-300">
                                <ScanBarcode size={14} className="text-teal-300" />
                                {trWeb('web_text.tester_une_etiquette_de_balance_86eb25', 'Tester une étiquette de balance')} </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                value={testCode}
                                onChange={(e) => setTestCode(e.target.value)}
                                placeholder={trWeb('web_text.scannez_ou_saisissez_les_13_chiffres_5a4c10', 'Scannez ou saisissez les 13 chiffres d\'une étiquette…')}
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
                                            <span className="font-bold">{trWeb('web_text.etiquette_reconnue_0b12a2', 'Étiquette reconnue')}</span>
                                            <span className="text-slate-400">·</span>
                                            <span>Code produit <strong>{testResult.parsed.plu}</strong></span>
                                            <span className="text-slate-400">·</span>
                                            <span>
                                                {testResult.parsed.mode === 'weight'
                                                    ? `Poids : ${testResult.parsed.value} ${testResult.parsed.unit}`
                                                    : `Prix : ${testResult.parsed.value.toLocaleString(getWebLocale())} ${currency || ''}`}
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

                        {/* Options avancées (repliables) */}
                        <div className="mt-4 border-t border-white/10 pt-4">
                            <button
                                type="button"
                                onClick={() => setShowRules((v) => !v)}
                                className="inline-flex items-center gap-2 text-xs font-bold text-slate-300 transition hover:text-white"
                            >
                                {trWeb('web_text.options_avancees_prefixes_20_a_29_b039b9', 'Options avancées (préfixes 20 à 29)')} <ChevronDown size={14} className={`transition-transform ${showRules ? 'rotate-180' : ''}`} />
                            </button>
                            {showRules && (
                                <div className="mt-3 space-y-3">
                                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
                                        <input
                                            type="checkbox"
                                            checked={config.verify_check_digit}
                                            onChange={(e) => setConfig((prev) => ({ ...prev, verify_check_digit: e.target.checked }))}
                                            className="rounded border-white/20 bg-slate-900 text-teal-400 focus:ring-teal-500"
                                        />
                                        {trWeb('web_text.verifier_la_cle_de_controle_ean_ed9830', 'Vérifier la clé de contrôle (EAN-13)')} </label>
                                    <div className="overflow-x-auto rounded-2xl border border-white/10">
                                        <table className="w-full min-w-[540px] text-left text-xs">
                                            <thead className="bg-white/5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                                <tr>
                                                    <th className="px-3 py-2.5">{trWeb('web_text.prefixe_2fe0a6', 'Préfixe')}</th>
                                                    <th className="px-3 py-2.5">{trWeb('web_text.type_3deb74', 'Type')}</th>
                                                    <th className="px-3 py-2.5">Code article (PLU)</th>
                                                    <th className="px-3 py-2.5">{trWeb('web_text.unite_388fd9', 'Unité')}</th>
                                                    <th className="px-3 py-2.5">{trWeb('web_text.decimales_ac27f7', 'Décimales')}</th>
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
                                                                <option value="weight">{trWeb('web_text.poids_2cc4c1', 'Poids')}</option>
                                                                <option value="price">{trWeb('web_text.prix_2d5edd', 'Prix')}</option>
                                                                <option value="disabled">{trWeb('web_text.ignore_2af074', 'Ignoré')}</option>
                                                            </select>
                                                        </td>
                                                        <td className="px-3 py-2">
                                                            <select
                                                                value={rule.plu_digits}
                                                                onChange={(e) => updateRule(rule.prefix, { plu_digits: Number(e.target.value) as 4 | 5 })}
                                                                className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                                                            >
                                                                <option value={5}>5 chiffres</option>
                                                                <option value={4}>{trWeb('web_text.4_chiffres_cle_60335f', '4 chiffres (+ clé)')}</option>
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
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={() => void handleSave()}
                            disabled={saving}
                            className="btn-primary mt-5 inline-flex items-center gap-2 rounded-2xl px-6 py-3 disabled:opacity-50"
                        >
                            <Save size={18} />
                            {saving ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
