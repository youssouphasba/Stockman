'use client';

// Domaines Netim : interrupteur global fermé par défaut, ouverture par pays
// et extension, frais de service, seuil d'alerte solde bas, file .sn.
import React, { useEffect, useState } from 'react';
import { admin as adminApi, type AdminNetimSettings, type DomainPurchaseOrder, type DomainTransferRequest } from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };
const EXTENSIONS = ['com', 'fr', 'sn', 'com.sn', 'net', 'org', 'shop'];
const COUNTRIES = ['FR', 'SN', 'INTL'];
const COUNTRY_LABELS: Record<string, string> = {
    FR: 'FR',
    SN: 'SN',
    INTL: 'INTL',
};
const EUR_TO_XOF = 655.957;

export default function AdminNetimDomainsPanel({ showToast }: Props) {
    const [settings, setSettings] = useState<AdminNetimSettings | null>(null);
    const [queue, setQueue] = useState<DomainPurchaseOrder[]>([]);
    const [reminders, setReminders] = useState<DomainPurchaseOrder[]>([]);
    const [transfers, setTransfers] = useState<DomainTransferRequest[]>([]);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ domain: string; ok: boolean; steps: { step: string; ok: boolean; detail?: unknown }[] } | null>(null);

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
            setTransfers(orders.transfer_requests || []);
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

    if (!settings) return null;
    const patch = (fn: (draft: AdminNetimSettings) => void) => {
        const next = JSON.parse(JSON.stringify(settings)) as AdminNetimSettings;
        fn(next);
        void save(next);
    };

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-black text-white">Domaines Netim</h3>
                    <p className="mt-1 text-sm text-slate-400">
                        {settings.configured ? `Identifiants API présents, environnement ${settings.environment || 'ote'}.` : 'Identifiants API absents : posez-les sur Railway avant toute ouverture.'}
                        {' '}Fermé par défaut : aucun achat possible tant que vous n'ouvrez pas.
                    </p>
                </div>
                <button type="button" disabled={saving} onClick={() => patch((d) => { d.enabled = !d.enabled; })}
                    className={`min-h-11 rounded-2xl px-5 text-sm font-black text-white disabled:opacity-50 ${settings.enabled ? 'bg-rose-500' : 'bg-primary'}`}>
                    {settings.enabled ? 'Fermer la vente' : 'Ouvrir la vente'}
                </button>
            </div>
            <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="text-[11px] uppercase tracking-[0.16em] text-slate-400">
                        <tr>
                            <th className="py-2">Extension</th>
                            {COUNTRIES.map((c) => <th key={c} className="py-2">{COUNTRY_LABELS[c]} ouvert</th>)}
                            {COUNTRIES.map((c) => <th key={c} className="py-2">Frais {COUNTRY_LABELS[c]} (€)</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {EXTENSIONS.map((ext) => (
                            <tr key={ext} className="border-t border-white/10">
                                <td className="py-2 font-black text-white">.{ext}</td>
                                {COUNTRIES.map((c) => (
                                    <td key={c} className="py-2">
                                        <input type="checkbox" checked={!!settings.opened?.[ext]?.[c]} disabled={saving}
                                            aria-label={`Ouvrir .${ext} pour ${c}`}
                                            onChange={(e) => patch((d) => {
                                                d.opened[ext] = d.opened[ext] || {};
                                                d.opened[ext][c] = e.target.checked;
                                            })} />
                                    </td>
                                ))}
                                {COUNTRIES.map((c) => {
                                    const feeVal = settings.service_fees?.[ext]?.[c] ?? 0;
                                    return (
                                        <td key={c} className="py-2">
                                            <input type="number" min="0" step="0.5" defaultValue={feeVal}
                                                aria-label={`Frais de service .${ext} ${c}`}
                                                className="w-24 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                                                onBlur={(e) => patch((d) => {
                                                    d.service_fees[ext] = d.service_fees[ext] || {};
                                                    d.service_fees[ext][c] = Math.max(0, Number(e.target.value) || 0);
                                                })} />
                                            {c === 'SN' && feeVal > 0 && (
                                                <div className="mt-0.5 text-[10px] text-slate-400">
                                                    ≈ {Math.round(feeVal * EUR_TO_XOF).toLocaleString()} FCFA
                                                </div>
                                            )}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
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
            {transfers.length > 0 && (
                <div className="mt-5 space-y-2">
                    <p className="text-sm font-black text-white">Demandes de transfert à traiter</p>
                    {transfers.map((req) => (
                        <div key={req.request_id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
                            <span className="font-black text-white">{req.domain}</span>
                            <span>{req.direction === 'out' ? 'Sortant : transmettre le code EPP au titulaire après vérification' : 'Entrant : guider le commerçant pour le code de son registrar actuel'}{req.country ? ` · ${req.country}` : ''}{req.created_at ? ` · ${new Date(req.created_at).toLocaleDateString()}` : ''}</span>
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
