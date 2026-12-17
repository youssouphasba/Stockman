'use client';

import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CreditCard, RefreshCw } from 'lucide-react';
import { admin as adminApi, type StripePlatformPaymentMethod, type StripePlatformPaymentMethods } from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

const formatUpdatedAt = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(date);
};

// Moyens de paiement Stripe Connect au niveau plateforme (superadmin) :
// un moyen coupé ici disparaît des pages de paiement de toutes les boutiques
// de la zone euro, même si un commerçant l'avait choisi.
export default function AdminStripeMethodsPanel({ showToast }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [data, setData] = useState<StripePlatformPaymentMethods | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [savingId, setSavingId] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setData(await adminApi.getStripePlatformMethods());
        } catch (error: any) {
            setLoadError(error?.message || 'Impossible de charger les moyens de paiement Stripe Connect.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void load();
        // Chargé une seule fois : le panneau se recharge par son bouton.
    }, []);

    const toggle = async (method: StripePlatformPaymentMethod) => {
        const nextEnabled = !method.enabled;
        if (!nextEnabled) {
            const confirmed = await confirmDialog({
                title: `Couper ${method.label} ?`,
                message: `${method.label} ne sera plus proposé sur les pages de paiement de toutes les boutiques de la zone euro qui utilisent Stripe Connect, même si un commerçant l’avait choisi.\n\nLes sessions Checkout déjà ouvertes ne seront pas réutilisées : les nouvelles tentatives de paiement partiront sans ce moyen. Vous pourrez le réactiver à tout moment.`,
                confirmLabel: 'Couper ce moyen',
                danger: true,
            });
            if (!confirmed) return;
        }
        setSavingId(method.id);
        try {
            const result = await adminApi.setStripePlatformMethod(method.id, nextEnabled);
            setData(result);
            showToast(nextEnabled
                ? `${method.label} est de nouveau proposé aux boutiques de la zone euro.`
                : `${method.label} est coupé pour toutes les boutiques de la zone euro.`);
        } catch (error: any) {
            showToast(error?.message || `Impossible de modifier ${method.label}.`, 'error');
        } finally {
            setSavingId(null);
        }
    };

    if (loading && !data) {
        return <div className="glass-card p-10 text-center text-sm text-slate-400">Chargement des moyens de paiement Stripe Connect…</div>;
    }

    if (!data) {
        return (
            <div className="glass-card p-6 border border-rose-500/30">
                <p className="flex items-center gap-2 text-sm font-black text-white"><CreditCard size={16} /> Moyens de paiement Stripe Connect</p>
                <p className="mt-2 text-sm text-rose-300">{loadError || 'Impossible de charger les moyens de paiement Stripe Connect.'}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading} className="mt-4 text-xs uppercase tracking-widest">
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Réessayer
                </Button>
            </div>
        );
    }

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                    <h3 className="flex items-center gap-2 text-base font-black text-white uppercase tracking-tighter">
                        <CreditCard size={16} /> Moyens de paiement Stripe Connect
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                        Réglage de la plateforme : un moyen coupé ici disparaît des pages de paiement de toutes les boutiques de la zone euro,
                        même si un commerçant l’avait choisi. Apple Pay et Google Pay suivent le réglage de la carte bancaire :
                        couper la carte les coupe aussi, la réactiver les rétablit.
                    </p>
                </div>
                <button onClick={() => void load()} disabled={loading} className="p-2 text-slate-400 hover:text-white transition-all disabled:opacity-50" aria-label="Recharger les moyens de paiement">
                    <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                </button>
            </div>

            {loadError ? (
                <p className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">{loadError}</p>
            ) : null}

            <div className="mt-5 space-y-2">
                {data.methods.map((method) => {
                    const saving = savingId === method.id;
                    return (
                        <div key={method.id} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                            <div className="flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="text-sm font-bold text-white">
                                        {method.label}{' '}
                                        <span className={method.enabled ? 'text-emerald-300' : 'text-rose-300'}>
                                            : {method.enabled ? 'activé' : 'coupé'}
                                        </span>
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {method.enabled
                                            ? 'Proposé aux boutiques de la zone euro qui l’ont choisi.'
                                            : 'Retiré des pages de paiement de toutes les boutiques de la zone euro.'}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={method.enabled}
                                    aria-label={`${method.label} : ${method.enabled ? 'activé' : 'coupé'}`}
                                    disabled={savingId !== null}
                                    onClick={() => void toggle(method)}
                                    className={`relative h-7 w-14 shrink-0 rounded-full transition-all disabled:cursor-not-allowed ${method.enabled ? 'bg-primary' : 'bg-slate-700'} ${saving ? 'opacity-50' : ''}`}
                                >
                                    <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform ${method.enabled ? 'translate-x-7' : 'translate-x-0'}`} />
                                </button>
                            </div>
                            {method.warning ? (
                                <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-200">
                                    <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                                    <span>{method.warning}</span>
                                </p>
                            ) : null}
                        </div>
                    );
                })}
                {data.methods.length === 0 ? (
                    <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-400">
                        Aucun moyen de paiement n’est renvoyé par le serveur.
                    </p>
                ) : null}
            </div>

            {data.updated_at || data.updated_by ? (
                <p className="mt-4 text-xs text-slate-500">
                    Dernière modification
                    {data.updated_at ? ` le ${formatUpdatedAt(data.updated_at)}` : ''}
                    {data.updated_by ? ` par ${data.updated_by}` : ''}.
                </p>
            ) : null}
        </div>
    );
}
