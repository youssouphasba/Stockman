// Textes de l'interface web principale (lot 4 de la traduction complète).
// Le français sert de texte par défaut : les traductions vivent dans les
// dictionnaires `web_text` de `src/locales` et `public/locales` (15 langues).
// Ce module ne dépend que de l'instance i18next partagée, initialisée par
// `services/i18n` au démarrage, pour pouvoir être utilisé aussi bien dans les
// composants que dans les utilitaires (exports, tickets, PDF).
import i18n from 'i18next';

export function trWeb(
    key: string,
    fallback: string,
    vars?: Record<string, string | number | undefined>,
): string {
    return i18n.t(key, { defaultValue: fallback, ...(vars || {}) }) as string;
}

// Locale de formatage (dates, nombres, devises) selon la langue active,
// à la place des appels codés en dur en français.
export function getWebLocale(): string {
    return i18n.resolvedLanguage || i18n.language || 'fr';
}
