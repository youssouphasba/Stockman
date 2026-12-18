// Livraison générique et promotions du commerçant : types partagés par les
// réglages web et mobile. Le serveur valide et recalcule tout ; aucun montant
// n'est pré-rempli ici, chaque prix, seuil et limite est saisi par le commerçant.

export type ShippingZone = {
    id: string;
    name: string;
    countries: string[];
    regions: string[];
    cities: string[];
    postal_prefixes: string[];
};

export type ShippingRate = {
    id: string;
    zone_id: string;
    name: string;
    kind: 'flat' | 'weight' | 'cart';
    price: number | null;
    min_weight_kg: number | null;
    max_weight_kg: number | null;
    min_cart: number | null;
    max_cart: number | null;
    free_over: number | null;
    enabled: boolean;
    estimate?: string | null;
};

export type ShippingSettings = {
    enabled: boolean;
    zones: ShippingZone[];
    rates: ShippingRate[];
    pickup: { enabled: boolean; name: string; address: string; instructions: string; fee: number | null };
    local: {
        enabled: boolean; name: string; cities: string[]; postal_prefixes: string[];
        fee: number | null; free_over: number | null; min_cart: number | null;
    };
};

export type Promotion = {
    id: string;
    title: string;
    kind: 'percent' | 'fixed' | 'free_shipping';
    value: number | null;
    automatic: boolean;
    code: string | null;
    starts_at: string | null;
    ends_at: string | null;
    usage_limit_total: number | null;
    usage_limit_per_customer: number | null;
    min_subtotal: number | null;
    min_quantity: number | null;
    product_ids: string[];
    category_ids: string[];
    combinable: boolean;
    enabled: boolean;
    usage_count?: number;
};

export type PromotionStats = {
    orders: number;
    promo_orders: number;
    discount_total: number;
    average_cart: number | null;
    average_cart_with_promo: number | null;
    promotions: { promotion_id?: string | null; title?: string | null; code?: string | null; automatic: boolean; usage_count: number; discount_total: number }[];
    delivery_modes: { mode: string; orders: number; delivery_fees: number }[];
};

export function emptyShippingSettings(): ShippingSettings {
    return {
        enabled: false,
        zones: [],
        rates: [],
        pickup: { enabled: false, name: '', address: '', instructions: '', fee: null },
        local: { enabled: false, name: '', cities: [], postal_prefixes: [], fee: null, free_over: null, min_cart: null },
    };
}

export function newZone(): ShippingZone {
    return { id: `zone_${Date.now().toString(36)}`, name: '', countries: [], regions: [], cities: [], postal_prefixes: [] };
}

export function newRate(zoneId: string): ShippingRate {
    return {
        id: `rate_${Date.now().toString(36)}`, zone_id: zoneId, name: '', kind: 'flat', price: null,
        min_weight_kg: null, max_weight_kg: null, min_cart: null, max_cart: null,
        free_over: null, enabled: true, estimate: '',
    };
}

export function newPromotion(): Promotion {
    return {
        id: `promo_${Date.now().toString(36)}`, title: '', kind: 'percent', value: null,
        automatic: false, code: '', starts_at: null, ends_at: null,
        usage_limit_total: null, usage_limit_per_customer: null,
        min_subtotal: null, min_quantity: null, product_ids: [], category_ids: [],
        combinable: false, enabled: true,
    };
}

export function listToText(values: string[] | undefined): string {
    return (values || []).join(', ');
}

export function textToList(value: string): string[] {
    return value.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean);
}

export function numberOrNull(value: string): number | null {
    const text = value.replace(',', '.').trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
}

export function numberToText(value: number | null | undefined): string {
    return value == null ? '' : String(value);
}
