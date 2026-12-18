'use client';

import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import React, { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { admin as adminApi } from '../../services/api';

type Props = {
    userId: string;
    account: any;
    onChanged: (enabled: boolean) => void;
    showToast: (message: string, type?: 'success' | 'error') => void;
};

// Pays de la zone euro ouverts au paiement en ligne Stripe Connect.
const EUROZONE = ['DE', 'AT', 'BE', 'BG', 'CY', 'HR', 'ES', 'EE', 'FI', 'FR', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI'];

// Fiche compte : autoriser le pilote Stripe test pour cette boutique.
// Interrupteur global fermé, elle peut connecter Stripe Connect en mode test
// uniquement (clé test serveur dédiée) : aucun vrai paiement n'est possible,
// les autres commerçants ne voient rien changer. Réservé au superadmin côté serveur.
export default function AdminStripePilotCard({ userId, account, onChanged, showToast }: Props) {
    const current = account?.ecommerce_stripe_test_pilot_allowed === true;
    const [enabled, setEnabled] = useState(current);
    const [saving, setSaving] = useState(false);
    const { confirm: confirmDialog } = useFeedback();

    useEffect(() => {
        setEnabled(current);
    }, [current, userId]);

    const eligible = EUROZONE.includes(String(account?.country_code || '').toUpperCase())
        && String(account?.currency || '').toUpperCase() === 'EUR';

    const submit = async () => {
        if (enabled === current) return;
        const confirmed = await confirmDialog({
            message: enabled
                ? 'Autoriser le pilote Stripe test pour cette boutique ? Elle pourra connecter Stripe en mode test uniquement, sans aucun vrai paiement, même si le paiement en ligne reste fermé pour les autres commerçants.'
                : 'Retirer le pilote Stripe test de cette boutique ? Son écran Paiement repassera « bientôt disponible » tant que le paiement en ligne n’est pas ouvert à tous.',
            confirmLabel: enabled ? 'Autoriser le pilote' : 'Retirer le pilote',
            cancelLabel: 'Annuler',
            danger: false,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            const result = await adminApi.setStripeTestPilot(userId, enabled);
            onChanged(result.stripe_test_pilot_allowed);
            showToast(result.stripe_test_pilot_allowed
                ? 'Pilote Stripe test autorisé pour cette boutique.'
                : 'Pilote Stripe test retiré pour cette boutique.');
        } catch (error: any) {
            showToast(error?.message || 'Impossible de modifier le pilote Stripe.', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div>
                <p className="flex items-center gap-2 text-sm font-black text-white"><CreditCard size={16} /> Pilote Stripe (test)</p>
                <p className="mt-1 text-xs text-slate-400">
                    État actuel : <strong className="text-white">{current ? 'autorisé' : 'non autorisé'}</strong>.
                    Autorisé, cette boutique peut connecter Stripe en mode test uniquement, sans aucun vrai paiement,
                    même si le paiement en ligne reste fermé pour les autres commerçants.
                    {!eligible && ' Attention : cette boutique n’est pas en zone euro / euros, Stripe restera non éligible.'}
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label="Pilote Stripe test"
                    onClick={() => setEnabled(!enabled)}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${enabled ? 'bg-primary' : 'bg-white/15'}`}
                >
                    <span aria-hidden="true" className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${enabled ? 'left-6' : 'left-1'}`} />
                </button>
                <span className="text-xs font-bold text-slate-300">{enabled ? 'Autorisé' : 'Non autorisé'}</span>
                <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void submit()}
                    disabled={saving || enabled === current}
                    className="text-xs uppercase tracking-widest"
                >
                    {saving ? 'Application…' : 'Appliquer'}
                </Button>
            </div>
        </div>
    );
}
