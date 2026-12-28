'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { tapToPay as tapToPayApi, type TapToPayStatus } from '../services/api';
import Button from './ui/Button';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    onFeedback: (tone: 'success' | 'error', message: string) => void;
    onOpenStripeSettings?: () => void;
};

export default function TapToPaySettingsCard({ onFeedback, onOpenStripeSettings }: Props) {
    useTranslation();
    const [status, setStatus] = useState<TapToPayStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [savingToggle, setSavingToggle] = useState(false);
    const [savingAddr, setSavingAddr] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [displayName, setDisplayName] = useState('');
    const [line1, setLine1] = useState('');
    const [postalCode, setPostalCode] = useState('');
    const [city, setCity] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const next = await tapToPayApi.getStatus();
            setStatus(next);
            if (next.store_address) {
                setDisplayName(next.store_address.display_name || '');
                setLine1(next.store_address.line1 || '');
                setPostalCode(next.store_address.postal_code || '');
                setCity(next.store_address.city || '');
            }
            if (!next.address_complete && next.charges_enabled) {
                setFormOpen(true);
            }
        } catch {
            setStatus(null);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const toggleEnabled = async () => {
        if (!status || savingToggle) return;
        const nextEnabled = !(status.merchant_enabled !== false);
        setSavingToggle(true);
        try {
            const updated = await tapToPayApi.setEnabled(nextEnabled);
            setStatus(updated);
            onFeedback(
                'success',
                nextEnabled
                    ? 'Tap to Pay NFC activé pour cette boutique.'
                    : 'Tap to Pay NFC désactivé pour cette boutique (paiement e-commerce conservé).',
            );
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible de modifier l'état de Tap to Pay NFC.");
        } finally {
            setSavingToggle(false);
        }
    };

    const saveAddress = async (e: React.FormEvent) => {
        e.preventDefault();
        if (savingAddr) return;
        setSavingAddr(true);
        try {
            const updated = await tapToPayApi.saveLocation({
                display_name: displayName.trim() || undefined,
                line1: line1.trim(),
                postal_code: postalCode.trim(),
                city: city.trim(),
            });
            setStatus(updated);
            setFormOpen(false);
            onFeedback('success', 'Adresse du point de vente enregistrée pour Tap to Pay NFC.');
        } catch (err: any) {
            onFeedback('error', err?.message || "Impossible d'enregistrer l'adresse.");
        } finally {
            setSavingAddr(false);
        }
    };

    if (loading) {
        return (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5 flex items-center gap-3 text-sm text-slate-400">
                <Loader2 size={16} className="animate-spin" />
                {trWeb('web_text.chargement_de_tap_to_pay_nfc_93716a', 'Chargement de Tap to Pay NFC…')} </div>
        );
    }

    if (!status || !status.eligible || status.module_enabled === false) {
        return null;
    }

    const merchantEnabled = status.merchant_enabled !== false;
    const badgeClass = status.ready
        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/30'
        : !merchantEnabled
            ? 'bg-slate-500/20 text-slate-300 border-white/15'
            : status.reason_code === 'store_address_required'
                ? 'bg-amber-500/20 text-amber-200 border-amber-500/30'
                : 'bg-indigo-500/20 text-indigo-200 border-indigo-500/30';
    const badgeLabel = status.ready
        ? trWeb('web_text.pret_sur_mobile_01f7b7', 'Prêt sur mobile')
        : !merchantEnabled
            ? trWeb('web_text.desactive_2d32fa', 'Désactivé')
            : status.reason_code === 'store_address_required'
                ? 'Adresse requise'
                : status.reason_code === 'tap_to_pay_platform_disabled'
                    ? 'Suspendu plateforme'
                    : trWeb('web_text.stripe_a_finaliser_e3c526', 'Stripe à finaliser');

    return (
        <div className="rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.06] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3 max-w-2xl">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                        <Smartphone size={20} />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-black text-white">{trWeb('web_text.paiement_sans_contact_sur_smartphone_tap_4fb1ba', 'Paiement sans contact sur smartphone (Tap to Pay)')}</p>
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeClass}`}>
                                {badgeLabel}
                            </span>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-slate-300">
                            {trWeb('web_text.encaissez_par_carte_sans_contact_cb_6688be', 'Encaissez par carte sans contact (CB, Visa, Mastercard), Apple Pay et Google Pay sur l\'application mobile Stockman (Android NFC dès maintenant, iPhone après validation Apple) : 0 €/mois, aucun TPE physique, 0 % commission Stockman.')} </p>
                        <p className="mt-1 text-xs text-slate-400">{status.reason_message}</p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        role="switch"
                        aria-checked={merchantEnabled}
                        aria-label={trWeb('web_text.activer_tap_to_pay_nfc_pour_06036e', 'Activer Tap to Pay NFC pour cette boutique')}
                        disabled={savingToggle}
                        onClick={() => void toggleEnabled()}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                            merchantEnabled ? 'bg-indigo-500' : 'bg-white/15'
                        }`}
                    >
                        <span
                            className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                merchantEnabled ? 'left-6' : 'left-1'
                            }`}
                        />
                    </button>
                    <button
                        type="button"
                        onClick={() => void load()}
                        className="rounded-xl border border-white/10 p-2 text-slate-400 hover:bg-white/5 hover:text-white"
                        aria-label="Actualiser Tap to Pay NFC"
                    >
                        <RefreshCw size={14} />
                    </button>
                </div>
            </div>

            {status.ready && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>
                        {trWeb('web_text.actif_sur_votre_boutique_50bd80', 'Actif sur votre boutique')} {status.store_address ? ` · ${status.store_address.line1}, ${status.store_address.postal_code} ${status.store_address.city}` : ''}{trWeb('web_text.desactiver_l_interrupteur_ci_dessus_coupe_e9f1f8', '. Désactiver l\'interrupteur ci-dessus coupe uniquement la caisse mobile NFC, sans affecter votre boutique en ligne.')} </span>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
                {!status.charges_enabled && onOpenStripeSettings && (
                    <Button type="button" variant="primary" size="sm" onClick={onOpenStripeSettings}>
                        Configurer mon compte Stripe
                        <ExternalLink size={14} />
                    </Button>
                )}
                <button
                    type="button"
                    onClick={() => setFormOpen((open) => !open)}
                    className="text-xs font-bold text-indigo-300 underline hover:text-indigo-200"
                >
                    {formOpen
                        ? trWeb('web_text.masquer_le_formulaire_d_adresse_21c048', 'Masquer le formulaire d’adresse')
                        : status.address_complete
                            ? trWeb('web_text.modifier_l_adresse_du_terminal_33551a', 'Modifier l’adresse du terminal')
                            : trWeb('web_text.renseigner_l_adresse_de_la_boutique_301077', 'Renseigner l’adresse de la boutique')}
                </button>
            </div>

            {formOpen && (
                <form onSubmit={(e) => void saveAddress(e)} className="grid gap-3 rounded-xl border border-white/10 bg-black/20 p-4 sm:grid-cols-2">
                    <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={trWeb('web_text.nom_affiche_de_la_boutique_762a5e', 'Nom affiché de la boutique')}
                        className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 sm:col-span-2"
                    />
                    <input
                        type="text"
                        required
                        value={line1}
                        onChange={(e) => setLine1(e.target.value)}
                        placeholder={trWeb('web_text.adresse_ex_12_rue_de_rivoli_5caeb0', 'Adresse (ex. 12 rue de Rivoli)')}
                        className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 sm:col-span-2"
                    />
                    <input
                        type="text"
                        required
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder={trWeb('web_text.code_postal_747791', 'Code postal')}
                        className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white placeholder:text-slate-500"
                    />
                    <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder={trWeb('web_text.ville_972176', 'Ville')}
                        className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white placeholder:text-slate-500"
                    />
                    <div className="sm:col-span-2 flex justify-end">
                        <Button type="submit" variant="primary" size="sm" loading={savingAddr}>
                            Enregistrer l&apos;adresse
                        </Button>
                    </div>
                </form>
            )}
        </div>
    );
}
