/**
 * Décodage des codes-barres balances poids-prix (EAN-13 préfixes 20 à 29)
 * et retour sonore optionnel pour le mode douchette Web.
 */

export type ScaleBarcodeMode = 'weight' | 'price' | 'disabled';
export type ScaleBarcodeUnit = 'kg' | 'g' | 'currency';

export interface ScalePrefixRule {
    prefix: string;
    mode: ScaleBarcodeMode;
    plu_digits: 4 | 5;
    value_digits: 4 | 5;
    decimals: 0 | 1 | 2 | 3;
    unit: ScaleBarcodeUnit;
    has_value_check_digit: boolean;
}

export interface ScaleBarcodeConfig {
    enabled: boolean;
    verify_check_digit: boolean;
    default_scanner_gun?: boolean;
    presets: ScalePrefixRule[];
}

export interface ParsedScaleBarcode {
    barcode: string;
    prefix: string;
    mode: 'weight' | 'price';
    plu: string;
    plu_normalized: string;
    value_raw: string;
    value: number;
    unit: ScaleBarcodeUnit;
    decimals: number;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
    'XOF', 'XAF', 'GNF', 'MGA', 'RWF', 'BIF', 'DJF', 'KMF', 'JPY', 'KRW',
]);

const VALID_PREFIXES = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29'];

export function isZeroDecimalCurrency(currency?: string | null): boolean {
    return ZERO_DECIMAL_CURRENCIES.has(String(currency || '').trim().toUpperCase());
}

export function validateEan13CheckDigit(raw: string): boolean {
    const code = String(raw || '').replace(/\s+/g, '');
    if (!/^\d{13}$/.test(code)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
        const digit = Number(code[i]);
        sum += i % 2 === 0 ? digit : digit * 3;
    }
    const expected = (10 - (sum % 10)) % 10;
    return expected === Number(code[12]);
}

export function buildScalePresetEurope(): ScaleBarcodeConfig {
    return {
        enabled: true,
        verify_check_digit: true,
        presets: VALID_PREFIXES.map((prefix) =>
            Number(prefix) <= 25
                ? { prefix, mode: 'weight', plu_digits: 5, value_digits: 5, decimals: 3, unit: 'kg', has_value_check_digit: false }
                : { prefix, mode: 'price', plu_digits: 5, value_digits: 5, decimals: 2, unit: 'currency', has_value_check_digit: false }
        ),
    };
}

export function buildScalePresetUemoa(): ScaleBarcodeConfig {
    return {
        enabled: true,
        verify_check_digit: true,
        presets: VALID_PREFIXES.map((prefix) =>
            Number(prefix) <= 25
                ? { prefix, mode: 'weight', plu_digits: 5, value_digits: 5, decimals: 3, unit: 'kg', has_value_check_digit: false }
                : { prefix, mode: 'price', plu_digits: 5, value_digits: 5, decimals: 0, unit: 'currency', has_value_check_digit: false }
        ),
    };
}

export function buildScalePresetPlu4(currency?: string | null): ScaleBarcodeConfig {
    const priceDecimals: 0 | 2 = isZeroDecimalCurrency(currency) ? 0 : 2;
    return {
        enabled: true,
        verify_check_digit: true,
        presets: VALID_PREFIXES.map((prefix) =>
            Number(prefix) <= 25
                ? { prefix, mode: 'weight', plu_digits: 4, value_digits: 5, decimals: 3, unit: 'kg', has_value_check_digit: true }
                : { prefix, mode: 'price', plu_digits: 4, value_digits: 5, decimals: priceDecimals, unit: 'currency', has_value_check_digit: true }
        ),
    };
}

export function defaultScaleBarcodeConfig(currency?: string | null): ScaleBarcodeConfig {
    return isZeroDecimalCurrency(currency) ? buildScalePresetUemoa() : buildScalePresetEurope();
}

export function normalizeScaleBarcodeConfig(
    raw?: Partial<ScaleBarcodeConfig> | null,
    currency?: string | null,
): ScaleBarcodeConfig {
    const defaults = defaultScaleBarcodeConfig(currency);
    if (!raw || typeof raw !== 'object') return defaults;

    const byPrefix = new Map<string, ScalePrefixRule>();
    defaults.presets.forEach((rule) => byPrefix.set(rule.prefix, { ...rule }));

    if (Array.isArray(raw.presets)) {
        raw.presets.forEach((item) => {
            if (!item || typeof item !== 'object') return;
            const prefix = String(item.prefix || '').trim();
            const base = byPrefix.get(prefix);
            if (!base) return;
            const mode: ScaleBarcodeMode =
                item.mode === 'weight' || item.mode === 'price' || item.mode === 'disabled'
                    ? item.mode
                    : base.mode;
            const pluDigits: 4 | 5 = item.plu_digits === 4 ? 4 : 5;
            let hasValueCheckDigit = Boolean(item.has_value_check_digit ?? (pluDigits === 4));
            let valueDigits = 10 - pluDigits - (hasValueCheckDigit ? 1 : 0);
            if (valueDigits !== 4 && valueDigits !== 5) {
                hasValueCheckDigit = false;
                valueDigits = 10 - pluDigits;
            }
            const unit: ScaleBarcodeUnit =
                mode === 'price'
                    ? 'currency'
                    : item.unit === 'g' || item.unit === 'kg'
                        ? item.unit
                        : base.unit === 'currency'
                            ? 'kg'
                            : base.unit;
            const defaultDec: 0 | 1 | 2 | 3 =
                mode === 'price'
                    ? (isZeroDecimalCurrency(currency) ? 0 : 2)
                    : unit === 'kg'
                        ? 3
                        : 0;
            const rawDec = Number(item.decimals);
            const decimals: 0 | 1 | 2 | 3 =
                Number.isInteger(rawDec) && rawDec >= 0 && rawDec <= 3
                    ? (rawDec as 0 | 1 | 2 | 3)
                    : defaultDec;

            byPrefix.set(prefix, {
                prefix,
                mode,
                plu_digits: pluDigits,
                value_digits: valueDigits as 4 | 5,
                decimals,
                unit,
                has_value_check_digit: hasValueCheckDigit,
            });
        });
    }

    return {
        enabled: raw.enabled !== false,
        verify_check_digit: raw.verify_check_digit !== false,
        default_scanner_gun: Boolean(raw.default_scanner_gun),
        presets: VALID_PREFIXES.map((prefix) => byPrefix.get(prefix)!),
    };
}

