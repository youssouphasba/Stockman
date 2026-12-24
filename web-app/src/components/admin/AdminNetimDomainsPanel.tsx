'use client';

// Domaines Netim : interrupteur global fermé par défaut, catalogue complet
// des 234 pays de l'inscription en liste dépliable par pays avec recherche.
// Aucune extension n'est ouverte par défaut ; l'admin ouvre par pays et
// extension et fixe les frais de service par pays et extension. Le prix
// registrar n'est pas stocké : inconnu tant que Netim ne l'a pas renvoyé
// en direct pendant une recherche, aucun montant n'est inventé.
import React, { useEffect, useMemo, useState } from 'react';
import { admin as adminApi, type AdminNetimSettings, type DomainPurchaseOrder } from '../../services/api';
import { COUNTRIES } from '../../data/countries';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };
const GENERIC_EXTENSIONS = ['com', 'net', 'org', 'info', 'biz', 'shop', 'store', 'online', 'site', 'io', 'co', 'me', 'app', 'dev', 'tech', 'xyz'];
const EUR_TO_XOF = 655.957;

function extensionsForCountry(code: string, catalogue?: AdminNetimSettings['catalogue']): string[] {
    const fromCatalogue = catalogue?.countries.find((c) => c.code === code);
    if (fromCatalogue) return fromCatalogue.extensions.map((e) => e.extension);
    const cctld = code === 'GB' ? 'uk' : code.toLowerCase();
    const extra = code === 'SN' ? ['com.sn'] : [];
    return [cctld, ...extra, ...GENERIC_EXTENSIONS.filter((e) => e !== cctld)];
}

