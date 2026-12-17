'use client';

import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { admin as adminApi } from '../../services/api';

type Props = {
    userId: string;
    account: any;
    onChanged: (enabled: boolean) => void;
    showToast: (message: string, type?: 'success' | 'error') => void;
};

// Fiche compte : autoriser le pilote sandbox Boxtal pour cette boutique.
// La boutique test se connecte avec son compte propriétaire, pas avec le
// compte superadmin : sans cette marque, son écran Boxtal reste
// « bientôt disponible ». Sandbox uniquement, aucune étiquette réelle,
// interrupteur global Boxtal inchangé. Réservé au superadmin côté serveur.
export default function AdminBoxtalPilotCard({ userId, account, onChanged, showToast }: Props) {
    const current = account?.boxtal_sandbox_pilot_allowed === true;
    const [enabled, setEnabled] = useState(current);
    const [saving, setSaving] = useState(false);
    const { confirm: confirmDialog } = useFeedback();

    useEffect(() => {
        setEnabled(current);
    }, [current, userId]);

    const eligible = String(account?.country_code || '').toUpperCase() === 'FR'
        && String(account?.currency || '').toUpperCase() === 'EUR';

    const submit = async () => {
        if (enabled === current) return;
        const confirmed = await confirmDialog({
            message: enabled
                ? 'Autoriser le pilote sandbox Boxtal pour cette boutique ? Elle pourra connecter Boxtal en test (sandbox) uniquement, sans étiquette réelle ni prélèvement, même si Boxtal reste fermé pour les autres commerçants.'
                : 'Retirer le pilote sandbox Boxtal de cette boutique ? Son écran Boxtal repassera « bientôt disponible » tant que Boxtal n’est pas ouvert à tous.',
            confirmLabel: enabled ? 'Autoriser le pilote' : 'Retirer le pilote',
            cancelLabel: 'Annuler',
            danger: false,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            const result = await adminApi.setBoxtalSandboxPilot(userId, enabled);
            onChanged(result.boxtal_sandbox_pilot_allowed);
            showToast(result.boxtal_sandbox_pilot_allowed
                ? 'Pilote sandbox Boxtal autorisé pour cette boutique.'
                : 'Pilote sandbox Boxtal retiré pour cette boutique.');
        } catch (error: any) {
            showToast(error?.message || 'Impossible de modifier le pilote Boxtal.', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div>
                <p className="flex items-center gap-2 text-sm font-black text-white"><Package size={16} /> Pilote Boxtal (sandbox)</p>
                <p className="mt-1 text-xs text-slate-400">
                    État actuel : <strong className="text-white">{current ? 'autorisé' : 'non autorisé'}</strong>.
                    Autorisé, cette boutique peut connecter Boxtal en test uniquement, sans étiquette réelle,
                    même si Boxtal reste fermé pour les autres commerçants.
                    {!eligible && ' Attention : cette boutique n’est pas en France / euros, Boxtal restera non éligible.'}
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label="Pilote sandbox Boxtal"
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
