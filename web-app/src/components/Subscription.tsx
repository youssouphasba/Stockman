'use client';

import { useFeedback } from './ui/Feedback';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    Clock,
    CreditCard,
    Download,
    Globe2,
    History,
    Mail,
    RefreshCw,
    Save,
    ShieldCheck,
    Smartphone,
    Star,
    ExternalLink,
    QrCode,
    X,
    Zap,
} from 'lucide-react';
import { orangeMoney as orangeMoneyApi, settings as settingsApi, subscription as subApi, userFeatures as userFeaturesApi, type OrangeMoneyIntent, type OrangeMoneyStatus, type SubscriptionData } from '../services/api';
import { RESTAURANT_SUBSCRIPTION_FEATURES } from '../../../shared/restaurant';
import { COUNTRIES, getCountryName } from '@/data/countries';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb, getWebLocale } from '../lib/webText';

type PlanId = 'starter' | 'pro' | 'enterprise';

const PLAN_META: Record<PlanId, { icon: typeof Smartphone; color: string; bg: string; popular: boolean; features: string[] }> = {
    starter: {
        icon: Smartphone,
        color: 'text-blue-400',
        bg: 'bg-blue-500/10',
        popular: false,
        get features() { return [
            'Application mobile complete',
            '1 boutique',
            '1 utilisateur',
            trWeb('web_text.stock_ventes_et_alertes_de_base_59addf', 'Stock, ventes et alertes de base'),
        ]; },
    },
    pro: {
        icon: Zap,
        color: 'text-amber-400',
        bg: 'bg-amber-500/10',
        popular: false,
        get features() { return [
            'Application mobile complete',
            '2 boutiques',
            'Jusqu a 5 utilisateurs',
            trWeb('web_text.gestion_equipe_et_permissions_mobile_8a8fbd', 'Gestion equipe et permissions mobile'),
            'Support operationnel renforce',
        ]; },
    },
    enterprise: {
        icon: Star,
        color: 'text-primary',
        bg: 'bg-primary/10',
        popular: true,
        get features() { return [
            trWeb('web_text.produits_et_stocks_illimites_f8bd91', 'Produits et stocks illimites'),
            'Equipes illimitees',
            'Multi-boutiques illimitees',
            'Back-office web avance',
            trWeb('web_text.crm_finance_et_analytics_web_07a130', 'CRM, finance et analytics web'),
            'Support prioritaire',
        ]; },
    },
};

function formatDemoTypeLabel(demoType: string | null) {
    switch (demoType) {
        case 'retail':
            return trWeb('web_text.commerce_d3440a', 'Commerce');
        case 'restaurant':
            return trWeb('web_text.restaurant_3585d7', 'Restaurant');
        case 'enterprise':
            return trWeb('web_text.enterprise_b4afff', 'Enterprise');
        default:
            return trWeb('web_text.demo_e52c85', 'Demo');
    }
}

function isAllowedCheckoutUrl(rawUrl: string) {
    try {
        const parsed = new URL(rawUrl);
        const hostname = parsed.hostname.toLowerCase();
        return (
            parsed.protocol === 'https:' &&
            (
                hostname === 'checkout.stripe.com' ||
                hostname.endsWith('.stripe.com')
            )
        );
    } catch {
        return false;
    }
}

