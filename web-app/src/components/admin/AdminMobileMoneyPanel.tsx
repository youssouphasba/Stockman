'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { admin as adminApi } from '../../services/api';

type ToastType = 'success' | 'error';
type Settings = { wave: boolean; orange_money: boolean };

const ROWS: { key: keyof Settings; label: string; detail: string }[] = [
    {
        key: 'wave',
        label: 'Wave',
        detail: 'Coupé : aucun bouton, numéro, lien ni badge Wave chez les commerçants du Sénégal, mobile et web. La configuration déjà enregistrée est conservée.',
    },
    {
        key: 'orange_money',
        label: 'Orange Money',
        detail: 'Coupé : aucun bouton, numéro, code marchand, QR ni badge Orange Money chez les commerçants du Sénégal, mobile et web. La configuration déjà enregistrée est conservée.',
    },
];

// Interrupteurs plateforme des paiements Sénégal. Ouverts par défaut :
// le commerçant choisit ensuite parmi les moyens activés ici, en configurant
// son propre compte. Chaque changement est journalisé dans l'audit admin.
export default function AdminMobileMoneyPanel({ showToast }: { showToast: (message: string, type?: ToastType) => void }) {
    const [settings, setSettings] = useState<Settings | null>(null);
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState<keyof Settings | null>(null);
    const showToastRef = useRef(showToast);
    useEffect(() => { showToastRef.current = showToast; }, [showToast]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const result = await adminApi.getMobileMoneyPlatform();
            setSettings({ wave: result.wave !== false, orange_money: result.orange_money !== false });
        } catch {
            showToastRef.current('Impossible de charger les interrupteurs Wave et Orange Money.', 'error');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void load(); }, [load]);

    const toggle = async (key: keyof Settings) => {
        if (!settings || savingKey) return;
        const next = { ...settings, [key]: !settings[key] };
        setSavingKey(key);
        try {
            const saved = await adminApi.setMobileMoneyPlatform(next);
            setSettings({ wave: saved.wave !== false, orange_money: saved.orange_money !== false });
            const label = key === 'wave' ? 'Wave' : 'Orange Money';
            showToast(next[key] ? `${label} activé pour les commerçants du Sénégal.` : `${label} coupé : il disparaît chez les commerçants.`);
        } catch {
            showToast('Impossible d’enregistrer cet interrupteur.', 'error');
        } finally {
            setSavingKey(null);
        }
    };

    return (
        <div className="glass-card p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Paiements Sénégal</h3>
                    <p className="mt-1 text-xs text-slate-400">
                        Vous pilotez les moyens ouverts sur la plateforme. Le commerçant choisit ensuite parmi les moyens activés, avec son propre compte. Sénégal en FCFA uniquement.
                    </p>
                </div>
                <button onClick={() => void load()} className="p-2 text-slate-400 hover:text-white transition-all" aria-label="Recharger">
                    <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                </button>
            </div>
            {loading && !settings ? (
                <p className="text-sm text-slate-400">Chargement des interrupteurs...</p>
            ) : settings ? ROWS.map((row) => {
                const enabled = settings[row.key];
                return (
                    <div key={row.key} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 px-4 py-4">
                        <div className="min-w-0 max-w-2xl">
                            <p className="text-sm font-bold text-white">
                                {row.label} : <span className={enabled ? 'text-emerald-300' : 'text-rose-300'}>{enabled ? 'activé' : 'coupé'}</span>
                            </p>
                            <p className="mt-1 text-xs text-slate-400">{row.detail}</p>
                        </div>
                        <button
                            type="button"
                            disabled={savingKey !== null}
                            onClick={() => void toggle(row.key)}
                            className={`relative h-7 w-14 shrink-0 rounded-full transition-all disabled:opacity-50 ${enabled ? 'bg-primary' : 'bg-slate-700'}`}
                            aria-label={`${row.label} : ${enabled ? 'activé' : 'coupé'}`}
                            aria-pressed={enabled}
                        >
                            <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform ${enabled ? 'translate-x-7' : 'translate-x-0'}`} />
                        </button>
                    </div>
                );
            }) : null}
        </div>
    );
}
