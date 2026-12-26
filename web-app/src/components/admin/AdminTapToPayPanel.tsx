'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Smartphone } from 'lucide-react';
import Button from '../ui/Button';
import { useFeedback } from '../ui/Feedback';
import { admin as adminApi } from '../../services/api';

type Props = {
    showToast: (message: string, type?: 'success' | 'error') => void;
};

type TapToPayOverview = {
    policy: {
        enabled: boolean;
        updated_at: string | null;
        updated_by: string | null;
    };
    eligible_accounts_count: number;
    pilot_accounts_count: number;
    locations_configured_count: number;
    sales_count_total: number;
    sales_count_30d: number;
    volume_eur_30d: number;
    recent_sales: Array<{
        sale_id: string;
        user_id?: string;
        store_id: string;
        store_name: string;
        total_amount: number;
        card_brand?: string | null;
        card_last4?: string | null;
        payment_intent_id?: string | null;
        created_at: string | null;
    }>;
};

function formatDate(value: string | null): string {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

function formatEur(amount: number): string {
    try {
        return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(amount || 0);
    } catch {
        return `${Number(amount || 0).toFixed(2)} €`;
    }
}

export default function AdminTapToPayPanel({ showToast }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [data, setData] = useState<TapToPayOverview | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const overview = await adminApi.getTapToPayOverview();
            setData(overview);
        } catch (err: any) {
            setLoadError(err?.message || 'Impossible de charger le suivi Tap to Pay NFC.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const togglePolicy = async () => {
        if (!data || saving) return;
        const nextEnabled = !data.policy.enabled;
        if (!nextEnabled) {
            const confirmed = await confirmDialog({
                title: 'Suspendre Tap to Pay NFC ?',
                message:
                    "Les nouveaux encaissements sans contact sur smartphone seront coupés pour toutes les boutiques (sauf celles autorisées en pilote). Les paiements en ligne e-commerce Stripe Connect ne sont pas affectés.",
                confirmLabel: 'Suspendre Tap to Pay',
                danger: true,
            });
            if (!confirmed) return;
        }
        setSaving(true);
        try {
            const updated = await adminApi.setTapToPayPolicy(nextEnabled);
            setData(updated);
            showToast(
                nextEnabled
                    ? 'Tap to Pay NFC est ouvert pour les boutiques éligibles.'
                    : 'Tap to Pay NFC est suspendu sur la plateforme (pilotes maintenus).',
            );
        } catch (err: any) {
            showToast(err?.message || 'Impossible de modifier la politique Tap to Pay NFC.', 'error');
        } finally {
            setSaving(false);
        }
    };

    if (loading && !data) {
        return <div className="glass-card p-8 text-center text-sm text-slate-400">Chargement du suivi Tap to Pay NFC…</div>;
    }

    if (!data) {
        return (
            <div className="glass-card p-6 border border-rose-500/30">
                <p className="flex items-center gap-2 text-sm font-black text-white">
                    <Smartphone size={16} /> Tap to Pay NFC (Caisse mobile)
                </p>
                <p className="mt-2 text-sm text-rose-300">{loadError || 'Données indisponibles.'}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()} className="mt-4 text-xs uppercase tracking-widest">
                    <RefreshCw size={14} /> Réessayer
                </Button>
            </div>
        );
    }

    return (
        <div className="glass-card p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                    <h3 className="flex items-center gap-2 text-base font-black text-white uppercase tracking-tighter">
                        <Smartphone size={16} /> Tap to Pay NFC (Stripe Terminal)
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                        Interrupteur indépendant du paiement en ligne e-commerce. Couper ici suspend uniquement
                        l&apos;encaissement sans contact sur smartphone pour les boutiques non pilotes (Zone euro / EUR).
                    </p>
                    {data.policy.updated_at && (
                        <p className="mt-1 text-[11px] text-slate-500">
                            Dernière modification : {formatDate(data.policy.updated_at)}
                            {data.policy.updated_by ? ` · ${data.policy.updated_by}` : ''}
                        </p>
                    )}
                </div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        role="switch"
                        aria-checked={data.policy.enabled}
                        aria-label="Activer Tap to Pay NFC sur la plateforme"
                        disabled={saving}
                        onClick={() => void togglePolicy()}
                        className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${
                            data.policy.enabled ? 'bg-emerald-500' : 'bg-white/15'
                        }`}
                    >
                        <span
                            aria-hidden="true"
                            className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${
                                data.policy.enabled ? 'left-6' : 'left-1'
                            }`}
                        />
                    </button>
                    <span className={`text-xs font-black uppercase ${data.policy.enabled ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {data.policy.enabled ? 'Ouvert' : 'Suspendu'}
                    </span>
                    <button
                        type="button"
                        onClick={() => void load()}
                        disabled={loading}
                        className="p-2 text-slate-400 hover:text-white transition-all disabled:opacity-50"
                        aria-label="Recharger le suivi Tap to Pay NFC"
                    >
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Comptes éligibles (EUR)</p>
                    <p className="mt-1 text-2xl font-black text-white">{data.eligible_accounts_count}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{data.pilot_accounts_count} pilote(s) autorisé(s)</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Points de vente liés</p>
                    <p className="mt-1 text-2xl font-black text-white">{data.locations_configured_count}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Locations Stripe Terminal</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Encaissements (30 j)</p>
                    <p className="mt-1 text-2xl font-black text-white">{data.sales_count_30d}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{data.sales_count_total} au total</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Volume NFC (30 j)</p>
                    <p className="mt-1 text-2xl font-black text-emerald-300">{formatEur(data.volume_eur_30d)}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">0 % commission Stockman</p>
                </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.02]">
                <div className="border-b border-white/10 px-4 py-3">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-300">Derniers encaissements NFC</p>
                </div>
                {data.recent_sales.length === 0 ? (
                    <p className="p-4 text-xs text-slate-400">Aucun encaissement Tap to Pay NFC enregistré pour le moment.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="border-b border-white/5 text-[10px] uppercase tracking-widest text-slate-500">
                                <tr>
                                    <th className="px-4 py-2.5">Date</th>
                                    <th className="px-4 py-2.5">Boutique</th>
                                    <th className="px-4 py-2.5">Carte</th>
                                    <th className="px-4 py-2.5 text-right">Montant</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5 text-slate-300">
                                {data.recent_sales.map((sale) => (
                                    <tr key={sale.sale_id}>
                                        <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(sale.created_at)}</td>
                                        <td className="px-4 py-2.5 font-semibold text-white">{sale.store_name}</td>
                                        <td className="px-4 py-2.5">
                                            {sale.card_brand || 'Carte'}{sale.card_last4 ? ` •••• ${sale.card_last4}` : ''}
                                        </td>
                                        <td className="px-4 py-2.5 text-right font-bold text-emerald-300">{formatEur(sale.total_amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