export default function Subscription({ enterpriseOfferRequest = 0, onEnterpriseOfferShown }: {
    enterpriseOfferRequest?: number;
    onEnterpriseOfferShown?: () => void;
}) {
    const { notify } = useFeedback();
    const { t, i18n } = useTranslation();
    const enterpriseOfferRef = useRef<HTMLDivElement>(null);
    const [subDetails, setSubDetails] = useState<SubscriptionData | null>(null);
    const [loading, setLoading] = useState(true);
    const [purchasing, setPurchasing] = useState<'stripe' | 'orange_money' | null>(null);
    const [omStatus, setOmStatus] = useState<OrangeMoneyStatus | null>(null);
    const [omIntent, setOmIntent] = useState<OrangeMoneyIntent | null>(null);
    const [omSimulating, setOmSimulating] = useState(false);
    const [isRestaurantAccount, setIsRestaurantAccount] = useState(false);

    useEffect(() => {
        void orangeMoneyApi.status().then(setOmStatus).catch(() => null);
        void userFeaturesApi.get().then((f) => setIsRestaurantAccount(Boolean(f?.is_restaurant))).catch(() => null);
    }, []);
    const [error, setError] = useState<string | null>(null);
    const [billingContactName, setBillingContactName] = useState('');
    const [billingContactEmail, setBillingContactEmail] = useState('');
    const [savingBillingContact, setSavingBillingContact] = useState(false);

    useEffect(() => {
        void loadSubDetails();
    }, []);

    useEffect(() => {
        if (loading || !enterpriseOfferRef.current || !enterpriseOfferRequest) return;
        enterpriseOfferRef.current.scrollIntoView({ block: 'start' });
        enterpriseOfferRef.current.focus({ preventScroll: true });
        onEnterpriseOfferShown?.();
    }, [enterpriseOfferRequest, loading, onEnterpriseOfferShown, subDetails]);

    const loadSubDetails = async () => {
        setLoading(true);
        try {
            setError(null);
            const data = await subApi.getDetails();
            setSubDetails(data);
            setBillingContactName(data.billing_contact_name || '');
            setBillingContactEmail(data.billing_contact_email || '');
        } catch (err: any) {
            console.error('Subscription details error', err);
            setError(err.message || trWeb('web_text.erreur_de_chargement_d75684', 'Erreur de chargement'));
        } finally {
            setLoading(false);
        }
    };

    const handleStripe = async (plan: PlanId) => {
        setPurchasing('stripe');
        try {
            const { checkout_url } = await subApi.stripeCheckout(plan);
            if (!isAllowedCheckoutUrl(checkout_url)) {
                throw new Error(trWeb('web_text.url_de_paiement_non_autorisee_ce9a50', 'URL de paiement non autorisee'));
            }
            window.location.href = checkout_url;
        } catch (err) {
            console.error('Stripe init error', err);
            notify(trWeb('web_text.erreur_lors_de_l_initialisation_du_1b077e', 'Erreur lors de l\'initialisation du paiement par carte.'), 'error');
        } finally {
            setPurchasing(null);
        }
    };

    const handleOrangeMoney = async (plan: PlanId) => {
        setPurchasing('orange_money');
        try {
            const intent = await orangeMoneyApi.createSubscriptionCheckout(plan);
            setOmIntent(intent);
        } catch (err: any) {
            console.error('Orange Money init error', err);
            notify(err?.message || trWeb('web_text.erreur_lors_de_l_initialisation_du_315b2e', 'Erreur lors de l\'initialisation du paiement Orange Money.'), 'error');
        } finally {
            setPurchasing(null);
        }
    };

    const handleSimulateOrangeMoney = async () => {
        if (!omIntent || omIntent.environment !== 'sandbox' || omSimulating) return;
        setOmSimulating(true);
        try {
            const res = await orangeMoneyApi.simulateSandboxPayment(omIntent.payment_ref, 'SUCCESS');
            setOmIntent(res.payment);
            if (res.payment.status === 'paid') {
                notify(trWeb('web_text.paiement_orange_money_confirme_abonnement_active_9cafde', 'Paiement Orange Money confirmé ! Abonnement activé.'), 'success');
                await loadSubDetails();
            }
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.echec_de_la_simulation_orange_money_8fe140', 'Échec de la simulation Orange Money.'), 'error');
        } finally {
            setOmSimulating(false);
        }
    };

    useEffect(() => {
        if (!omIntent || omIntent.status !== 'pending') return undefined;
        let cancelled = false;
        const timer = window.setInterval(async () => {
            try {
                const updated = await orangeMoneyApi.getPaymentStatus(omIntent.payment_ref);
                if (cancelled) return;
                setOmIntent(updated);
                if (updated.status === 'paid') {
                    notify(trWeb('web_text.paiement_orange_money_confirme_votre_abonnement_d09aea', 'Paiement Orange Money confirmé ! Votre abonnement est activé.'), 'success');
                    await loadSubDetails();
                } else if (updated.status === 'failed' || updated.status === 'cancelled' || updated.status === 'expired') {
                    notify(trWeb('web_text.le_paiement_orange_money_a_expire_560333', 'Le paiement Orange Money a expiré ou été annulé.'), 'error');
                }
            } catch {
                // Réessayer au prochain cycle
            }
        }, 3000);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [omIntent?.payment_ref, omIntent?.status]);

    const handleBillingContactSave = async () => {
        setSavingBillingContact(true);
        try {
            await settingsApi.update({
                billing_contact_name: billingContactName,
                billing_contact_email: billingContactEmail,
            });
            await loadSubDetails();
        } catch (err) {
            console.error('Billing contact update error', err);
            notify(trWeb('web_text.erreur_lors_de_la_mise_a_4c1616', 'Erreur lors de la mise a jour du contact de facturation.'), 'error');
        } finally {
            setSavingBillingContact(false);
        }
    };

    if (loading) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
            </div>
        );
    }
    if (!subDetails) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-background p-8 text-center text-slate-300">
                <p role="status">{t('home.web_read_only.subscription_load_error')}</p>
                <button type="button" onClick={() => void loadSubDetails()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary/15 px-3 font-semibold text-primary">
                    <RefreshCw size={16} aria-hidden="true" />
                    {t('home.web_read_only.retry')}
                </button>
            </div>
        );
    }

    const currentPlan = (subDetails.plan || 'starter') as PlanId;
    const isActive = subDetails.status === 'active';
    const accessPhase = subDetails.subscription_access_phase || 'active';
    const currency = subDetails.currency || 'XOF';
    const shouldHighlightEnterpriseUpgrade = currentPlan !== 'enterprise';
    const billingCountry = COUNTRIES.find((country) => country.code === subDetails.country_code) || COUNTRIES[0];
    const plans = (['starter', 'pro', 'enterprise'] as PlanId[]).map((planId) => {
        const quote = subDetails.effective_prices?.[planId];
        return {
            id: planId,
            name: planId.charAt(0).toUpperCase() + planId.slice(1),
            price: quote?.display_price || t('home.web_read_only.price_unavailable'),
            provider: quote?.provider || subDetails.recommended_checkout_provider || 'stripe',
            ...PLAN_META[planId],
            features: isRestaurantAccount
                ? RESTAURANT_SUBSCRIPTION_FEATURES[planId].features
                : PLAN_META[planId].features,
        };
    });

    const subscriptionSteps: GuideStep[] = [
        {
            title: trWeb('web_text.role_de_cet_ecran_bb9a5e', 'Rôle de cet écran'),
            content: trWeb('web_text.cet_ecran_vous_permet_de_suivre_ab5a59', 'Cet écran vous permet de suivre votre formule, votre statut d\'accès, votre devise de facturation et le bon canal de paiement. C\'est l\'endroit à consulter avant un renouvellement, un changement de formule ou un contrôle de facturation.'),
        },
        {
            title: trWeb('web_text.comprendre_votre_statut_actuel_33ebdf', 'Comprendre votre statut actuel'),
            content: trWeb('web_text.le_grand_bloc_du_haut_vous_eb60d6', 'Le grand bloc du haut vous indique si votre abonnement est actif, s\'il arrive à échéance ou si une continuité d\'activité est en cours. Commencez toujours ici pour savoir si vous devez agir immédiatement ou non.'),
            details: [
                { label: trWeb('web_text.plan_actuel_aa59dd', 'Plan actuel'), description: trWeb('web_text.affiche_la_formule_active_sur_le_acae9e', 'Affiche la formule active sur le compte pour éviter toute confusion avant un paiement.'), type: 'card' },
                { label: 'Dates importantes', description: trWeb('web_text.montre_les_echeances_de_fin_de_7c1606', 'Montre les échéances de fin de période, de grâce ou de passage en lecture seule quand elles existent.'), type: 'info' },
            ],
        },
        {
            title: trWeb('web_text.verifier_le_pays_et_la_devise_4b1bf4', 'Vérifier le pays et la devise'),
            content: trWeb('web_text.la_carte_pays_et_devise_de_1922a5', 'La carte « Pays et devise de facturation » rappelle le cadre tarifaire appliqué au compte. Elle permet de vérifier que les prix affichés et les canaux de paiement correspondent au pays de facturation.'),
        },
        {
            title: trWeb('web_text.comparer_les_formules_0e4331', 'Comparer les formules'),
            content: trWeb('web_text.chaque_carte_de_formule_presente_le_468f0c', 'Chaque carte de formule présente le prix effectif et les principaux avantages. Si le compte est déjà en Starter ou Pro, le passage à Enterprise se fait sur le même compte, sans recréer les données.'),
            details: [
                { label: trWeb('web_text.carte_de_formule_57a9b6', 'Carte de formule'), description: trWeb('web_text.affiche_le_nom_le_prix_mensuel_bf9d88', 'Affiche le nom, le prix mensuel et les éléments clés inclus dans la formule.'), type: 'card' },
                { label: trWeb('web_text.plan_actuel_aa59dd', 'Plan actuel'), description: trWeb('web_text.la_formule_active_reste_visible_avec_0a44d3', 'La formule active reste visible avec un état clair pour éviter toute ambiguïté avant un changement.'), type: 'info' },
            ],
        },
        {
            title: trWeb('web_text.passer_de_starter_ou_pro_a_7a1527', 'Passer de Starter ou Pro à Enterprise'),
            content: trWeb('web_text.le_passage_a_enterprise_conserve_le_93e242', 'Le passage à Enterprise conserve le compte, les boutiques et les données. L\'application web complète s\'active après confirmation du paiement par le prestataire de facturation.'),
        },
        {
            title: trWeb('web_text.choisir_le_bon_mode_de_paiement_bc070b', 'Choisir le bon mode de paiement'),
            content: trWeb('web_text.sur_l_application_web_l_abonnement_3c7eee', 'Sur l\'application web, l\'abonnement se paie par carte bancaire. Sur téléphone, il se prend depuis le Play Store ou l\'App Store.'),
            details: [
                { label: trWeb('web_text.payer_par_carte_bancaire_89c507', 'Payer par carte bancaire'), description: trWeb('web_text.ouvre_le_parcours_de_paiement_securise_a8be2d', 'Ouvre le parcours de paiement sécurisé pour les comptes éligibles à la carte.'), type: 'button' },
            ],
        },
        {
            title: trWeb('web_text.mettre_a_jour_le_contact_de_12eb41', 'Mettre à jour le contact de facturation'),
            content: trWeb('web_text.le_bloc_contact_de_facturation_sert_4634a5', 'Le bloc « Contact de facturation » sert à définir la personne et l\'adresse e-mail qui doivent recevoir les rappels, confirmations ou échanges liés à la facturation. Relisez ces informations avant chaque renouvellement important.'),
        },
        {
            title: trWeb('web_text.relire_les_rappels_et_l_historique_68cb21', 'Relire les rappels et l\'historique'),
            content: trWeb('web_text.en_bas_de_page_les_cartes_73b0ec', 'En bas de page, les cartes de rappel expliquent quels prestataires gèrent les différents paiements, et l\'historique de facturation regroupe ensuite les éléments de suivi disponibles. Revenez ici si vous avez un doute après un paiement ou un changement de formule.'),
        },
    ];

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto custom-scrollbar bg-background">
            <ScreenGuide guideKey="subscription_tour" steps={subscriptionSteps} />
            {error && (
                <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 text-rose-500">
                        <AlertCircle size={20} />
                        <span className="font-medium text-sm tracking-tight">{error}</span>
                    </div>
                    <button
                        onClick={() => void loadSubDetails()}
                        className="text-[10px] font-black uppercase tracking-widest px-3 py-1 bg-rose-500 text-white rounded-lg hover:bg-rose-600 transition-all"
                    >
                        Reessayer
                    </button>
                </div>
            )}

            <header className="mb-10">
                <h1 className="text-3xl font-bold text-white mb-2">Gestion d&apos;abonnement</h1>
                <p className="text-slate-400">{trWeb('web_text.retrouvez_ici_vos_prix_effectifs_votre_7e17d0', 'Retrouvez ici vos prix effectifs, votre devise de facturation et le bon canal de paiement.')}</p>
            </header>

            <div className={`mb-12 glass-card p-6 flex flex-col md:flex-row items-center justify-between gap-6 border-l-4 ${isActive ? 'border-l-emerald-500 bg-emerald-500/5' : 'border-l-rose-500 bg-rose-500/5'}`}>
                <div className="flex items-center gap-6">
                    <div className={`w-16 h-16 rounded-2xl flex items-center justify-center ${isActive ? 'bg-emerald-500/20 text-emerald-500' : 'bg-rose-500/20 text-rose-500'}`}>
                        <ShieldCheck size={32} />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-white uppercase tracking-wider">Plan actuel : {currentPlan}</h2>
                        <p className="text-slate-400 text-sm">
                            {isActive
                                ? trWeb('web_text.votre_abonnement_est_actif_7ebeb6', 'Votre abonnement est actif{{v0}}.', { v0: (subDetails.subscription_end ? ` jusqu'au ${new Date(subDetails.subscription_end).toLocaleDateString()}` : '') })
                                : trWeb('web_text.votre_essai_ou_votre_abonnement_arrive_2924c8', 'Votre essai ou votre abonnement arrive a terme. Choisissez un plan ci-dessous pour continuer.')}
                        </p>
                        <p className="text-slate-500 text-xs mt-1">
                            Devise : {currency} ? Region : {subDetails.pricing_region || 'fallback'}
                        </p>
                    </div>
                </div>
            </div>

            {shouldHighlightEnterpriseUpgrade && (
                <div className="mb-12 rounded-3xl border border-primary/25 bg-primary/10 p-6">
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="max-w-3xl">
                            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-primary">
                                <Star size={14} />
                                {t('subscription_upgrade.heading')}
                            </div>
                            <h3 className="mt-3 text-xl font-black text-white">
                                {t('subscription_upgrade.title')}
                            </h3>
                            <p className="mt-2 text-sm leading-6 text-slate-300">
                                {t('subscription_upgrade.description')}
                            </p>
                            <div className="mt-4 grid gap-3 md:grid-cols-3">
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">{t('subscription_upgrade.verify')}</p>
                                    <p className="mt-2 text-sm text-slate-300">{t('subscription_upgrade.verify_description')}</p>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">{t('subscription_upgrade.pay')}</p>
                                    <p className="mt-2 text-sm text-slate-300">{t('subscription_upgrade.pay_description')}</p>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">{t('subscription_upgrade.activate')}</p>
                                    <p className="mt-2 text-sm text-slate-300">{t('subscription_upgrade.activate_description')}</p>
                                </div>
                            </div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-background/60 p-5 lg:max-w-sm">
                            <p className="text-sm font-black text-white">{t('subscription_upgrade.unchanged')}</p>
                            <ul className="mt-3 space-y-2 text-sm text-slate-300">
                                <li>{t('subscription_upgrade.account')}</li>
                                <li>{t('subscription_upgrade.data')}</li>
                                <li>{t('subscription_upgrade.access')}</li>
                            </ul>
                        </div>
                    </div>
                </div>
            )}

            {subDetails.is_demo && (
                <div className="mb-12 rounded-3xl border border-sky-500/20 bg-sky-500/10 p-6">
                    <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
                            <Clock size={22} />
                        </div>
                        <div>
                            <h3 className="text-lg font-black text-white mb-2">{t('subscription_upgrade.demo')}</h3>
                            <p className="text-sm text-slate-300 leading-relaxed">
                                    Type: <strong className="text-white">{formatDemoTypeLabel(subDetails.demo_type ?? null)}</strong>
                                {' - '}Surface: <strong className="text-white">{subDetails.demo_surface || 'mobile'}</strong>
                                {' - '}Expiration: <strong className="text-white">{subDetails.demo_expires_at ? new Date(subDetails.demo_expires_at).toLocaleString(getWebLocale()) : '-'}</strong>
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {accessPhase !== 'active' && (
                <div className="mb-12 rounded-3xl border border-amber-500/20 bg-amber-500/10 p-6">
                    <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                            <AlertCircle size={22} />
                        </div>
                        <div>
                            <h3 className="text-lg font-black text-white mb-2">{trWeb('web_text.continuite_d_activite_activee_95db6b', 'Continuité d\'activité activée')}</h3>
                            <p className="text-sm text-slate-300 leading-relaxed">
                                {trWeb('web_text.votre_compte_est_actuellement_en_phase_35b482', 'Votre compte est actuellement en phase')} <strong className="text-white capitalize">{accessPhase}</strong>{trWeb('web_text.vous_pouvez_toujours_regulariser_l_abonnement_0aa37e', '. Vous pouvez toujours regulariser l\'abonnement sans perdre vos donnees.')} {subDetails.grace_until ? trWeb('web_text.fin_de_grace_3656f7', 'Fin de grace : {{v0}}.', { v0: (new Date(subDetails.grace_until).toLocaleDateString(getWebLocale())) }) : ''}
                                {subDetails.read_only_after ? trWeb('web_text.passage_en_lecture_seule_016f5a', 'Passage en lecture seule : {{v0}}.', { v0: (new Date(subDetails.read_only_after).toLocaleDateString(getWebLocale())) }) : ''}
                            </p>
                        </div>
                    </div>
                </div>
            )}

            <div className="mb-12 glass-card p-8">
                <div className="flex items-center gap-3 mb-4">
                    <Globe2 size={22} className="text-primary" />
                    <div>
                        <h3 className="text-xl font-bold text-white">{trWeb('web_text.pays_et_devise_de_facturation_b59979', 'Pays et devise de facturation')}</h3>
                        <p className="text-sm text-slate-400">
                            {trWeb('web_text.le_pays_de_facturation_est_defini_9b2d67', 'Le pays de facturation est defini lors de l inscription et ne peut pas etre modifie depuis cet ecran.')} </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm text-slate-400 mb-2">{trWeb('web_text.pays_de_facturation_1548ba', 'Pays de facturation')}</label>
                        <div className="w-full bg-white/5 border border-white/10 rounded-xl p-3 text-white">
                            {billingCountry.flag} {getCountryName(billingCountry, i18n.language)}
                        </div>
                        {subDetails.pricing_region && (
                            <p className="mt-2 text-xs text-slate-500">
                                {t('home.web_read_only.pricing_region', { region: subDetails.pricing_region })}
                            </p>
                        )}
                    </div>
                    <div>
                        <label className="block text-sm text-slate-400 mb-2">{trWeb('web_text.devise_de_facturation_9cea59', 'Devise de facturation')}</label>
                        <div className="w-full bg-white/5 border border-white/10 rounded-xl p-3 text-white">
                            {billingCountry.currency}
                        </div>
                        <p className="text-xs text-slate-500 mt-2">
                            {t('home.web_read_only.billing_country_correction')}
                        </p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-12">
                {plans.map((plan) => (
                    <div
                        key={plan.id}
                        ref={plan.id === 'enterprise' ? enterpriseOfferRef : undefined}
                        tabIndex={plan.id === 'enterprise' ? -1 : undefined}
                        aria-labelledby={`subscription-plan-${plan.id}`}
                        className={`glass-card p-8 flex flex-col gap-8 relative overflow-hidden group border-2 ${
                            plan.id === 'enterprise' && shouldHighlightEnterpriseUpgrade
                                ? 'border-primary/40 shadow-2xl shadow-primary/10 ring-1 ring-primary/30'
                                : plan.popular ? 'border-primary/30 shadow-2xl shadow-primary/10' : 'border-white/5'
                        }`}
                    >
                        {plan.popular && (
                            <div className="absolute top-5 right-5 bg-primary text-white text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-tighter shadow-lg">
                                {trWeb('web_text.le_plus_populaire_78551f', 'Le plus populaire')} </div>
                        )}

                        <div className="flex items-center gap-4">
                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${plan.bg} ${plan.color}`}>
                                <plan.icon size={24} />
                            </div>
                            <div>
                                <h3 id={`subscription-plan-${plan.id}`} className="text-2xl font-bold text-white">{plan.name}</h3>
                                <div className="flex items-baseline gap-1">
                                    <span className="text-3xl font-black text-white">{plan.price}</span>
                                    <span className="text-slate-500 text-sm font-medium">/ mois</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex-1 space-y-4">
                            {plan.features.map((feature) => (
                                <div key={feature} className="flex items-start gap-3">
                                    <CheckCircle2 size={18} className="text-primary mt-0.5" />
                                    <span className="text-slate-300 text-sm leading-relaxed">{feature}</span>
                                </div>
                            ))}
                        </div>

                        {plan.id === currentPlan && isActive ? (
                            <div className="w-full py-4 rounded-xl flex items-center justify-center gap-3 font-bold bg-white/5 text-slate-500 border border-white/5">
                                <CheckCircle2 size={18} />
                                {trWeb('web_text.plan_actuel_aa59dd', 'Plan actuel')} </div>
                        ) : (
                            <div className="flex flex-col gap-3">
                                {plan.id === 'enterprise' && shouldHighlightEnterpriseUpgrade && (
                                    <div className="rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm text-slate-200">
                                        {t('home.web_read_only.transition')}
                                    </div>
                                )}
                                <button
                                    onClick={() => void handleStripe(plan.id)}
                                    disabled={!!purchasing}
                                    className="w-full py-3 rounded-xl flex items-center justify-center gap-3 font-bold btn-primary shadow-xl shadow-primary/20 hover:scale-105 active:scale-95 transition-all"
                                >
                                    {purchasing === 'stripe' ? <RefreshCw className="animate-spin" size={18} /> : <CreditCard size={18} />}
                                    {plan.id === 'enterprise' && shouldHighlightEnterpriseUpgrade
                                        ? t('home.web_read_only.upgrade_card', { currency })
                                        : trWeb('web_text.payer_par_carte_bancaire_cefadb', 'Payer par carte bancaire ({{v0}})', { v0: (currency) })} <ArrowRight size={16} />
                                </button>
                                {currency === 'XOF' && omStatus?.mobile_money_available && omStatus?.stockman_configured && (
                                    <button
                                        type="button"
                                        onClick={() => void handleOrangeMoney(plan.id)}
                                        disabled={!!purchasing}
                                        className="w-full py-3 rounded-xl flex items-center justify-center gap-3 font-bold bg-[#FF7900] text-white hover:bg-[#e56d00] shadow-xl shadow-[#FF7900]/20 active:scale-95 transition-all disabled:opacity-50"
                                    >
                                        {purchasing === 'orange_money' ? <RefreshCw className="animate-spin" size={18} /> : <QrCode size={18} />}
                                        {trWeb('web_text.payer_par_orange_money_qr_max_79f1e7', 'Payer par Orange Money (QR / Max It)')} </button>
                                )}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            <div className="mb-12 glass-card p-8">
                <h3 className="text-xl font-bold text-white mb-8 flex items-center gap-3">
                    <Mail size={24} className="text-primary" />
                    {trWeb('web_text.contact_de_facturation_46b074', 'Contact de facturation')} </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="flex flex-col gap-2">
                        <label className="text-sm text-slate-400">{trWeb('web_text.nom_du_contact_6def69', 'Nom du contact')}</label>
                        <input
                            type="text"
                            value={billingContactName}
                            onChange={(e) => setBillingContactName(e.target.value)}
                            className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:border-primary/50 outline-none transition-all"
                        />
                    </div>
                    <div className="flex flex-col gap-2">
                        <label className="text-sm text-slate-400">{trWeb('web_text.email_de_facturation_54b10c', 'Email de facturation')}</label>
                        <input
                            type="email"
                            value={billingContactEmail}
                            onChange={(e) => setBillingContactEmail(e.target.value)}
                            className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:border-primary/50 outline-none transition-all"
                        />
                    </div>
                </div>

                <button
                    onClick={() => void handleBillingContactSave()}
                    disabled={savingBillingContact}
                    className="btn-primary mt-8 px-6 py-3 rounded-xl shadow-lg shadow-primary/20 flex items-center gap-2 disabled:opacity-50"
                >
                    <Save size={18} />
                    {savingBillingContact ? trWeb('web_text.enregistrement_9bf105', 'Enregistrement...') : trWeb('web_text.mettre_a_jour_le_contact_e621be', 'Mettre à jour le contact')}
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card p-6 border-white/10 bg-white/5 flex items-center gap-4">
                    <div className="p-3 rounded-xl bg-primary/10 text-primary shrink-0">
                        <Smartphone size={24} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <h4 className="text-white font-bold mb-1 tracking-tight">{trWeb('web_text.application_mobile_20c962', 'Application mobile')}</h4>
                        <p className="text-slate-400 text-sm">{trWeb('web_text.sur_telephone_l_abonnement_se_prend_9b6679', 'Sur téléphone, l\'abonnement se prend depuis le Play Store ou l\'App Store.')}</p>
                    </div>
                </div>
                <div className="glass-card p-6 border-white/10 bg-white/5 flex items-center gap-4">
                    <div className="p-3 rounded-xl bg-violet-500/10 text-violet-400 shrink-0">
                        <CreditCard size={24} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <h4 className="text-white font-bold mb-1 tracking-tight">Carte bancaire</h4>
                        <p className="text-slate-400 text-sm">{trWeb('web_text.stripe_gere_les_paiements_par_carte_c81639', 'Stripe gère les paiements par carte configurés pour l\'application web.')}</p>
                    </div>
                </div>
            </div>

            {omIntent && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                    <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0F172A] p-6 text-white shadow-2xl space-y-5">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wider text-[#FF7900]">{trWeb('web_text.orange_money_senegal_37a968', 'Orange Money Sénégal')}</p>
                                <h3 className="text-xl font-black mt-1">
                                    {trWeb('web_text.abonnement_964227', 'Abonnement')} {omIntent.reference_id.toUpperCase()} — {omIntent.amount.toLocaleString(getWebLocale())} {omIntent.currency}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setOmIntent(null)}
                                className="rounded-xl border border-white/10 p-2 text-slate-400 hover:text-white"
                                aria-label={trWeb('web_text.fermer_5ab4ec', 'Fermer')}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {omIntent.status === 'paid' ? (
                            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
                                <CheckCircle2 size={40} className="mx-auto text-emerald-400" />
                                <p className="font-bold text-emerald-300">{trWeb('web_text.paiement_confirme_a75199', 'Paiement confirmé !')}</p>
                                <p className="text-xs text-slate-300">{trWeb('web_text.votre_abonnement_est_maintenant_actif_pour_70aa73', 'Votre abonnement est maintenant actif pour 30 jours.')}</p>
                                <button
                                    type="button"
                                    onClick={() => setOmIntent(null)}
                                    className="mt-2 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white"
                                >
                                    {trWeb('web_text.continuer_129fff', 'Continuer')} </button>
                            </div>
                        ) : (
                            <>
                                <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-5 text-slate-900">
                                    {omIntent.qr_code ? (
                                        <img
                                            src={`data:image/png;base64,${omIntent.qr_code}`}
                                            alt="QR Code Orange Money"
                                            className="h-56 w-56 object-contain"
                                        />
                                    ) : (
                                        <p className="text-sm text-slate-500">QR Code indisponible</p>
                                    )}
                                    <p className="text-xs font-semibold text-slate-600">
                                        Code marchand Stockman : <span className="font-mono font-bold">{omIntent.merchant_code}</span>
                                    </p>
                                </div>

                                <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                                    <RefreshCw size={14} className={omIntent.status === 'pending' ? 'animate-spin text-[#FF7900]' : ''} />
                                    <span>
                                        {omIntent.status === 'pending'
                                            ? trWeb('web_text.scannez_avec_orange_money_max_it_e8134b', 'Scannez avec Orange Money / Max It. Confirmation automatique en cours...')
                                            : `Statut actuel : ${omIntent.status}`}
                                    </span>
                                </div>

                                <div className="flex flex-col gap-2.5">
                                    {(omIntent.deep_links?.MAXIT || omIntent.deep_link) && (
                                        <a
                                            href={omIntent.deep_links?.MAXIT || omIntent.deep_link || '#'}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="w-full rounded-xl bg-[#FF7900] py-3 text-center text-sm font-bold text-white flex items-center justify-center gap-2"
                                        >
                                            <ExternalLink size={16} />
                                            {trWeb('web_text.ouvrir_dans_max_it_orange_money_f98f79', 'Ouvrir dans Max It / Orange Money')} </a>
                                    )}
                                    {omIntent.environment === 'sandbox' && omIntent.status === 'pending' && (
                                        <button
                                            type="button"
                                            onClick={() => void handleSimulateOrangeMoney()}
                                            disabled={omSimulating}
                                            className="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                                        >
                                            {omSimulating ? trWeb('web_text.simulation_en_cours_57b654', 'Simulation en cours...') : trWeb('web_text.simuler_le_paiement_reussi_sandbox_76277b', 'Simuler le paiement réussi (Sandbox)')}
                                        </button>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            <div className="mt-12 glass-card overflow-hidden">
                <div className="p-6 border-b border-white/5 bg-white/5 flex items-center gap-2">
                    <History size={20} className="text-slate-400" />
                    <h3 className="text-lg font-bold text-white">{trWeb('web_text.historique_de_facturation_5cdc4e', 'Historique de facturation')}</h3>
                </div>
                <div className="p-10 text-center text-slate-500 flex flex-col items-center gap-4">
                    <Download size={48} className="opacity-10" />
                    <p>{trWeb('web_text.aucune_facture_disponible_pour_le_moment_bff075', 'Aucune facture disponible pour le moment.')}</p>
                </div>
            </div>
        </div>
    );
}


