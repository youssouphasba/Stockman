import { trWeb } from '../lib/webText';

export const MOBILE_APP_URL = "https://play.google.com/store/apps/details?id=com.youssouphasba.stockman";
export const PUBLIC_SITE_URL = "https://stockman.pro";
export const PUBLIC_ENTERPRISE_URL = `${PUBLIC_SITE_URL}/enterprise`;
export const PUBLIC_BUSINESS_TYPES_URL = `${PUBLIC_SITE_URL}/business-types`;
export const ENTERPRISE_SIGNUP_URL = "/?signup=true";

export type MarketingPlanId = "starter" | "pro" | "enterprise";
export type MarketingCtaKind = "mobile" | "enterprise";

export type MarketingPlan = {
    id: MarketingPlanId;
    name: string;
    priceXOF: string;
    priceEUR: string;
    description: string;
    ctaLabel: string;
    ctaKind: MarketingCtaKind;
    href: string;
    highlight?: boolean;
    features: { label: string; ok: boolean }[];
};

export const BUSINESS_TYPE_GROUP_IDS = ["commerce", "restauration", "production"] as const;
export type BusinessTypeGroupId = typeof BUSINESS_TYPE_GROUP_IDS[number];

export const BUSINESS_TYPE_GROUPS: Array<{
    slug: BusinessTypeGroupId;
    title: string;
    overview: string;
    description: string;
    tags: string[];
}> = [
    {
        slug: "commerce",
        title: "Business",
        get overview() { return trWeb('web_text.pour_les_boutiques_epiceries_superettes_et_6e4fda', 'Pour les boutiques, épiceries, supérettes et points de vente avec pilotage stock et caisse.'); },
        get description() { return trWeb('web_text.stocks_ventes_caisse_et_alertes_pour_b06381', 'Stocks, ventes, caisse et alertes pour les business de proximité et multi-points de vente.'); },
        get tags() { return [trWeb('web_text.boutique_05236d', 'Boutique'), trWeb('web_text.epicerie_02e43b', 'Épicerie'), trWeb('web_text.superette_3cfa89', 'Supérette'), "POS"]; },
    },
    {
        slug: "restauration",
        get title() { return trWeb('web_text.restauration_a71319', 'Restauration'); },
        get overview() { return trWeb('web_text.pour_les_restaurants_snacks_fast_foods_00a411', 'Pour les restaurants, snacks, fast-foods et cuisines avec service, tables et preparation.'); },
        get description() { return trWeb('web_text.menu_caisse_restaurant_tables_reservations_et_ac9202', 'Menu, caisse restaurant, tables, réservations et suivi cuisine pour les activités food.'); },
        get tags() { return [trWeb('web_text.restaurant_3585d7', 'Restaurant'), "Snack", "Fast-food", trWeb('web_text.cuisine_acef9c', 'Cuisine')]; },
    },
    {
        slug: "production",
        get title() { return trWeb('web_text.production_df70fc', 'Production'); },
        get overview() { return trWeb('web_text.pour_les_ateliers_boulangeries_et_petites_c6b056', 'Pour les ateliers, boulangeries et petites productions qui suivent matières, lots et sorties.'); },
        get description() { return trWeb('web_text.fabrication_legere_consommation_matieres_rendeme_b5514b', 'Fabrication légère, consommation matières, rendement et traçabilité pour les activités de production.'); },
        get tags() { return [trWeb('web_text.boulangerie_93d8c9', 'Boulangerie'), "Atelier", trWeb('web_text.production_df70fc', 'Production'), "Fabrication"]; },
    },
];

