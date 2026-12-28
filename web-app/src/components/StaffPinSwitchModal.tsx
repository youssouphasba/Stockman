'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, X, Delete, UserCheck } from 'lucide-react';
import { staffPin, type PinOperator, type User } from '../services/api';
import { COMMERCE_STAFF_ROLE_PRESETS, STAFF_ROLE_PRESETS } from '../../../shared/restaurant';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

interface Props {
    isOpen: boolean;
    currentUser?: User | null;
    onClose: () => void;
    onSwitched?: (user: User) => void;
}

const ROLE_LABELS: Record<string, string> = Object.fromEntries(
    [...STAFF_ROLE_PRESETS, ...COMMERCE_STAFF_ROLE_PRESETS].map((p) => [p.key, p.label]),
);

export default function StaffPinSwitchModal({ isOpen, currentUser, onClose, onSwitched }: Props) {
    useTranslation();
    const [operators, setOperators] = useState<PinOperator[]>([]);
    const [selectedUserId, setSelectedUserId] = useState<string>('');
    const [pin, setPin] = useState('');
    const [mode, setMode] = useState<'switch' | 'set_my_pin'>('switch');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setPin('');
        setError(null);
        setInfo(null);
        setMode('switch');
        setSelectedUserId('');
        staffPin
            .operators()
            .then((list) => setOperators(Array.isArray(list) ? list : []))
            .catch(() => setOperators([]));
    }, [isOpen]);

    if (!isOpen) return null;

    const appendDigit = (digit: string) => {
        setError(null);
        setInfo(null);
        setPin((prev) => (prev.length >= 6 ? prev : prev + digit));
    };

    const handleSubmit = async () => {
        if (pin.length < 4) {
            setError(trWeb('web_text.saisissez_un_code_pin_de_4_bc7a53', 'Saisissez un code PIN de 4 à 6 chiffres.'));
            return;
        }
        setLoading(true);
        setError(null);
        try {
            if (mode === 'set_my_pin') {
                await staffPin.setMyPin(pin);
                setInfo(trWeb('web_text.votre_code_pin_rapide_est_enregistre_655f8a', 'Votre code PIN rapide est enregistré.'));
                const updated = await staffPin.operators().catch(() => operators);
                setOperators(Array.isArray(updated) ? updated : operators);
                setPin('');
                setMode('switch');
            } else {
                const res = await staffPin.switchPin(pin, selectedUserId || undefined);
                if (res?.user) {
                    onSwitched?.(res.user);
                    onClose();
                    if (!onSwitched) {
                        window.location.reload();
                    }
                }
            }
        } catch (err: any) {
            setError(err?.message || 'Code PIN incorrect.');
            setPin('');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0f172a] p-5 shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <h3 className="text-base font-black text-white flex items-center gap-2">
                            <KeyRound size={18} className="text-primary" />
                            {mode === 'set_my_pin' ? 'Mon code PIN rapide' : trWeb('web_text.changer_d_operateur_815176', 'Changer d’opérateur')}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Actif : {currentUser?.name || trWeb('web_text.operateur_4577d0', 'Opérateur')}
                            {currentUser?.staff_role_preset && ROLE_LABELS[currentUser.staff_role_preset]
                                ? ` · ${ROLE_LABELS[currentUser.staff_role_preset]}`
                                : ''}
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10">
                        <X size={18} />
                    </button>
                </div>

                {mode === 'switch' && operators.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                        <button
                            type="button"
                            onClick={() => setSelectedUserId('')}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                                !selectedUserId ? 'border-primary bg-primary/20 text-primary' : 'border-white/10 text-slate-400 hover:text-white'
                            }`}
                        >
                            {trWeb('web_text.auto_par_pin_db0883', 'Auto (par PIN)')} </button>
                        {operators.map((op) => {
                            const active = selectedUserId === op.user_id;
                            const roleLabel = op.staff_role_preset ? ROLE_LABELS[op.staff_role_preset] : op.role === 'shopkeeper' ? trWeb('web_text.gerant_c5d649', 'Gérant') : trWeb('web_text.equipe_1a7daf', 'Équipe');
                            return (
                                <button
                                    key={op.user_id}
                                    type="button"
                                    onClick={() => setSelectedUserId(op.user_id)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                                        active ? 'border-primary bg-primary/20 text-primary' : 'border-white/10 text-slate-300 hover:bg-white/5'
                                    }`}
                                >
                                    {op.name} <span className="opacity-60 font-normal">({roleLabel})</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className="flex items-center justify-center gap-3 py-2">
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <span
                            key={idx}
                            className={`w-3.5 h-3.5 rounded-full border-2 transition ${
                                idx < pin.length ? 'bg-primary border-primary' : 'border-white/25'
                            }`}
                        />
                    ))}
                </div>

                {error && <p className="text-xs text-center font-semibold text-rose-400">{error}</p>}
                {info && <p className="text-xs text-center font-semibold text-emerald-400">{info}</p>}

                <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'DEL'].map((key) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => {
                                if (key === 'C') setPin('');
                                else if (key === 'DEL') setPin((p) => p.slice(0, -1));
                                else appendDigit(key);
                            }}
                            className="py-3 rounded-xl border border-white/10 bg-white/5 text-white font-bold text-lg hover:bg-white/10 transition flex items-center justify-center"
                        >
                            {key === 'DEL' ? <Delete size={18} /> : key}
                        </button>
                    ))}
                </div>

                <button
                    type="button"
                    disabled={loading || pin.length < 4}
                    onClick={() => void handleSubmit()}
                    className="w-full py-3 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
                >
                    <UserCheck size={16} />
                    {loading ? 'Validation...' : mode === 'set_my_pin' ? 'Enregistrer mon PIN' : trWeb('web_text.valider_le_changement_ee534b', 'Valider le changement')}
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setMode((m) => (m === 'switch' ? 'set_my_pin' : 'switch'));
                        setPin('');
                        setError(null);
                        setInfo(null);
                    }}
                    className="w-full text-center text-xs font-semibold text-primary hover:underline"
                >
                    {mode === 'switch' ? trWeb('web_text.definir_ou_modifier_mon_propre_code_54f6ed', 'Définir ou modifier mon propre code PIN') : trWeb('web_text.retour_au_changement_d_operateur_c3e14b', 'Retour au changement d’opérateur')}
                </button>
            </div>
        </div>
    );
}
