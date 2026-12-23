// Formatage monétaire exact : un montant n'est jamais arrondi à l'unité.
// 1 204,90 € s'affiche « 1 204,90 € », jamais « 1 205 € ». Les centimes ne
// s'affichent que s'ils existent ; les devises sans subdivision (FCFA, yen…)
// restent sans décimales.

import { getActiveLocale } from '../services/i18n';

export function moneyFractionDigits(amount: number, currency: string): number {
    let minorDigits = 2;
    try {
        minorDigits = new Intl.NumberFormat(getActiveLocale(), { style: 'currency', currency })
            .resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
        minorDigits = 2;
    }
    if (minorDigits === 0) return 0;
    const scaled = Math.round(Math.abs(amount) * 10 ** minorDigits);
    return scaled % 10 ** minorDigits === 0 ? 0 : minorDigits;
}

export function formatMoneyExact(amount: number, currency: string = 'XOF', locale?: string): string {
    const value = amount || 0;
    const digits = moneyFractionDigits(value, currency);
    const activeLocale = locale || getActiveLocale();
    try {
        return new Intl.NumberFormat(activeLocale, {
            style: 'currency',
            currency,
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
        }).format(value);
    } catch {
        return `${value.toLocaleString(activeLocale, {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
        })} ${currency}`;
    }
}
