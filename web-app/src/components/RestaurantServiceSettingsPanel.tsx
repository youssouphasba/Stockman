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
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
    sector?: string | null;
    foodProfile?: string | null;
    onNotify?: (tone: 'success' | 'error', message: string) => void;
};

export default function RestaurantServiceSettingsPanel({ sector, foodProfile, onNotify }: Props) {
    useTranslation();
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
                setLoadError(err?.message || trWeb('web_text.impossible_de_charger_vos_reglages_actuels_50bfb3', 'Impossible de charger vos réglages actuels.'));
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
                <h3 className="text-lg font-black text-red-300">{trWeb('web_text.reglages_actuels_non_charges_157304', 'Réglages actuels non chargés')}</h3>
                <p className="text-sm text-slate-300">{loadError} {trWeb('web_text.l_enregistrement_est_bloque_pour_ne_47d27f', 'L’enregistrement est bloqué pour ne pas écraser votre configuration avec des valeurs par défaut.')}</p>
                <button type="button" onClick={loadSettings} className="btn-primary px-5 py-2.5 rounded-2xl font-bold text-sm">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
            </div>
        );
    }

    return (
        <form onSubmit={handleSave} className="space-y-6">
            {consultationOnly && (
                <div className="glass-card p-4 text-sm text-amber-200">
                    {trWeb('web_text.web_en_consultation_starter_pro_ces_8daecd', 'Web en consultation (Starter/Pro) : ces réglages se modifient depuis l’application mobile. Le serveur refuse toute modification web sur ces plans.')} </div>
            )}
            <fieldset disabled={consultationOnly} className="space-y-6 border-0 p-0 m-0 min-w-0">
            <section className="glass-card p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h3 className="flex items-center gap-3 text-xl font-black text-white">
                            <SlidersHorizontal size={22} className="text-primary" />
                            {trWeb('web_text.reglages_du_service_essentiels_b0c925', 'Réglages du service — Essentiels')} </h3>
                        <p className="mt-2 text-sm text-slate-400">
                            {trWeb('web_text.adaptez_la_caisse_la_prise_de_688785', 'Adaptez la caisse, la prise de commande et la cuisine à votre mode de fonctionnement.')} </p>
                    </div>
                    <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                        {trWeb('web_text.etablissement_e2d294', 'Établissement')} </span>
                </div>

                {!isBakery && (
                    <div className="space-y-2">
                        <label className="text-sm font-bold text-white block">{trWeb('web_text.mode_de_service_ed502e', 'Mode de service')}</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'table', label: trWeb('web_text.service_a_table_29aef4', 'Service à table') },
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
                        <label className="text-sm font-bold text-white block">{trWeb('web_text.type_de_commande_par_defaut_en_e34b5a', 'Type de commande par défaut en caisse')}</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'dine_in', label: trWeb('web_text.sur_place_40f4d0', 'Sur place') },
                                { key: 'takeaway', label: trWeb('web_text.a_emporter_ffb3b2', 'À emporter') },
                                { key: 'delivery', label: trWeb('web_text.livraison_5755a8', 'Livraison') },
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
                        <label className="text-sm font-bold text-white block">{trWeb('web_text.quand_encaisse_t_on_le_client_fbf2a0', 'Quand encaisse-t-on le client ?')}</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'before_prep', label: trWeb('web_text.a_la_commande_32dd57', 'À la commande') },
                                { key: 'after_meal', label: trWeb('web_text.en_fin_de_repas_56a7f6', 'En fin de repas') },
                                { key: 'both', label: trWeb('web_text.les_deux_90db01', 'Les deux') },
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
                            {trWeb('web_text.emballage_automatique_a_emporter_livraison_25c49c', 'Emballage automatique (À emporter & Livraison)')} </label>
                        <p className="text-xs text-slate-400">{trWeb('web_text.laissez_0_pour_ne_rien_facturer_0a4f42', 'Laissez 0 pour ne rien facturer en supplément.')}</p>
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
                                { key: 'per_order', label: trWeb('web_text.par_commande_b7077a', 'Par commande') },
                                { key: 'per_item', label: trWeb('web_text.par_article_084d96', 'Par article') },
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
                            <label className="text-sm font-bold text-white block">{trWeb('web_text.delais_d_alerte_cuisine_minutes_a7d6eb', 'Délais d’alerte cuisine (minutes)')}</label>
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
                        <label className="text-sm font-bold text-white block">{trWeb('web_text.en_cas_de_rupture_de_stock_3970b0', 'En cas de rupture de stock sur un plat')}</label>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { key: 'warn', label: trWeb('web_text.avertir_sans_bloquer_8d77fa', 'Avertir sans bloquer') },
                                { key: 'block', label: trWeb('web_text.bloquer_la_vente_f60d70', 'Bloquer la vente') },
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
                            <label className="text-sm font-bold text-white block">{trWeb('web_text.apres_l_encaissement_d_une_table_267767', 'Après l’encaissement d’une table')}</label>
                            <div className="flex flex-wrap gap-2">
                                {([
                                    { key: 'free', label: trWeb('web_text.libre_tout_de_suite_d29f93', 'Libre tout de suite') },
                                    { key: 'cleaning', label: trWeb('web_text.passer_en_a_nettoyer_1241a4', 'Passer en « À nettoyer »') },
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
                            <h3 className="text-lg font-black text-white">{trWeb('web_text.securite_et_reglages_avances_cf8abd', 'Sécurité et réglages avancés')}</h3>
                            <p className="text-xs text-slate-400 mt-0.5">
                                {trWeb('web_text.pin_gerant_sur_annulation_postes_cuisine_908b5c', 'PIN gérant sur annulation, postes cuisine personnalisés, clôture à l’aveugle, pourboires…')} </p>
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
                                        {trWeb('web_text.postes_de_preparation_separes_par_une_e594e6', 'Postes de préparation (séparés par une virgule)')} </label>
                                    <input
                                        type="text"
                                        value={stationsText}
                                        onChange={(e) => setStationsText(e.target.value)}
                                        placeholder="Chaud, Froid, Bar, Grillade"
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-white block">{trWeb('web_text.frais_de_service_par_defaut_b988d9', 'Frais de service par défaut (%)')}</label>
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
                                { key: 'enable_call_number', label: trWeb('web_text.numero_d_appel_client_01_02_587fa9', 'Numéro d’appel client (#01, #02…)'), hint: trWeb('web_text.remis_a_zero_chaque_matin_c07ca7', 'Remis à zéro chaque matin') },
                                ...(!isBakery ? [{ key: 'kitchen_sound_alert', label: trWeb('web_text.alerte_nouveau_ticket_en_cuisine_7b19c5', 'Alerte nouveau ticket en cuisine'), hint: trWeb('web_text.son_sur_web_vibration_sur_mobile_478c51', 'Son sur web, vibration sur mobile, à chaque nouveau ticket') }] : []),
                                { key: 'enable_tips', label: trWeb('web_text.activer_les_pourboires_en_caisse_02a31d', 'Activer les pourboires en caisse'), hint: trWeb('web_text.affiche_la_saisie_pourboire_a_l_0d4eb5', 'Affiche la saisie pourboire à l’encaissement') },
                                { key: 'require_delivery_customer', label: trWeb('web_text.client_obligatoire_en_livraison_314189', 'Client obligatoire en livraison'), hint: trWeb('web_text.demande_nom_telephone_avant_d_encaisser_c006ff', 'Demande nom / téléphone avant d’encaisser') },
                                ...(!isBakery && form.restaurant_service_mode !== 'counter'
                                    ? [{ key: 'require_covers', label: trWeb('web_text.nombre_de_couverts_obligatoire_70f089', 'Nombre de couverts obligatoire'), hint: trWeb('web_text.suivi_du_panier_moyen_par_couvert_9a79ec', 'Suivi du panier moyen par couvert') }]
                                    : []),
                                { key: 'require_manager_pin_for_void', label: trWeb('web_text.pin_gerant_pour_annuler_un_plat_8372d5', 'PIN gérant pour annuler un plat envoyé en cuisine'), hint: trWeb('web_text.bloque_l_annulation_par_un_serveur_bae395', 'Bloque l’annulation par un serveur sans code PIN gérant') },
                                { key: 'require_manager_pin_for_discount', label: trWeb('web_text.pin_gerant_pour_accorder_une_remise_e7a856', 'PIN gérant pour accorder une remise'), hint: trWeb('web_text.protege_contre_les_remises_non_autorisees_c26679', 'Protège contre les remises non autorisées') },
                                { key: 'blind_cash_close', label: trWeb('web_text.cloture_de_caisse_a_l_aveugle_9c32ec', 'Clôture de caisse à l’aveugle (Z)'), hint: trWeb('web_text.masque_le_montant_attendu_en_tiroir_ce9fe9', 'Masque le montant attendu en tiroir avant le comptage des espèces lors de la clôture Z') },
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
                    {saving ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.enregistrer_les_reglages_du_service_ab9210', 'Enregistrer les réglages du service')}
                </button>
            </div>
            </fieldset>
        </form>
    );
}
