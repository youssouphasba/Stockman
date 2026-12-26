'use client';

import React, { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import { admin as adminApi } from '../../services/api';

type Props = {
    userId: string;
    account: any;
    onChanged: (enabled: boolean) => void;
    showToast: (message: string, type?: 'success' | 'error') => void;
};

const EUROZONE = ['DE', 'AT', 'BE', 'BG', 'CY', 'HR', 'ES', 'EE', 'FI', 'FR', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI'];

export default function AdminTapToPayPilotCard({ userId, account, onChanged, showToast }: Props) {
    const current = account?.tap_to_pay_pilot_allowed === true;
    const [enabled, setEnabled] = useState(current);
    const [saving, setSaving] = useState(false);
    const { confirm: confirmDialog } = useFeedback();

    useEffect(() => {
        setEnabled(current);
    }, [current, userId]);

    const eligible =
        EUROZONE.includes(String(account?.country_code || '').toUpperCase()) &&
        String(account?.currency || '').toUpperCase() === 'EUR';

    const submit = async () => {
        if (enabled === current) return;
        const confirmed = await confirmDialog({
            message: enabled
                ? 'Autoriser le pilote Tap to Pay NFC pour cette boutique ? Elle pourra encaisser sans contact même si l’interrupteur global Tap to Pay est suspendu.'
                : 'Retirer le pilote Tap to Pay NFC de cette boutique ?',
            confirmLabel: enabled ? 'Autoriser le pilote' : 'Retirer le pilote',
            cancelLabel: 'Annuler',
            danger: false,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            const result = await adminApi.setTapToPayPilot(userId, enabled);
            onChanged(result.tap_to_pay_pilot_allowed);
            showToast(
                result.tap_to_pay_pilot_allowed
                    ? 'Pilote Tap to Pay NFC autorisé pour cette boutique.'
                    : 'Pilote Tap to Pay NFC retiré pour cette boutique.',
            );
        } catch (error: any) {
            showToast(error?.message || 'Impossible de modifier le pilote Tap to Pay NFC.', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div>
                <p className="flex items-center gap-2 text-sm font-black text-white">
                    <Smartphone size={16} /> Pilote Tap to Pay NFC
                </p>
                <p className="mt-1 text-xs text-slate-400">
                    État actuel : <strong className="text-white">{current ? 'autorisé' : 'non autorisé'}</strong>.
                    Permet d&apos;ouvrir l&apos;encaissement sans contact smartphone pour cette boutique même lorsque
                    l&apos;interrupteur global Tap to Pay est suspendu.
                    {!eligible && ' Attention : cette boutique n’est pas en zone euro / EUR.'}
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label="Pilote Tap to Pay NFC"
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
