'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { whatsappConsent } from '../services/api';

// Consentement WhatsApp du commerçant, hors inscription : désactivé par
// défaut, activé seulement par ce geste explicite dans Réglages → Support.
// Aucun message d'activation ne part sans ce consentement.
export default function WhatsAppConsentPanel() {
    const { t } = useTranslation();
    const [accepted, setAccepted] = useState(false);
    const [phone, setPhone] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await whatsappConsent.get();
            setAccepted(Boolean(data.consent?.accepted && !data.consent?.opted_out_at));
            setPhone(data.consent?.phone || data.phone || null);
        } catch (err: any) {
            setError(err?.message || t('settings.whatsapp_consent_load_error', 'État WhatsApp indisponible pour le moment.'));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => { void load(); }, [load]);

    const toggle = async (next: boolean) => {
        setSaving(true);
        setError('');
        try {
            const data = await whatsappConsent.update(next, 'web_settings_support');
            setAccepted(Boolean(data.consent?.accepted && !data.consent?.opted_out_at));
            setPhone(data.consent?.phone || phone);
        } catch (err: any) {
            setError(err?.message || t('settings.whatsapp_consent_save_error', 'Modification impossible pour le moment.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mt-5 flex items-start gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                <MessageCircle size={20} />
            </div>
            <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white">
                    {t('settings.whatsapp_consent_title', 'Messages WhatsApp Stockman')}
                </p>
                <p className="mt-1 text-sm leading-6 text-slate-400">
                    {t('settings.whatsapp_consent_desc', "Recevoir sur WhatsApp les messages de Stockman Pro liés à mon compte et à l'aide au démarrage. Je peux répondre STOP à tout moment.")}
                </p>
                {phone ? <p className="mt-1 text-sm text-slate-500">{phone}</p> : null}
                {error ? (
                    <button type="button" onClick={() => void load()} className="mt-2 text-left text-sm text-rose-300">
                        {error} {t('common.retry', 'Réessayer')}
                    </button>
                ) : null}
            </div>
            <button
                type="button"
                role="switch"
                aria-checked={accepted}
                aria-label={t('settings.whatsapp_consent_title', 'Messages WhatsApp Stockman')}
                disabled={loading || saving}
                onClick={() => void toggle(!accepted)}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${accepted ? 'bg-emerald-500' : 'bg-white/15'}`}
            >
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${accepted ? 'left-6' : 'left-1'}`} />
            </button>
        </div>
    );
}