export const PLAN_MARKETING: MarketingPlan[] = [
    {
        id: "starter",
        get name() { return trWeb('web_text.starter_438226', 'Starter'); },
        priceXOF: "2 500 FCFA",
        priceEUR: "6,99 EUR",
        get description() { return trWeb('web_text.pour_demarrer_sur_mobile_avec_une_d8f954', 'Pour démarrer sur mobile avec une boutique et les bases du pilotage.'); },
        ctaLabel: "Commencer sur mobile",
        ctaKind: "mobile",
        href: MOBILE_APP_URL,
        features: [
            { get label() { return trWeb('web_text.application_mobile_complete_886a16', 'Application mobile complète'); }, ok: true },
            { label: "1 boutique", ok: true },
            { label: "1 utilisateur", ok: true },
            { get label() { return trWeb('web_text.stock_ventes_et_alertes_de_base_59addf', 'Stock, ventes et alertes de base'); }, ok: true },
            { get label() { return trWeb('web_text.site_internet_inclus_modeles_basiques_6b913c', 'Site internet inclus, modèles basiques'); }, ok: true },
            { get label() { return trWeb('web_text.application_web_back_office_3d40e5', 'Application web back-office'); }, ok: false },
        ],
    },
    {
        id: "pro",
        get name() { return trWeb('web_text.pro_66d0c5', 'Pro'); },
        priceXOF: "4 900 FCFA",
        priceEUR: "9,99 EUR",
        get description() { return trWeb('web_text.pour_les_business_en_croissance_qui_084351', 'Pour les business en croissance qui gèrent plusieurs équipes et deux boutiques.'); },
        ctaLabel: "Passer sur mobile",
        ctaKind: "mobile",
        href: MOBILE_APP_URL,
        features: [
            { get label() { return trWeb('web_text.application_mobile_complete_886a16', 'Application mobile complète'); }, ok: true },
            { label: "2 boutiques", ok: true },
            { get label() { return trWeb('web_text.jusqu_a_5_utilisateurs_ff53b8', 'Jusqu’à 5 utilisateurs'); }, ok: true },
            { get label() { return trWeb('web_text.gestion_equipe_permissions_mobile_c48fff', 'Gestion équipe & permissions mobile'); }, ok: true },
            { get label() { return trWeb('web_text.site_internet_inclus_modeles_basiques_6b913c', 'Site internet inclus, modèles basiques'); }, ok: true },
            { get label() { return trWeb('web_text.application_web_back_office_3d40e5', 'Application web back-office'); }, ok: false },
        ],
    },
    {
        id: "enterprise",
        get name() { return trWeb('web_text.enterprise_b4afff', 'Enterprise'); },
        priceXOF: "9 900 FCFA",
        priceEUR: "14,99 EUR",
        get description() { return trWeb('web_text.pour_piloter_toute_l_entreprise_avec_a57a07', 'Pour piloter toute l\'entreprise avec mobile + back-office web avancé.'); },
        ctaLabel: "Créer mon compte Enterprise",
        ctaKind: "enterprise",
        href: ENTERPRISE_SIGNUP_URL,
        highlight: true,
        features: [
            { get label() { return trWeb('web_text.site_internet_personnalisable_inclus_b6548f', 'Site internet personnalisable inclus'); }, ok: true },
            { get label() { return trWeb('web_text.modeles_premium_du_studio_4cc89e', 'Modèles premium du Studio'); }, ok: true },
            { get label() { return trWeb('web_text.application_mobile_complete_886a16', 'Application mobile complète'); }, ok: true },
            { get label() { return trWeb('web_text.boutiques_illimitees_741d77', 'Boutiques illimitées'); }, ok: true },
            { get label() { return trWeb('web_text.utilisateurs_illimites_2aaad9', 'Utilisateurs illimités'); }, ok: true },
            { get label() { return trWeb('web_text.application_web_back_office_3d40e5', 'Application web back-office'); }, ok: true },
            { get label() { return trWeb('web_text.dashboard_pos_crm_et_comptabilite_web_2f3a4a', 'Dashboard, POS, CRM et comptabilité web'); }, ok: true },
        ],
    },
];

export const PLAN_COMPARISON_ROWS: Array<{
    key: string;
    starter: boolean | string;
    pro: boolean | string;
    enterprise: boolean | string;
}> = [
    { key: "f_mobile_app", starter: true, pro: true, enterprise: true },
    { key: "f_stores", starter: "1", pro: "2", enterprise: "unlimited" },
    { key: "f_users", starter: "1", pro: "5", enterprise: "unlimited" },
    { key: "f_team", starter: false, pro: true, enterprise: true },
    { key: "f_ai", starter: "limited", pro: "unlimited", enterprise: "unlimited" },
    { key: "f_push", starter: false, pro: true, enterprise: true },
    { key: "f_website", starter: true, pro: true, enterprise: true },
    { key: "f_studio_premium", starter: false, pro: false, enterprise: true },
    { key: "f_web", starter: false, pro: false, enterprise: true },
    { key: "f_dashboard", starter: false, pro: false, enterprise: true },
    { key: "f_pos", starter: false, pro: false, enterprise: true },
    { key: "f_pl", starter: false, pro: false, enterprise: true },
    { key: "f_crm", starter: false, pro: false, enterprise: true },
    { key: "f_orders", starter: false, pro: false, enterprise: true },
    { key: "f_multi", starter: false, pro: false, enterprise: true },
    { key: "f_transfers", starter: false, pro: false, enterprise: true },
    { key: "f_audit", starter: false, pro: false, enterprise: true },
    { key: "f_locations", starter: false, pro: false, enterprise: true },
];
