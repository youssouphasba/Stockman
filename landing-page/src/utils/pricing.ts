import { API_URL } from '../config';

export type PricingPlanQuote = {
    plan: 'starter' | 'pro' | 'enterprise';
    currency: string;
    display_currency: string;
    amount: string;
    display_price: string;
    provider: 'stripe';
};

export type PublicPricingResponse = {
    country_code: string;
    requested_currency?: string | null;
    currency: string;
    display_currency: string;
    pricing_region: string;
    recommended_checkout_provider: 'stripe';
    can_change_billing_country: boolean;
    fallback_used?: boolean;
    plans: Record<'starter' | 'pro' | 'enterprise', PricingPlanQuote>;
};

const DEFAULT_FALLBACK: PublicPricingResponse = {
    country_code: 'SN',
    currency: 'XOF',
    display_currency: 'FCFA',
    pricing_region: 'fcfa',
    recommended_checkout_provider: 'stripe',
    can_change_billing_country: true,
    plans: {
        starter: { plan: 'starter', currency: 'XOF', display_currency: 'FCFA', amount: '2500', display_price: '2 500 FCFA', provider: 'stripe' },
        pro: { plan: 'pro', currency: 'XOF', display_currency: 'FCFA', amount: '4900', display_price: '4 900 FCFA', provider: 'stripe' },
        enterprise: { plan: 'enterprise', currency: 'XOF', display_currency: 'FCFA', amount: '9900', display_price: '9 900 FCFA', provider: 'stripe' },
    },
};

const WAEMU_CEMAC_COUNTRIES = new Set([
    'SN', 'CI', 'ML', 'BF', 'NE', 'TG', 'BJ', 'GW',
    'CM', 'GA', 'CG', 'CF', 'TD', 'GQ',
]);

const EUROPE_COUNTRIES = new Set([
    'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
    'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT',
    'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'GB',
]);

function buildLocalFallback(countryCode: string): PublicPricingResponse {
    const normalized = (countryCode || 'FR').toUpperCase();
    if (WAEMU_CEMAC_COUNTRIES.has(normalized)) {
        return { ...DEFAULT_FALLBACK, country_code: normalized };
    }
    if (normalized === 'GN') {
        return {
            ...DEFAULT_FALLBACK,
            country_code: 'GN',
            currency: 'GNF',
            display_currency: 'GNF',
            pricing_region: 'guinea',
            plans: {
                starter: { plan: 'starter', currency: 'GNF', display_currency: 'GNF', amount: '25000', display_price: '25 000 GNF', provider: 'stripe' },
                pro: { plan: 'pro', currency: 'GNF', display_currency: 'GNF', amount: '49000', display_price: '49 000 GNF', provider: 'stripe' },
                enterprise: { plan: 'enterprise', currency: 'GNF', display_currency: 'GNF', amount: '99000', display_price: '99 000 GNF', provider: 'stripe' },
            },
        };
    }
    if (EUROPE_COUNTRIES.has(normalized)) {
        return {
            ...DEFAULT_FALLBACK,
            country_code: normalized,
            currency: 'EUR',
            display_currency: 'EUR',
            pricing_region: 'europe',
            recommended_checkout_provider: 'stripe',
            plans: {
                starter: { plan: 'starter', currency: 'EUR', display_currency: 'EUR', amount: '6.99', display_price: '6,99 €', provider: 'stripe' },
                pro: { plan: 'pro', currency: 'EUR', display_currency: 'EUR', amount: '9.99', display_price: '9,99 €', provider: 'stripe' },
                enterprise: { plan: 'enterprise', currency: 'EUR', display_currency: 'EUR', amount: '14.99', display_price: '14,99 €', provider: 'stripe' },
            },
        };
    }
    return {
        ...DEFAULT_FALLBACK,
        country_code: normalized,
        currency: 'EUR',
        display_currency: 'EUR',
        pricing_region: 'international',
        recommended_checkout_provider: 'stripe',
        plans: {
            starter: { plan: 'starter', currency: 'EUR', display_currency: 'EUR', amount: '6.99', display_price: '6,99 €', provider: 'stripe' },
            pro: { plan: 'pro', currency: 'EUR', display_currency: 'EUR', amount: '9.99', display_price: '9,99 €', provider: 'stripe' },
            enterprise: { plan: 'enterprise', currency: 'EUR', display_currency: 'EUR', amount: '14.99', display_price: '14,99 €', provider: 'stripe' },
        },
    };
}

export function detectBrowserCountryCode(): string {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || navigator.language || '';
    const localeMatch = locale.match(/[-_]([A-Z]{2})$/i);
    if (localeMatch?.[1]) {
        return localeMatch[1].toUpperCase();
    }

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const timezoneCountryMap: Record<string, string> = {
        'Africa/Dakar': 'SN',
        'Africa/Abidjan': 'CI',
        'Africa/Bamako': 'ML',
        'Africa/Ouagadougou': 'BF',
        'Africa/Lome': 'TG',
        'Africa/Cotonou': 'BJ',
        'Africa/Niamey': 'NE',
        'Africa/Douala': 'CM',
        'Africa/Conakry': 'GN',
        'Europe/Paris': 'FR',
        'Europe/Brussels': 'BE',
        'Europe/Berlin': 'DE',
        'Asia/Kolkata': 'IN',
        'America/New_York': 'US',
    };
    if (timezoneCountryMap[timezone]) {
        return timezoneCountryMap[timezone];
    }
    if (timezone.startsWith('Europe/')) return 'FR';
    if (timezone.startsWith('Africa/')) return 'SN';
    return 'SN';
}

export async function fetchPublicPricing(countryCode: string, currency?: string): Promise<PublicPricingResponse> {
    if (!API_URL) {
        return buildLocalFallback(countryCode);
    }

    const params = new URLSearchParams();
    params.set('country_code', countryCode);
    if (currency) {
        params.set('currency', currency);
    }

    try {
        const response = await fetch(`${API_URL}/api/pricing/public?${params.toString()}`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return await response.json();
    } catch (error) {
        console.warn('Pricing fallback used:', error);
        return buildLocalFallback(countryCode);
    }
}
