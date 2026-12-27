// Locale active de l'application, pour formater dates, heures et nombres
// dans la langue choisie par l'utilisateur (jamais une locale codée en dur).
// Le service i18n enregistre la langue au démarrage et à chaque changement ;
// ce module évite les imports circulaires entre i18n et les utilitaires.
let activeLocale = 'fr';

export function setActiveLocale(locale?: string | null): void {
    const value = String(locale || '').trim();
    if (value) activeLocale = value;
}

export function getActiveLocale(): string {
    return activeLocale;
}
