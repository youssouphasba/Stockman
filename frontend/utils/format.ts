import { getActiveLocale } from '../utils/activeLocale';
﻿import { User } from '../services/api';
import { formatMinorAmount } from './orderPayment';

/**
 * Décimales à afficher pour un montant : jamais d'arrondi à l'unité.
 * 1 204,90 € garde ses centimes ; un montant rond reste sans décimales ;
 * les devises sans subdivision (FCFA, yen…) restent sans décimales.
 */
export function moneyFractionDigits(amount: number, currency: string = 'XOF'): number {
    let minorDigits = 2;
    try {
        minorDigits = new Intl.NumberFormat(getActiveLocale(), { style: 'currency', currency: (currency || 'XOF').toUpperCase() })
            .resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
        minorDigits = 2;
    }
    if (minorDigits === 0) return 0;
    const scaled = Math.round(Math.abs(amount) * 10 ** minorDigits);
    return scaled % 10 ** minorDigits === 0 ? 0 : minorDigits;
}

/**
 * Centrally formats an amount according to the user's currency.
 * @param amount Number to format
 * @param currency Currency code (XOF, EUR, etc.)
 * @returns Formatted string (e.g. "1 500 FCFA" or "1 500 €")
 */
export function formatCurrency(amount: number | string | null | undefined, currency: string = 'XOF'): string {
    const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;

    if (numericAmount === undefined || numericAmount === null || isNaN(numericAmount)) {
        return `0 ${getCurrencySymbol(currency)}`;
    }

    const digits = moneyFractionDigits(numericAmount, currency);
    const formatted = numericAmount.toLocaleString(getActiveLocale(), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });

    return `${formatted} ${getCurrencySymbol(currency)}`;
}

/**
 * Returns the symbol or display name for a given currency code.
 */
export function getCurrencySymbol(currency: string | null | undefined = 'XOF'): string {
    const code = (currency || 'XOF').toUpperCase();
    const explicitSymbols: Record<string, string> = {
        EUR: '€',
        USD: '$',
        GBP: '£',
        JPY: '¥',
        CAD: 'C$',
        CHF: 'CHF',
        XAF: 'FCFA',
        XOF: 'FCFA',
    };

    if (explicitSymbols[code]) {
        return explicitSymbols[code];
    }

    try {
        const parts = new Intl.NumberFormat(getActiveLocale(), {
            style: 'currency',
            currency: code,
            currencyDisplay: 'narrowSymbol',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
        }).formatToParts(0);
        const symbol = parts.find((part) => part.type === 'currency')?.value?.trim();
        return symbol || code;
    } catch {
        return code; // Fallback to currency code (e.g. MAD, TND, DZD)
    }
}

/**
 * Safely formats a number without currency symbol.
 */
export function formatNumber(amount: number | string | null | undefined): string {
    const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;

    if (numericAmount === undefined || numericAmount === null || isNaN(numericAmount)) {
        return '0';
    }

    const digits = Math.round(Math.abs(numericAmount) * 100) % 100 === 0 ? 0 : 2;
    return numericAmount.toLocaleString(getActiveLocale(), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

/**
 * Helper to use formatCurrency with a User object.
 */
export function formatUserCurrency(amount: number, user: User | null): string {
    return formatCurrency(amount, user?.currency || 'XOF');
}

/**
 * Montant en euros avec ses centimes (« 12,34 € »), pour les paiements par carte
 * où les centimes comptent. Le montant est en euros, pas en centimes.
 */
export function formatCurrencyDecimal(amount: number | string | null | undefined, currency: string = 'EUR'): string {
    const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
    if (numericAmount === undefined || numericAmount === null || isNaN(numericAmount)) {
        return `0,00 ${getCurrencySymbol(currency)}`;
    }
    const formatted = numericAmount.toLocaleString(getActiveLocale(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return `${formatted} ${getCurrencySymbol(currency)}`;
}

/**
 * Montant Stripe en centimes (« 1234 » devient « 12,34 € »), sans conversion décimale.
 */
export function formatMinorCurrency(minor: number | null | undefined, currency: string = 'EUR'): string {
    if ((currency || 'EUR').toUpperCase() === 'EUR') return formatMinorAmount(minor);
    return formatCurrencyDecimal((minor || 0) / 100, currency);
}