export default function AdminNetimDomainsPanel({ showToast }: Props) {
    const [settings, setSettings] = useState<AdminNetimSettings | null>(null);
    const [queue, setQueue] = useState<DomainPurchaseOrder[]>([]);
    const [reminders, setReminders] = useState<DomainPurchaseOrder[]>([]);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ domain: string; ok: boolean; steps: { step: string; ok: boolean; detail?: unknown }[] } | null>(null);
    const [query, setQuery] = useState('');
    const [expanded, setExpanded] = useState<string | null>(null);
    const [extraExtension, setExtraExtension] = useState('');

    async function runOteTest() {
        setTesting(true);
        setTestResult(null);
        try {
            const result = await adminApi.runNetimOteTest();
            setTestResult(result);
            showToast(result.ok ? `Test d'achat OT&E réussi sur ${result.domain}.` : 'Test OT&E terminé avec des étapes en échec, détail ci-dessous.', result.ok ? 'success' : 'error');
        } catch (error: any) {
            showToast(error?.message || 'Test OT&E impossible.', 'error');
        } finally { setTesting(false); }
    }

    async function load() {
        try {
            setSettings(await adminApi.getNetimSettings());
            const orders = await adminApi.getNetimOrders();
            setQueue(orders.validation_queue);
            setReminders(orders.reminders_due);
        } catch (error: any) {
            showToast(error?.message || 'Impossible de charger les réglages domaines Netim.', 'error');
        }
    }
    useEffect(() => { void load(); }, []);

    async function save(next: AdminNetimSettings) {
        setSaving(true);
        try {
            setSettings(await adminApi.setNetimSettings(next));
            showToast(next.enabled ? 'Vente de domaines ouverte selon les interrupteurs ci-dessous.' : 'Vente de domaines fermée.');
        } catch (error: any) {
            showToast(error?.message || 'Enregistrement impossible.', 'error');
        } finally { setSaving(false); }
    }

    const countries = useMemo(() => {
        const q = query.trim().toLowerCase().replace(/^\./, '');
        return COUNTRIES.filter((country) => {
            if (!q) return true;
            return country.name.toLowerCase().includes(q)
                || country.code.toLowerCase() === q
                || country.currency.toLowerCase().includes(q)
                || extensionsForCountry(country.code, settings?.catalogue).some((e) => e === q);
        });
    }, [query, settings?.catalogue]);

    if (!settings) return null;
    const patch = (fn: (draft: AdminNetimSettings) => void) => {
        const next = JSON.parse(JSON.stringify(settings)) as AdminNetimSettings;
        fn(next);
        void save(next);
    };
    const openedCountFor = (code: string) => Object.values(settings.opened || {})
        .filter((perCountry) => perCountry?.[code]).length;
    const allExtensions = Array.from(new Set([
        ...GENERIC_EXTENSIONS,
        ...COUNTRIES.map((c) => (c.code === 'GB' ? 'uk' : c.code.toLowerCase())),
        'com.sn',
    ])).sort();

    const renderExtensionRow = (code: string, ext: string) => {
        const feeSet = settings.service_fees?.[ext] && code in settings.service_fees[ext];
        const feeVal = feeSet ? settings.service_fees[ext][code] : (settings.default_service_fees?.[ext] ?? 0);
        return (
            <tr key={`${code}-${ext}`} className="border-t border-white/10">
                <td className="py-2 font-black text-white">.{ext}</td>
                <td className="py-2 text-slate-400">inconnu (prix Netim en direct à la recherche)</td>
                <td className="py-2">
                    <input type="checkbox" checked={!!settings.opened?.[ext]?.[code]} disabled={saving}
                        aria-label={`Ouvrir .${ext} pour ${code}`}
                        onChange={(e) => patch((d) => {
                            d.opened[ext] = d.opened[ext] || {};
                            if (e.target.checked) d.opened[ext][code] = true;
                            else delete d.opened[ext][code];
                        })} />
                </td>
                <td className="py-2">
                    <input type="number" min="0" step="0.5" defaultValue={feeVal}
                        key={`${code}-${ext}-${feeVal}-${feeSet ? 'pays' : 'defaut'}`}
                        aria-label={`Frais de service .${ext} ${code} en euros`}
                        className="w-24 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                        onBlur={(e) => patch((d) => {
                            d.service_fees[ext] = d.service_fees[ext] || {};
                            d.service_fees[ext][code] = Math.max(0, Number(e.target.value) || 0);
                        })} />
                    <span className="ml-2 text-[11px] text-slate-400">
                        €{feeSet ? '' : ' (défaut)'}
                        {code === 'SN' && feeVal > 0 ? ` ≈ ${Math.round(feeVal * EUR_TO_XOF).toLocaleString()} FCFA` : ''}
                    </span>
                </td>
            </tr>
        );
    };

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-black text-white">Domaines Netim</h3>
                    <p className="mt-1 text-sm text-slate-400">
                        {settings.configured ? `Identifiants API présents, environnement ${settings.environment || 'ote'}.` : 'Identifiants API absents : posez-les sur Railway avant toute ouverture.'}
                        {' '}Fermé par défaut : aucun achat possible tant que vous n'ouvrez pas, pays par pays et extension par extension.
                        {' '}Catalogue : {COUNTRIES.length} pays, prix registrar inconnu tant que Netim ne l'a pas renvoyé en direct.
                    </p>
                </div>
                <button type="button" disabled={saving} onClick={() => patch((d) => { d.enabled = !d.enabled; })}
                    className={`min-h-11 rounded-2xl px-5 text-sm font-black text-white disabled:opacity-50 ${settings.enabled ? 'bg-rose-500' : 'bg-primary'}`}>
                    {settings.enabled ? 'Fermer la vente' : 'Ouvrir la vente'}
                </button>
            </div>

            <input value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un pays, un code, une devise ou une extension (ex. Côte d'Ivoire, CI, .ci)"
                aria-label="Rechercher dans le catalogue domaines par pays"
                className="mt-4 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
            <p className="mt-2 text-xs text-slate-400">{countries.length} pays — dépliez un pays pour choisir ses extensions et ses frais.</p>

            <div className="mt-3 max-h-[560px] space-y-2 overflow-y-auto pr-1">
                {countries.map((country) => {
                    const isOpen = expanded === country.code;
                    const openedCount = openedCountFor(country.code);
                    const catalogueExts = extensionsForCountry(country.code, settings.catalogue);
                    const extraOpened = Object.keys(settings.opened || {})
                        .filter((ext) => settings.opened[ext]?.[country.code] && !catalogueExts.includes(ext));
                    return (
                        <div key={country.code} className="rounded-2xl border border-white/10 bg-white/[0.03]">
                            <button type="button" aria-expanded={isOpen}
                                onClick={() => setExpanded(isOpen ? null : country.code)}
                                className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-4 py-2 text-left">
                                <span className="text-sm font-black text-white">
                                    {country.flag} {country.name} <span className="text-slate-400">({country.code} · {country.currency} · .{catalogueExts[0]})</span>
                                </span>
                                <span className="text-xs text-slate-400">
                                    {openedCount > 0 ? `${openedCount} extension(s) ouverte(s)` : 'aucune ouverte'} {isOpen ? '▲' : '▼'}
                                </span>
                            </button>
                            {isOpen && (
                                <div className="overflow-x-auto px-4 pb-4">
                                    <table className="w-full min-w-[560px] text-left text-sm">
                                        <thead className="text-[11px] uppercase tracking-[0.16em] text-slate-400">
                                            <tr>
                                                <th className="py-2">Extension</th>
                                                <th className="py-2">Prix registrar</th>
                                                <th className="py-2">Ouvert pour {country.code}</th>
                                                <th className="py-2">Frais de service {country.code}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[...catalogueExts, ...extraOpened].map((ext) => renderExtensionRow(country.code, ext))}
                                        </tbody>
                                    </table>
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-300">
                                        <span>Autre extension pour {country.code} :</span>
                                        <select value={extraExtension} onChange={(e) => setExtraExtension(e.target.value)}
                                            aria-label={`Autre extension pour ${country.code}`}
                                            className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white">
                                            <option value="">Choisir…</option>
                                            {allExtensions.filter((ext) => !catalogueExts.includes(ext))
                                                .map((ext) => <option key={ext} value={ext}>.{ext}</option>)}
                                        </select>
                                        <button type="button" disabled={!extraExtension || saving}
                                            className="min-h-9 rounded-xl bg-primary px-4 text-xs font-black text-white disabled:opacity-50"
                                            onClick={() => {
                                                const ext = extraExtension;
                                                setExtraExtension('');
                                                patch((d) => {
                                                    d.opened[ext] = d.opened[ext] || {};
                                                    d.opened[ext][country.code] = true;
                                                });
                                            }}>
                                            Ouvrir cette extension
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-sm font-black text-white">Frais de service par défaut (€)</p>
                <p className="mt-1 text-xs text-slate-400">Appliqués quand aucun frais propre au pays n'est posé pour l'extension. Un frais pays de 0 écrase le défaut.</p>
                <div className="mt-3 flex flex-wrap gap-3">
                    {GENERIC_EXTENSIONS.map((ext) => (
                        <label key={ext} className="text-xs text-slate-300">
                            .{ext}
                            <input type="number" min="0" step="0.5"
                                defaultValue={settings.default_service_fees?.[ext] ?? 0}
                                key={`defaut-${ext}-${settings.default_service_fees?.[ext] ?? 0}`}
                                aria-label={`Frais de service par défaut .${ext} en euros`}
                                className="ml-2 w-20 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-white"
                                onBlur={(e) => patch((d) => {
                                    d.default_service_fees = d.default_service_fees || {};
                                    d.default_service_fees[ext] = Math.max(0, Number(e.target.value) || 0);
                                })} />
                        </label>
                    ))}
                </div>
            </div>

            <label className="mt-4 block text-sm text-slate-300">
                Alerte solde bas Netim (€)
                <input type="number" min="0" step="10" defaultValue={settings.low_balance_threshold}
                    className="ml-3 w-28 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                    onBlur={(e) => patch((d) => { d.low_balance_threshold = Math.max(0, Number(e.target.value) || 0); })} />
            </label>
            {(settings.environment || 'ote') === 'ote' && (
                <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-slate-300">
                            <span className="font-black text-white">Test d'achat complet</span>{' '}
                            en environnement test Netim, argent fictif : session, disponibilité, prix,
                            contact, enregistrement, échec et remboursement, renouvellement.
                            La vente reste fermée pendant le test.
                        </p>
                        <button type="button" disabled={testing || !settings.configured} onClick={() => void runOteTest()}
                            className="min-h-11 shrink-0 rounded-2xl bg-primary px-5 text-sm font-black text-white disabled:opacity-50">
                            {testing ? 'Test en cours…' : "Lancer le test d'achat"}
                        </button>
                    </div>
                    {testResult && (
                        <ul className="mt-3 space-y-1 text-sm">
                            <li className="font-black text-white">{testResult.domain}</li>
                            {testResult.steps.map((step) => (
                                <li key={step.step} className={step.ok ? 'text-emerald-300' : 'text-rose-300'}>
                                    {step.ok ? 'Réussi' : 'Échec'} — {step.step}
                                    {step.detail !== undefined && (
                                        <span className="text-slate-400"> : {typeof step.detail === 'string' ? step.detail : JSON.stringify(step.detail)}</span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {queue.length > 0 && (
                <div className="mt-5 space-y-2">
                    <p className="text-sm font-black text-white">File de validation .sn</p>
                    {queue.map((order) => (
                        <div key={order.order_id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
                            <span className="font-black text-white">{order.domain}</span>
                            <span className="flex gap-2">
                                <button type="button" className="min-h-9 rounded-xl bg-primary px-4 text-xs font-black text-white"
                                    onClick={() => void adminApi.decideNetimValidation(order.order_id, true).then(load)}>Approuver</button>
                                <button type="button" className="min-h-9 rounded-xl bg-white/10 px-4 text-xs font-black text-white"
                                    onClick={() => void adminApi.decideNetimValidation(order.order_id, false).then(load)}>Refuser</button>
                            </span>
                        </div>
                    ))}
                </div>
            )}
            {reminders.length > 0 && (
                <p className="mt-4 text-sm text-amber-200">
                    Rappels de renouvellement dus : {reminders.map((o) => o.domain).join(', ')} (60/30/7 jours avant expiration).
                </p>
            )}
        </div>
    );
}