export function parseScaleBarcode(
    barcode: string,
    config?: Partial<ScaleBarcodeConfig> | null,
    currency?: string | null,
): ParsedScaleBarcode | null {
    const code = String(barcode || '').replace(/\s+/g, '');
    if (!/^\d{13}$/.test(code)) return null;
    const prefix = code.slice(0, 2);
    if (!VALID_PREFIXES.includes(prefix)) return null;

    const cfg = normalizeScaleBarcodeConfig(config, currency);
    if (!cfg.enabled) return null;
    if (cfg.verify_check_digit && !validateEan13CheckDigit(code)) return null;

    const rule = cfg.presets.find((entry) => entry.prefix === prefix);
    if (!rule || rule.mode === 'disabled') return null;

    const pluStart = 2;
    const pluEnd = pluStart + rule.plu_digits;
    const valueStart = pluEnd + (rule.has_value_check_digit ? 1 : 0);
    const valueEnd = valueStart + rule.value_digits;
    if (valueEnd !== 12) return null;

    const plu = code.slice(pluStart, pluEnd);
    const pluNormalized = plu.replace(/^0+/, '') || '0';
    const valueRaw = code.slice(valueStart, valueEnd);
    const value = Number((Number(valueRaw) / 10 ** rule.decimals).toFixed(rule.decimals));
    if (!Number.isFinite(value) || value <= 0) return null;

    return {
        barcode: code,
        prefix,
        mode: rule.mode,
        plu,
        plu_normalized: pluNormalized,
        value_raw: valueRaw,
        value,
        unit: rule.unit,
        decimals: rule.decimals,
    };
}

export function findProductForScalePlu<T extends {
    sku?: string | null;
    barcode?: string | null;
    is_active?: boolean;
    variants?: Array<{ sku?: string | null; barcode?: string | null; is_active?: boolean }>;
}>(
    products: T[],
    parsed: ParsedScaleBarcode,
): { product: T; variant?: any; ambiguous?: boolean } | null {
    const exactHits: Array<{ product: T; variant?: any }> = [];
    const prefixHits: Array<{ product: T; variant?: any }> = [];

    const classify = (rawCode?: string | null): 'exact' | 'prefix' | null => {
        const clean = String(rawCode || '').replace(/\s+/g, '');
        if (!clean) return null;
        if (clean === parsed.plu || clean === parsed.plu_normalized) return 'exact';
        if (/^\d+$/.test(clean) && (clean.replace(/^0+/, '') || '0') === parsed.plu_normalized && clean.length <= Math.max(parsed.plu.length, 6)) {
            return 'exact';
        }
        if (clean === `${parsed.prefix}${parsed.plu}`) return 'prefix';
        if (/^\d{13}$/.test(clean) && clean.startsWith(`${parsed.prefix}${parsed.plu}`)) return 'prefix';
        return null;
    };

    for (const product of products) {
        if (!product || product.is_active === false) continue;
        const activeVars = Array.isArray(product.variants)
            ? product.variants.filter((v) => v && v.is_active !== false)
            : [];
        for (const variant of activeVars) {
            const c1 = classify(variant.sku);
            const c2 = classify(variant.barcode);
            const hit = c1 === 'exact' || c2 === 'exact' ? 'exact' : c1 || c2;
            if (hit === 'exact') exactHits.push({ product, variant });
            else if (hit === 'prefix') prefixHits.push({ product, variant });
        }
        const p1 = classify(product.sku);
        const p2 = classify(product.barcode);
        const pHit = p1 === 'exact' || p2 === 'exact' ? 'exact' : p1 || p2;
        if (pHit === 'exact') exactHits.push({ product });
        else if (pHit === 'prefix') prefixHits.push({ product });
    }

    if (exactHits.length === 1) return exactHits[0];
    if (exactHits.length > 1) return { product: exactHits[0].product, ambiguous: true };
    if (prefixHits.length === 1) return prefixHits[0];
    if (prefixHits.length > 1) return { product: prefixHits[0].product, ambiguous: true };
    return null;
}

export function playPosScanBeep(kind: 'ok' | 'scale' | 'error'): void {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;

        const tone = (freq: number, start: number, duration: number, type: OscillatorType = 'sine', gainValue = 0.08) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, start);
            gain.gain.setValueAtTime(gainValue, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + duration);
        };

        if (kind === 'ok') {
            tone(1040, now, 0.075, 'sine', 0.07);
        } else if (kind === 'scale') {
            tone(880, now, 0.065, 'sine', 0.07);
            tone(1320, now + 0.08, 0.085, 'sine', 0.07);
        } else {
            tone(260, now, 0.14, 'square', 0.05);
            tone(190, now + 0.16, 0.18, 'square', 0.05);
        }
        window.setTimeout(() => {
            void ctx.close().catch(() => {});
        }, 500);
    } catch {
        // AudioContext non disponible ou bloqué par le navigateur
    }
}
