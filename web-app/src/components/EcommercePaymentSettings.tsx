'use client';

// Réglage « Paiement des commandes » de la boutique en ligne. Le client paie le commerçant
// directement, sur son compte Wave ou Orange Money : Stockman affiche le numéro et le montant,
// puis le commerçant confirme « Paiement reçu ». Stockman ne reçoit jamais cet argent.
import { inputClass } from './ui/Field';
import React, { useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import WaveConnectionSettings from './WaveConnectionSettings';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

export type PaymentDraft = {
    wave_phone?: string | null;
    wave_name?: string | null;
    wave_link?: string | null;
    orange_money_phone?: string | null;
    orange_money_name?: string | null;
    orange_money_merchant_code?: string | null;
    pay_on_delivery?: boolean;
    reservation_enabled?: boolean;
    unpaid_expiry_hours?: number;
    payment_instructions?: string | null;
};


function Wallet({ title, active, children }: { title: string; active: boolean; children: React.ReactNode }) {
    useTranslation();
    return (
        <div className={`rounded-2xl border p-4 ${active ? 'border-emerald-400/30 bg-emerald-500/[0.06]' : 'border-white/10 bg-white/[0.03]'}`}>
            <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-black text-white">{title}</p>
                <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${active ? 'text-emerald-300' : 'text-slate-500'}`}>
                    {active ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Circle className="h-4 w-4" aria-hidden="true" />}
                    {active ? trWeb('web_text.propose_a_vos_clients_3022ec', 'Proposé à vos clients') : trWeb('web_text.non_propose_3cc6c3', 'Non proposé')}
                </span>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">{children}</div>
        </div>
    );
}

function Input({ label, hint, value, onChange, disabled, type = 'text', placeholder, name, autoComplete = 'off' }: {
    label: string;
    hint?: string;
    value: string;
    onChange: (value: string) => void;
    disabled: boolean;
    type?: string;
    placeholder?: string;
    name?: string;
    autoComplete?: string;
}) {
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-300">{label}</span>
            <input name={name} autoComplete={autoComplete} type={type} inputMode={type === 'tel' ? 'tel' : undefined} value={value} placeholder={placeholder} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={inputClass} />
            {hint && <span className="text-xs leading-5 text-slate-500">{hint}</span>}
        </label>
    );
}

export default function EcommercePaymentSettings({ draft, onChange, disabled = false, mobileMoneyAvailable, wavePlatformEnabled, orangeMoneyPlatformEnabled, mode = 'all' }: {
    // Faux hors du Sénégal : Wave et Orange Money ne sont pas proposés à cette boutique.
    mobileMoneyAvailable?: boolean;
    wavePlatformEnabled?: boolean;
    orangeMoneyPlatformEnabled?: boolean;
    draft: PaymentDraft;
    onChange: (patch: Partial<PaymentDraft>) => void;
    disabled?: boolean;
    mode?: 'all' | 'wallets' | 'options';
}) {
    useTranslation();
    const [waveConnected, setWaveConnected] = useState(false);
    const wave = Boolean((draft.wave_phone || '').trim()) || waveConnected;
    const orange = Boolean((draft.orange_money_phone || '').trim() || (draft.orange_money_merchant_code || '').trim());
    const showWave = mobileMoneyAvailable !== false && wavePlatformEnabled !== false;
    const showOrange = mobileMoneyAvailable !== false && orangeMoneyPlatformEnabled !== false;
    const mobileMoney = showWave || showOrange;
    const showWalletsBlock = mode !== 'options' && mobileMoney;
    const showOptionsBlock = mode !== 'wallets';
    return (
        <section className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.02] p-5" aria-labelledby="payment-settings-title">
            <div>
                <h3 id="payment-settings-title" className="text-base font-black text-white">
                    {mode === 'wallets' ? 'Wave et Orange Money' : mobileMoney ? 'Paiement Mobile Money' : 'Livraison et stock'}
                </h3>
                {showWalletsBlock && (
                    <p className="mt-1 text-sm leading-6 text-slate-400">
                        Vos clients vous paient directement ; vous confirmez ensuite « Paiement reçu ».
                    </p>
                )}
            </div>

            {showWalletsBlock && showWave && <Wallet title={trWeb('web_text.wave_a24d60', 'Wave')} active={wave}>
                <Input label={trWeb('web_text.votre_numero_wave_08252b', 'Votre numéro Wave')} type="tel" placeholder="77 123 45 67" value={draft.wave_phone || ''} onChange={(value) => onChange({ wave_phone: value })} disabled={disabled} />
                <Input label={trWeb('web_text.nom_affiche_dans_wave_4f0e3a', 'Nom affiché dans Wave')} hint={trWeb('web_text.le_client_verifie_ce_nom_avant_e30a8f', 'Le client vérifie ce nom avant de payer.')} value={draft.wave_name || ''} onChange={(value) => onChange({ wave_name: value })} disabled={disabled} />
                <div className="md:col-span-2">
                    <Input label={trWeb('web_text.lien_de_paiement_wave_facultatif_2f6db8', 'Lien de paiement Wave (facultatif)')} hint={trWeb('web_text.si_wave_business_vous_a_donne_3b409c', 'Si Wave Business vous a donné un lien de paiement, collez-le : le client l\'ouvrira d\'un geste.')} type="url" name="wave_business_payment_link" autoComplete="off" placeholder="https://…wave.com/…" value={draft.wave_link || ''} onChange={(value) => onChange({ wave_link: value })} disabled={disabled} />
                </div>
                <WaveConnectionSettings disabled={disabled} onStatusChange={setWaveConnected} />
            </Wallet>}

            {showWalletsBlock && showOrange && <Wallet title={trWeb('web_text.orange_money_578246', 'Orange Money')} active={orange}>
                <Input label={trWeb('web_text.votre_numero_orange_money_d5568b', 'Votre numéro Orange Money')} type="tel" placeholder="77 123 45 67" value={draft.orange_money_phone || ''} onChange={(value) => onChange({ orange_money_phone: value })} disabled={disabled} />
                <Input label={trWeb('web_text.nom_affiche_dans_orange_money_ef9011', 'Nom affiché dans Orange Money')} hint={trWeb('web_text.le_client_verifie_ce_nom_avant_e30a8f', 'Le client vérifie ce nom avant de payer.')} value={draft.orange_money_name || ''} onChange={(value) => onChange({ orange_money_name: value })} disabled={disabled} />
                <div className="md:col-span-2">
                    <Input
                        label="Code marchand Orange Money (6 chiffres — QR dynamique & caisse)"
                        hint={trWeb('web_text.utilise_pour_generer_les_qr_codes_222239', 'Utilisé pour générer les QR codes dynamiques de votre boutique en ligne et de votre caisse physique.')}
                        placeholder={trWeb('web_text.code_marchand_a_6_chiffres_821fea', 'Code marchand à 6 chiffres')}
                        value={draft.orange_money_merchant_code || ''}
                        onChange={(value) => onChange({ orange_money_merchant_code: value })}
                        disabled={disabled}
                    />
                </div>
            </Wallet>}

            {showOptionsBlock && (
                <>
                    <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                        <label className="flex items-center justify-between gap-4">
                            <span>
                                <span className="block text-sm font-black text-white">{trWeb('web_text.accepter_le_paiement_a_la_livraison_f6026d', 'Accepter le paiement à la livraison')}</span>
                                <span className="mt-0.5 block text-xs leading-5 text-slate-400">
                                    {mobileMoney
                                        ? 'À domicile ou au retrait en boutique (hors point relais et Denkma).'
                                        : 'À domicile ou au retrait en boutique (hors point relais).'}
                                </span>
                            </span>
                            <input type="checkbox" checked={draft.pay_on_delivery === true} disabled={disabled} onChange={(event) => onChange({ pay_on_delivery: event.target.checked })} className="h-4 w-4 shrink-0 rounded border-white/20 bg-white/10" />
                        </label>

                        <div className="h-px bg-white/10" />

                        <label className="flex items-center justify-between gap-4">
                            <span>
                                <span className="block text-sm font-black text-white">{trWeb('web_text.reserver_le_stock_des_la_commande_4c2509', 'Réserver le stock dès la commande')}</span>
                                <span className="mt-0.5 block text-xs leading-5 text-slate-400">Bloque les articles jusqu&apos;au paiement.</span>
                            </span>
                            <input type="checkbox" checked={draft.reservation_enabled !== false} disabled={disabled} onChange={(event) => onChange({ reservation_enabled: event.target.checked })} className="h-4 w-4 shrink-0 rounded border-white/20 bg-white/10" />
                        </label>

                        {draft.reservation_enabled !== false && (
                            <div className="space-y-2 pt-1">
                                <div className="flex items-center justify-between gap-4">
                                    <span>
                                        <span className="block text-sm font-semibold text-white">Annulation si impayé</span>
                                        {!mobileMoney && <span className="block text-xs text-slate-400">2 h max par carte Stripe.</span>}
                                    </span>
                                    <label className="flex shrink-0 items-center gap-2">
                                        <input type="number" min={1} max={168} step={1} value={draft.unpaid_expiry_hours ?? 24} disabled={disabled}
                                            onChange={(event) => onChange({ unpaid_expiry_hours: Math.max(1, Math.min(168, parseInt(event.target.value, 10) || 24)) })}
                                            className={`${inputClass} w-20 text-center`} />
                                        <span className="text-sm font-semibold text-slate-300">h</span>
                                    </label>
                                </div>
                                <details className="text-xs leading-5 text-slate-400">
                                    <summary className="cursor-pointer font-bold text-primary">En savoir plus</summary>
                                    <p className="mt-1.5">Passé ce délai, la commande impayée est annulée et le stock remis en vente (2 h max par carte Stripe). Les commandes confirmées, annoncées payées ou payables à la livraison n&apos;expirent pas.</p>
                                </details>
                            </div>
                        )}
                    </div>

                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-semibold text-white">Consignes de paiement (facultatif)</span>
                        <textarea value={draft.payment_instructions || ''} disabled={disabled} placeholder="Ex. virement bancaire, espèces au retrait en boutique…" onChange={(event) => onChange({ payment_instructions: event.target.value })} rows={3} className={`${inputClass} resize-none`} />
                    </label>
                </>
            )}
        </section>
    );
}
