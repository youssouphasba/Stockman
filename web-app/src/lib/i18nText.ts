'use client';

// Textes boutique cliente (storefront) et Stockman Academy.
// Ces écrans contiennent beaucoup de fonctions de rendu pures (sections,
// cartes produits) où un hook n'est pas possible : on lit donc l'instance
// i18next partagée. Le composant racine de chaque surface s'abonne à la
// langue (useTranslation) pour redéclencher le rendu au changement de langue.
// Les clés vivent dans les dictionnaires sous les espaces storefront.* et
// academy.* (src/locales et public/locales, synchronisés par les tests).
import i18n, { getActiveLocale } from '../services/i18n';
import { setPolicyTitleTranslator } from '../storefront/collections';

export type I18nVars = Record<string, string | number>;

export function sf(key: string, vars?: I18nVars): string {
    return i18n.t(`storefront.${key}`, vars) as string;
}

// Titres de politiques de repli dans la langue active (collections.ts reste
// utilisable côté serveur, sans l'i18n client).
setPolicyTitleTranslator((key) => sf(key));

export function ac(key: string, vars?: I18nVars): string {
    return i18n.t(`academy.${key}`, vars) as string;
}

// Locale active pour Intl (dates, nombres, monnaie) : jamais de locale en dur.
export function activeLocale(): string {
    return getActiveLocale();
}

export function isRtlLanguage(language?: string | null): boolean {
    return String(language || getActiveLocale()).toLowerCase().startsWith('ar');
}
