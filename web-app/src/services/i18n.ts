'use client';

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import HttpBackend from 'i18next-http-backend';
import publicEn from '../../public/locales/en.json';
import publicFr from '../../public/locales/fr.json';
import en from '../locales/en.json';
import fr from '../locales/fr.json';
import publicWebTextEn from '../../public/locales/web-text/en.json';
import publicWebTextFr from '../../public/locales/web-text/fr.json';
import publicGuideEn from '../../public/locales/guide/en.json';
import publicGuideFr from '../../public/locales/guide/fr.json';
import { setOrderPaymentTranslator } from '../lib/orderPayment';
import { setDenkmaShippingTranslator } from '../lib/denkmaShipping';
import { setBoxtalShippingTranslator } from '../lib/boxtalShipping';
import { setEcommerceAppearanceTranslator } from '../lib/ecommerceAppearance';
import { setEcommerceDomainTranslator } from '../lib/ecommerceDomain';
import { setEcommerceSetupTranslator } from '../lib/ecommerceSetup';
import { setSharedRestaurantTranslator } from '../../../shared/restaurant';

function mergeTranslations(base: Record<string, unknown>, updates: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Array.from(new Set([...Object.keys(base), ...Object.keys(updates)]), (key) => {
        const previous = base[key];
        const next = updates[key];
        if (previous && next && typeof previous === 'object' && typeof next === 'object'
            && !Array.isArray(previous) && !Array.isArray(next)) {
            return [key, mergeTranslations(previous as Record<string, unknown>, next as Record<string, unknown>)];
        }
        return [key, next ?? previous];
    }));
}

export const SUPPORTED_WEB_LANGUAGES = [
    { code: 'fr', label: 'Français' },
    { code: 'en', label: 'English' },
    { code: 'es', label: 'Español' },
    { code: 'pt', label: 'Português' },
    { code: 'de', label: 'Deutsch' },
    { code: 'it', label: 'Italiano' },
    { code: 'ar', label: 'العربية' },
    { code: 'wo', label: 'Wolof' },
    { code: 'ff', label: 'Pulaar' },
    { code: 'tr', label: 'Türkçe' },
    { code: 'ru', label: 'Русский' },
    { code: 'zh', label: '中文' },
    { code: 'hi', label: 'हिन्दी' },
    { code: 'pl', label: 'Polski' },
    { code: 'ro', label: 'Română' },
] as const;

const SUPPORTED_CODE_SET = new Set<string>(SUPPORTED_WEB_LANGUAGES.map((item) => item.code));
export const WEB_LANGUAGE_STORAGE_KEY = 'stockman_language';

export function normalizeWebLanguage(raw?: string | null): string {
    const cleaned = String(raw || '').trim().toLowerCase().replace('_', '-');
    if (!cleaned) return 'fr';
    const base = cleaned.split('-')[0];
    return SUPPORTED_CODE_SET.has(base) ? base : 'fr';
}

function detectInitialWebLanguage(): string {
    if (typeof window === 'undefined') return 'fr';
    try {
        const stored = window.localStorage.getItem(WEB_LANGUAGE_STORAGE_KEY);
        if (stored && SUPPORTED_CODE_SET.has(stored.toLowerCase())) {
            return stored.toLowerCase();
        }
    } catch {
        // Ignore storage errors
    }
    const navLang = typeof navigator !== 'undefined' ? (navigator.languages?.[0] || navigator.language) : '';
    return normalizeWebLanguage(navLang);
}

export function getActiveLocale(): string {
    return i18n.resolvedLanguage || i18n.language || 'fr';
}

export async function applyWebLanguage(raw?: string | null): Promise<string> {
    const next = normalizeWebLanguage(raw);
    if (typeof window !== 'undefined') {
        try {
            window.localStorage.setItem(WEB_LANGUAGE_STORAGE_KEY, next);
        } catch {
            // Ignore storage errors
        }
        document.documentElement.lang = next;
        document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
    }
    if (i18n.language !== next) {
        await i18n.changeLanguage(next);
    }
    return next;
}

if (!i18n.isInitialized) {
    const initialLng = detectInitialWebLanguage();
    i18n
        .use(HttpBackend)
        .use(initReactI18next)
        .init({
            fallbackLng: 'fr',
            lng: initialLng,
            supportedLngs: Array.from(SUPPORTED_CODE_SET),
            // web_text (lot 4) et guide vivent dans des fichiers séparés par
            // langue pour ne pas alourdir le dictionnaire principal ; les clés
            // restent web_text.* et guide.* grâce à fallbackNS.
            ns: ['translation', 'web_text', 'guide'],
            defaultNS: 'translation',
            fallbackNS: ['web_text', 'guide'],
            resources: {
                fr: { translation: mergeTranslations(publicFr, fr), web_text: publicWebTextFr, guide: publicGuideFr },
                en: { translation: mergeTranslations(publicEn, en), web_text: publicWebTextEn, guide: publicGuideEn },
            },
            partialBundledLanguages: true,
            backend: {
                loadPath: (languages: string[], namespaces: string[]) => {
                    const lng = languages[0];
                    if (namespaces[0] === 'web_text') return `/locales/web-text/${lng}.json`;
                    if (namespaces[0] === 'guide') return `/locales/guide/${lng}.json`;
                    return `/locales/${lng}.json`;
                },
            },
            interpolation: {
                escapeValue: false,
            },
            react: {
                useSuspense: false, // Prevents issues during static generation
            },
        });
    if (typeof window !== 'undefined') {
        document.documentElement.lang = initialLng;
        document.documentElement.dir = initialLng === 'ar' ? 'rtl' : 'ltr';
    }
}

// Les modules partagés avec l'app mobile affichent leurs textes en français tant qu'aucun traducteur n'est enregistré.
const translateShared = (key: string, fallback: string, vars?: Record<string, string | number>) =>
    i18n.t(key, { defaultValue: fallback, ...(vars || {}) }) as string;
setOrderPaymentTranslator(translateShared);
setDenkmaShippingTranslator(translateShared);
setBoxtalShippingTranslator(translateShared);
setEcommerceAppearanceTranslator(translateShared);
setEcommerceDomainTranslator(translateShared);
setEcommerceSetupTranslator(translateShared);
setSharedRestaurantTranslator(translateShared);

export default i18n;
