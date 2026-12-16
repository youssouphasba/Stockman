'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Save, SlidersHorizontal, ShieldCheck } from 'lucide-react';
import { userFeatures as userFeaturesApi } from '../services/api';
import {
    DEFAULT_KITCHEN_STATIONS,
    getDefaultRestaurantServiceSettings,
    type PackagingFeeMode,
    type PaymentTiming,
    type RestaurantServiceMode,
    type RestaurantServiceSettings,
    type ServiceType,
    type StockoutBehavior,
    type TableStatusAfterPay,
} from '../../../shared/restaurant';

type Props = {
    sector?: string | null;
    foodProfile?: string | null;
    onNotify?: (tone: 'success' | 'error', message: string) => void;
};

export default function RestaurantServiceSettingsPanel({ sector, foodProfile, onNotify }: Props) {
    const profile = foodProfile || sector || 'restaurant';
    const isBakery = profile === 'boulangerie';

    const [form, setForm] = useState<RestaurantServiceSettings>(() =>
        getDefaultRestaurantServiceSettings(sector)
    );
    const [stationsText, setStationsText] = useState(DEFAULT_KITCHEN_STATIONS.join(', '));
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [consultationOnly, setConsultationOnly] = useState(false);

    const loadSettings = useCallback(() => {
        setLoading(true);
        setLoadError(null);
        userFeaturesApi
            .get()
            .then((res) => {
                const next =
                    res.restaurant_settings ||
                    getDefaultRestaurantServiceSettings(res.sector, res.restaurant_service_mode);
                setForm(next);
                setStationsText((next.kitchen_stations || DEFAULT_KITCHEN_STATIONS).join(', '));
                setConsultationOnly(Boolean((res as any).web_consultation_only));
            })
            .catch((err: any) => {
                // Valeurs par défaut non fiables : enregistrement bloqué jusqu'à un chargement réussi.
                setLoadError(err?.message || 'Impossible de charger vos réglages actuels.');
            })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => { loadSettings(); }, [loadSettings, sector, foodProfile]);

    const updateField = <K extends keyof RestaurantServiceSettings>(key: K, value: RestaurantServiceSettings[K]) => {
        setForm((prev) => ({ ...prev, [key]: value }));
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (loadError || consultationOnly) return;
        if (form.kitchen_warning_minutes >= form.kitchen_urgency_minutes) {
            onNotify?.('error', 'Le seuil « Attention » cuisine doit être inférieur au seuil « Urgent ».');
            return;
        }
        const parsedStations = stationsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 8);
        if (parsedStations.length === 0) {
            onNotify?.('error', 'Indiquez au moins un poste de préparation.');
            return;
        }
        setSaving(true);
        try {
            const res = await userFeaturesApi.updateRestaurantSettings({
                ...form,
                kitchen_stations: parsedStations,
            });
            if (res?.restaurant_settings) {
                setForm(res.restaurant_settings);
                setStationsText((res.restaurant_settings.kitchen_stations || DEFAULT_KITCHEN_STATIONS).join(', '));
            }
            onNotify?.('success', 'Réglages du service enregistrés.');
        } catch (err: any) {
            onNotify?.('error', err?.message || 'Impossible d’enregistrer les réglages du service.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="glass-card p-8 flex justify-center">
                <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    const chipClass = (active: boolean) =>
        `px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
            active
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
        }`;

    if (loadError) {
        return (
            <div className="glass-card p-8 space-y-4">
                <h3 className="text-lg font-black text-red-300">Réglages actuels non chargés</h3>
                <p className="text-sm text-slate-300">{loadError} L’enregistrement est bloqué pour ne pas écraser votre configuration avec des valeurs par défaut.</p>
                <button type="button" onClick={loadSettings} className="btn-primary px-5 py-2.5 rounded-2xl font-bold text-sm">Réessayer</button>
            </div>
        );
    }

    return (
        <form onSubmit={handleSave} className="space-y-6">
            {consultationOnly && (
                <div className="glass-card p-4 text-sm text-amber-200">
                    Web en consultation (Starter/Pro) : ces réglages se modifient depuis l’application mobile. Le serveur refuse toute modification web sur ces plans.
                </div>
            )}
            <fieldset disabled={consultationOnly} className="space-y-6 border-0 p-0 m-0 min-w-0">
            <section className="glass-card p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h3 className="flex items-center gap-3 text-xl font-black text-white">
                            <SlidersHorizontal size={22} className="text-primary" />
                            Réglages du service — Essentiels
                        </h3>
                        <p className="mt-2 text-sm text-slate-400">
                            Adaptez la caisse, la prise de commande et la cuisine à votre mode de fonctionnement.
                        </p>
                    </div>
                    <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                        Établissement
                    </span>
                </div>

                {!isBakery && (
                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">Mode de service</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'table', label: 'Service à table' },
                                { key: 'counter', label: 'Comptoir / Fast-food' },
                                { key: 'hybrid', label: 'Hybride (Comptoir + Tables)' },
                            ] as Array<{ key: RestaurantServiceMode; label: string }>).map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => updateField('restaurant_service_mode', opt.key)}
                                    className={chipClass(form.restaurant_service_mode === opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">Type de commande par défaut en caisse</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'dine_in', label: 'Sur place' },
                                { key: 'takeaway', label: 'À emporter' },
                                { key: 'delivery', label: 'Livraison' },
                            ] as Array<{ key: ServiceType; label: string }>).map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => updateField('default_order_type', opt.key)}
                                    className={chipClass(form.default_order_type === opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">Quand encaisse-t-on le client ?</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'before_prep', label: 'À la commande' },
                                { key: 'after_meal', label: 'En fin de repas' },
                                { key: 'both', label: 'Les deux' },
                            ] as Array<{ key: PaymentTiming; label: string }>).map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => updateField('payment_timing', opt.key)}
                                    className={chipClass(form.payment_timing === opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">
                            Emballage automatique (À emporter & Livraison)
                        </label>
                        <p className="text-xs text-slate-400">Laissez 0 pour ne rien facturer en supplément.</p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                                type="number"
                                min={0}
                                step="any"
                                value={form.packaging_fee_amount}
                                onChange={(e) => updateField('packaging_fee_amount', Math.max(0, Number(e.target.value) || 0))}
                                className="w-28 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-primary"
                            />
                            {([
                                { key: 'per_order', label: 'Par commande' },
                                { key: 'per_item', label: 'Par article' },
                            ] as Array<{ key: PackagingFeeMode; label: string }>).map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => updateField('packaging_fee_mode', opt.key)}
                                    className={chipClass(form.packaging_fee_mode === opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {!isBakery && (
                        <div className="space-y-2">
                            <label className="text-sm font-bold text-white block">Délais d’alerte cuisine (minutes)</label>
                            <div className="grid grid-cols-2 gap-3 pt-1">
                                <div>
                                    <span className="text-xs font-semibold text-amber-400 block mb-1">Attention (orange)</span>
                                    <input
                                        type="number"
                                        min={2}
                                        max={55}
                                        value={form.kitchen_warning_minutes}
                                        onChange={(e) => updateField('kitchen_warning_minutes', Math.max(2, Math.min(55, Number(e.target.value) || 5)))}
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-primary"
                                    />
                                </div>
                                <div>
                                    <span className="text-xs font-semibold text-rose-400 block mb-1">Urgent (rouge)</span>
                                    <input
                                        type="number"
                                        min={3}
                                        max={60}
                                        value={form.kitchen_urgency_minutes}
                                        onChange={(e) => updateField('kitchen_urgency_minutes', Math.max(3, Math.min(60, Number(e.target.value) || 15)))}
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-primary"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">En cas de rupture de stock sur un plat</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'warn', label: 'Avertir sans bloquer' },
                                { key: 'block', label: 'Bloquer la vente' },
                            ] as Array<{ key: StockoutBehavior; label: string }>).map((opt) => (
                                <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => updateField('stockout_behavior', opt.key)}
                                    className={chipClass(form.stockout_behavior === opt.key)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {!isBakery && form.restaurant_service_mode !== 'counter' && (
                        <div className="space-y-2">
                            <label className="text-sm font-bold text-white block">Après l’encaissement d’une table</label>
                            <div className="flex flex-wrap gap-2">
                                {([
                                    { key: 'free', label: 'Libre tout de suite' },
                                    { key: 'cleaning', label: 'Passer en « À nettoyer »' },
                                ] as Array<{ key: TableStatusAfterPay; label: string }>).map((opt) => (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => updateField('table_status_after_pay', opt.key)}
                                        className={chipClass(form.table_status_after_pay === opt.key)}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </section>

            {/* NIVEAU 2 : SÉCURITÉ & AVANCÉ */}
            <section className="glass-card overflow-hidden">
                <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="w-full flex items-center justify-between p-6 text-left hover:bg-white/[0.03] transition"
                >
                    <div className="flex items-center gap-3">
                        <ShieldCheck size={22} className="text-amber-400" />
                        <div>
                            <h3 className="text-lg font-black text-white">Sécurité et réglages avancés</h3>
                            <p className="text-xs text-slate-400 mt-0.5">
                                PIN gérant sur annulation, postes cuisine personnalisés, clôture à l’aveugle, pourboires…
                            </p>
                        </div>
                    </div>
                    <ChevronDown size={20} className={`text-slate-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
                </button>

                {showAdvanced && (
                    <div className="p-8 pt-2 border-t border-white/10 space-y-6">
                        {!isBakery && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-white block">
                                        Postes de préparation (séparés par une virgule)
                                    </label>
                                    <input
                                        type="text"
                                        value={stationsText}
                                        onChange={(e) => setStationsText(e.target.value)}
                                        placeholder="Chaud, Froid, Bar, Grillade"
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-white block">Frais de service par défaut (%)</label>
                                    <div className="flex flex-wrap gap-2">
                                        {[0, 5, 10, 15].map((pct) => (
                                            <button
                                                key={pct}
                                                type="button"
                                                onClick={() => updateField('default_service_charge_percent', pct)}
                                                className={chipClass(form.default_service_charge_percent === pct)}
                                            >
                                                {pct}%
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {([
                                { key: 'enable_call_number', label: 'Numéro d’appel client (#01, #02…)', hint: 'Remis à zéro chaque matin' },
                                ...(!isBakery ? [{ key: 'kitchen_sound_alert', label: 'Alerte nouveau ticket en cuisine', hint: 'Son sur web, vibration sur mobile, à chaque nouveau ticket' }] : []),
                                { key: 'enable_tips', label: 'Activer les pourboires en caisse', hint: 'Affiche la saisie pourboire à l’encaissement' },
                                { key: 'require_delivery_customer', label: 'Client obligatoire en livraison', hint: 'Demande nom / téléphone avant d’encaisser' },
                                ...(!isBakery && form.restaurant_service_mode !== 'counter'
                                    ? [{ key: 'require_covers', label: 'Nombre de couverts obligatoire', hint: 'Suivi du panier moyen par couvert' }]
                                    : []),
                                { key: 'require_manager_pin_for_void', label: 'PIN gérant pour annuler un plat envoyé en cuisine', hint: 'Bloque l’annulation par un serveur sans code PIN gérant' },
                                { key: 'require_manager_pin_for_discount', label: 'PIN gérant pour accorder une remise', hint: 'Protège contre les remises non autorisées' },
                                { key: 'blind_cash_close', label: 'Clôture de caisse à l’aveugle (Z)', hint: 'Masque le montant attendu en tiroir avant le comptage des espèces lors de la clôture Z' },
                            ] as Array<{ key: keyof RestaurantServiceSettings; label: string; hint: string }>).map((item) => {
                                const checked = Boolean(form[item.key]);
                                return (
                                    <label
                                        key={item.key}
                                        className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 cursor-pointer hover:bg-white/[0.05]"
                                    >
                                        <div>
                                            <div className="text-sm font-bold text-white">{item.label}</div>
                                            <div className="text-xs text-slate-400 mt-0.5">{item.hint}</div>
                                        </div>
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) => updateField(item.key, e.target.checked as any)}
                                            className="mt-1 h-4 w-4 accent-emerald-500 shrink-0"
                                        />
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                )}
            </section>

            <div className="flex justify-end">
                <button
                    type="submit"
                    disabled={saving || consultationOnly || Boolean(loadError)}
                    className="btn-primary inline-flex items-center gap-2 px-6 py-3 rounded-2xl font-bold text-sm disabled:opacity-50"
                >
                    <Save size={16} />
                    {saving ? 'Enregistrement…' : 'Enregistrer les réglages du service'}
                </button>
            </div>
            </fieldset>
        </form>
    );
}
