'use client';

import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import React, { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { admin as adminApi } from '../../services/api';

type Props = {
    userId: string;
    account: any;
    onChanged: (plan: string) => void;
    showToast: (message: string, type?: 'success' | 'error') => void;
};

const PLANS = [
    { value: 'starter', label: 'Starter' },
    { value: 'pro', label: 'Pro' },
    { value: 'enterprise', label: 'Enterprise' },
] as const;

const planLabel = (plan?: string | null) =>
    PLANS.find((item) => item.value === plan)?.label || 'Starter';

// Fiche compte : changer le forfait (Starter / Pro / Enterprise).
// Réservé au superadmin côté serveur, tracé dans le journal admin, effet
// immédiat sur mobile et web. Ne touche pas à la facturation fournisseur.
export default function AdminPlanCard({ userId, account, onChanged, showToast }: Props) {
    const currentPlan = String(account?.plan || 'starter');
    const [plan, setPlan] = useState(currentPlan);
    const [saving, setSaving] = useState(false);
    const { confirm: confirmDialog } = useFeedback();

    useEffect(() => {
        setPlan(currentPlan);
    }, [currentPlan, userId]);

    const provider = String(account?.subscription_provider || 'none');
    const paying = provider !== 'none' && provider !== '';
    const manual = account?.plan_source === 'admin_manual';

    const submit = async () => {
        if (plan === currentPlan) return;
        const confirmed = await confirmDialog({
            message: `Passer ce compte de ${planLabel(currentPlan)} à ${planLabel(plan)} ? Effet immédiat sur mobile et web.${paying ? ' Attention : son abonnement payant en cours n’est pas modifié ni annulé par ce changement.' : ''}`,
            confirmLabel: `Passer en ${planLabel(plan)}`,
            cancelLabel: 'Annuler',
            danger: false,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            const result = await adminApi.setAccountPlan(userId, plan);
            onChanged(result.plan);
            showToast(`Forfait ${planLabel(result.plan)} appliqué immédiatement.`);
        } catch (error: any) {
            showToast(error?.message || 'Impossible de changer le forfait.', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div>
                <p className="flex items-center gap-2 text-sm font-black text-white"><Crown size={16} /> Forfait</p>
                <p className="mt-1 text-xs text-slate-400">
                    Forfait actuel : <strong className="text-white">{planLabel(currentPlan)}</strong>
                    {manual ? ' (fixé depuis l’admin)' : ''}
                    {paying ? ` · abonnement payant via ${provider}, non modifié par ce changement` : ''}
                    . Le changement prend effet immédiatement sur mobile et web et est tracé dans le journal admin.
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {PLANS.map((item) => (
                    <button
                        key={item.value}
                        onClick={() => setPlan(item.value)}
                        className={`rounded-xl border px-3 py-2 text-xs font-black uppercase tracking-widest transition-all ${plan === item.value ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-black/20 text-slate-400 hover:text-white'}`}
                        aria-pressed={plan === item.value}
                    >
                        {item.label}
                    </button>
                ))}
                <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void submit()}
                    disabled={saving || plan === currentPlan}
                    className="text-xs uppercase tracking-widest"
                >
                    {saving ? 'Application…' : 'Appliquer le forfait'}
                </Button>
            </div>
        </div>
    );
}
