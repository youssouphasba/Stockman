// Données publiques d'une boutique, telles que renvoyées par l'API publique de Stockman.
import type { PaymentOptions } from './OrderPayment';

export type StorefrontVariant = {
    variant_id: string;
    name: string;
    option_values: string[];
    selling_price: number;
    compare_at_price?: number | null;
    weight_kg?: number | null;
    quantity: number;
    available: boolean;
    image?: string | null;
};

export type StorefrontProductOption = {
    name: string;
    values: string[];
};

export type StorefrontProduct = {
    product_id: string;
    name: string;
    description?: string | null;
    selling_price: number;
    // Prix barré saisi par le commerçant, affiché seulement s'il dépasse le prix de vente.
    compare_at_price?: number | null;
    weight_kg?: number | null;
    quantity: number;
    unit?: string | null;
    image?: string | null;
    // Variantes WebP redimensionnées (photos servies par Stockman seulement).
    image_srcset?: string | null;
    // Galerie de photos, la première est la photo principale.
    images?: string[];
    // Options (Taille, Couleur…) et variantes vendables, quand le produit en a.
    options?: StorefrontProductOption[];
    variants?: StorefrontVariant[];
    has_variants?: boolean;
    // Variante choisie, sur la copie du produit qui entre au panier.
    variant_id?: string | null;
    variant_name?: string | null;
    category?: string | null;
    available: boolean;
    // Aperçu Studio seulement : produit fictif, prix fictif, aucun stock réel.
    is_demo?: boolean;
    demo_price?: boolean;
    demo_stock?: boolean;
    orderable?: boolean;
    // Gabarit de fiche choisi par le commerçant : default ou alternate.
    template?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    // Rang de ventes relatif (ordre seulement), jamais le nombre exact vendu.
    sales_count?: number;
    // Note moyenne des avis approuvés ; count 0 : aucun avis publié.
    reviews?: { count: number; average: number | null };
};

// Collection publiée par le commerçant : page propre (/collections/<slug>), produits rattachés.
export type StorefrontCollection = {
    id: string;
    title: string;
    slug: string;
    description?: string | null;
    image_url?: string | null;
    seo_title?: string | null;
    seo_description?: string | null;
    product_count?: number | null;
    // Gabarit d'affichage choisi par le commerçant ; inconnu ou absent : grille.
    template?: string | null;
    updated_at?: string | null;
};

// Page de politique du commerçant (livraison, retours, conditions…) : /politiques/<key>.
export type StorefrontPolicy = {
    key: string;
    // Adresse de la page si elle diffère de la clé (slug donné par le serveur).
    slug?: string;
    title: string;
    body: string;
    updated_at?: string | null;
};

// Politiques telles que servies : objet par clé (activées seulement) ou liste.
export type StorefrontPolicies =
    | Record<string, { title?: string; body?: string; enabled?: boolean; updated_at?: string | null; slug?: string }>
    | StorefrontPolicy[];

export type StorefrontSite = {
    slug: string;
    name: string;
    model_id?: string;
    logo_url?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    currency: string;
    hero_title?: string | null;
    welcome_message?: string | null;
    seo_title?: string | null;
    seo_description?: string | null;
    base_url?: string;
    brand_color?: string | null;
    delivery_info?: string | null;
    whatsapp_phone?: string | null;
    payment_instructions?: string | null;
    // Moyens de paiement proposés : carte Stripe (card.available), comptes Wave et Orange Money
    // (wallets, parfois vide pour une boutique carte seule), paiement à la livraison.
    // Absent : consignes écrites seulement.
    payment?: PaymentOptions | null;
    // Livraison Denkma : position ou point relais choisi sur la carte Denkma, sans adresse écrite.
    denkma_delivery?: boolean;
    // Livraison Boxtal : offres en point relais ou à domicile du compte Boxtal du commerçant.
    boxtal_delivery?: boolean;
    // Livraison générique du commerçant : zones, retrait, local. Le devis serveur donne les prix.
    merchant_delivery?: {
        enabled: boolean;
        has_shipping: boolean;
        has_local: boolean;
        has_pickup: boolean;
        pickup_name?: string | null;
        local_name?: string | null;
        free_over?: number | null;
    } | null;
    // Promotions automatiques annoncées ; les codes ne sont jamais dévoilés.
    promotions?: {
        has_codes: boolean;
        automatic: { title: string; kind: string; value?: number | null; min_subtotal?: number | null; min_quantity?: number | null }[];
    } | null;
    // Faux : « Disponible » sans nombre exact, et pas de badge « Plus que X ».
    show_stock_quantity?: boolean;
    terms_published?: boolean;
    // Pixels du commerçant seulement (aucun pixel Stockman), chargés après consentement.
    // Comptes clients (code e-mail) et avis modérés, si le commerçant les laisse ouverts.
    customer_accounts?: { enabled: boolean; reviews_enabled: boolean; reviews_require_verified?: boolean };
    marketing?: {
        pixels: { channel: 'meta' | 'google' | 'tiktok' | 'snap'; id: string }[];
        consent_required: boolean;
        abandoned_capture: boolean;
        country_code?: string | null;
    };
    // Collections et politiques publiées ; absentes sur les anciennes boutiques.
    collections?: StorefrontCollection[];
    policies?: StorefrontPolicies;
};

export type StorefrontMedia = {
    alt: string;
    width: number;
    height: number;
    urls: Record<string, string>;
};

export type ThemeSettings = Record<string, unknown>;
export type ThemeBlockData = { id: string; type: string; settings: ThemeSettings };
// hidden : section masquée, jamais rendue sur le site public (visible et signalée dans l'éditeur).
export type ThemeSectionData = { id: string; type: string; hidden?: boolean; settings: ThemeSettings; blocks: ThemeBlockData[] };
export type ThemePageData = {
    id: string;
    // home, catalog, contact, custom, product ou collection (contrat thème v5).
    kind: string;
    // Gabarit de la page pour product/collection : default ou alternate.
    template?: string | null;
    title?: string | null;
    path?: string;
    menu?: string;
    sections: ThemeSectionData[];
};
export type ThemeDocumentData = {
    model_id: string;
    model_version: string;
    global_settings: ThemeSettings;
    pages: ThemePageData[];
};

export type StorefrontPayload = {
    site: StorefrontSite;
    // Collections et politiques publiées, au premier niveau du payload public.
    collections?: StorefrontCollection[];
    policies?: StorefrontPolicies;
    products: StorefrontProduct[];
    // Nombre de produits publiés ; truncated : le site n'en affiche qu'une partie (plafond du catalogue public).
    catalog?: { total: number; truncated: boolean };
    theme?: { model_id: string; document: ThemeDocumentData; media: Record<string, StorefrontMedia> };
    preview?: { expires_at?: string | null; source?: string; site_enabled?: boolean; demo_products?: { threshold: number; real_count: number; demo_count: number; sector: string; source: string; message: string } };
};

export type StorefrontPageKind = 'home' | 'catalog' | 'contact';
// Page ouverte : une page du modèle, une page personnalisée par son chemin (« /a-propos »), ou une
// page désignée par son identifiant dans l'aperçu de l'éditeur (« id:page-1 »).
export type StorefrontRoute = StorefrontPageKind | `/${string}` | `id:${string}`;

export function textSetting(settings: ThemeSettings, key: string): string {
    const value = settings[key];
    return typeof value === 'string' ? value.trim() : '';
}

export function enumSetting<T extends string>(settings: ThemeSettings, key: string, allowed: readonly T[], fallback: T): T {
    const value = settings[key];
    return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function numberSetting(settings: ThemeSettings, key: string, min: number, max: number, fallback: number): number {
    const value = settings[key];
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function booleanSetting(settings: ThemeSettings, key: string, fallback: boolean): boolean {
    const value = settings[key];
    return typeof value === 'boolean' ? value : fallback;
}
