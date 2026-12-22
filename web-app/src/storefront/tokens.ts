// Jetons de style des modèles à sections : palettes sémantiques, contraste calculé et formes.
// La couleur de marque enregistrée n'est jamais remplacée : un contour la rend visible si besoin.
import type { CSSProperties } from 'react';
import { enumSetting, type ThemeSettings } from './types';

type Palette = { bg: string; surface: string; text: string; muted: string; border: string; overlay: string };

const PALETTES: Record<'light' | 'cream' | 'dark' | 'sand' | 'midnight', Palette> = {
    light: { bg: '#FFFFFF', surface: '#F5F6F8', text: '#111827', muted: '#4B5563', border: '#E5E7EB', overlay: 'rgba(17, 24, 39, 0.55)' },
    cream: { bg: '#FBF8F3', surface: '#F2ECE2', text: '#1F1A14', muted: '#5C5246', border: '#E4DBCC', overlay: 'rgba(31, 26, 20, 0.5)' },
    sand: { bg: '#F7F1E8', surface: '#ECE2D2', text: '#231C15', muted: '#665A4D', border: '#DFD2BE', overlay: 'rgba(35, 28, 21, 0.5)' },
    dark: { bg: '#0F1217', surface: '#181C23', text: '#F3F4F6', muted: '#AEB6C2', border: '#2B313B', overlay: 'rgba(0, 0, 0, 0.55)' },
    midnight: { bg: '#0B1020', surface: '#141B31', text: '#F3F6FF', muted: '#9AA8C7', border: '#253052', overlay: 'rgba(6, 10, 22, 0.65)' },
};

const DEFAULT_ACCENT: Record<keyof typeof PALETTES, string> = {
    light: '#111827',
    cream: '#2F2419',
    sand: '#6B4226',
    dark: '#F3F4F6',
    midnight: '#60A5FA',
};

const SECTION_SPACING_MAP: Record<'compact' | 'normal' | 'airy', string> = {
    compact: '2.5rem',
    normal: '4rem',
    airy: '5.5rem',
};

const CARD_RATIO_MAP: Record<'square' | 'portrait' | 'landscape', string> = {
    square: '1 / 1',
    portrait: '3 / 4',
    landscape: '4 / 3',
};

function channel(value: number) {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
    const match = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!match) return 0;
    const value = parseInt(match[1], 16);
    return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
}

export function contrastRatio(first: string, second: string): number {
    const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
}

// Le meilleur des deux textes atteint toujours au moins 4,5:1, quelle que soit la couleur de fond.
export function readableTextOn(background: string): string {
    return contrastRatio(background, '#FFFFFF') >= contrastRatio(background, '#111111') ? '#FFFFFF' : '#111111';
}

function withAlpha(hex: string, alpha: number) {
    const value = parseInt(hex.slice(1), 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

export type StorefrontTokens = {
    style: CSSProperties;
    scheme: keyof typeof PALETTES;
    accent: string;
    onAccent: string;
    // Contour ajouté aux actions quand la couleur de marque se distingue mal du fond (WCAG 1.4.11).
    accentNeedsOutline: boolean;
};

export function buildTokens(settings: ThemeSettings, brandColor: string | null | undefined): StorefrontTokens {
    const scheme = enumSetting(settings, 'color_scheme', ['light', 'cream', 'dark', 'sand', 'midnight'] as const, 'light');
    const palette = PALETTES[scheme];
    const isDarkScheme = scheme === 'dark' || scheme === 'midnight';
    const accent = brandColor && /^#[0-9a-f]{6}$/i.test(brandColor) ? brandColor.toUpperCase() : DEFAULT_ACCENT[scheme];
    const rawSecondary = typeof settings.secondary_color === 'string' && /^#[0-9a-f]{6}$/i.test(settings.secondary_color)
        ? settings.secondary_color.toUpperCase()
        : accent;
    const square = enumSetting(settings, 'corner_style', ['rounded', 'square'] as const, 'rounded') === 'square';
    const buttonStyle = enumSetting(settings, 'button_style', ['solid', 'outline', 'soft'] as const, 'solid');
    const spacing = enumSetting(settings, 'section_spacing', ['compact', 'normal', 'airy'] as const, 'normal');
    const cardRatio = enumSetting(settings, 'card_image_ratio', ['square', 'portrait', 'landscape'] as const, 'square');
    const headingScale = enumSetting(settings, 'heading_scale', ['standard', 'large', 'extra-large'] as const, 'standard');
    const accentContrastOk = contrastRatio(accent, palette.bg) >= 3;
    const btnBg = buttonStyle === 'outline' ? 'transparent' : buttonStyle === 'soft' ? withAlpha(accent, isDarkScheme ? 0.24 : 0.14) : accent;
    const btnText = buttonStyle === 'solid' ? readableTextOn(accent) : (accentContrastOk ? accent : palette.text);
    const btnBorder = buttonStyle === 'outline' ? `1.5px solid ${accentContrastOk ? accent : palette.text}` : '1.5px solid transparent';
    const style = {
        '--sf-bg': palette.bg,
        '--sf-surface': palette.surface,
        '--sf-text': palette.text,
        '--sf-muted': palette.muted,
        '--sf-border': palette.border,
        '--sf-overlay': palette.overlay,
        '--sf-accent': accent,
        // Anneau de focus toujours visible (WCAG 1.4.11, 3:1) : accent si lisible, sinon texte.
        '--sf-focus': accentContrastOk ? accent : palette.text,
        '--sf-on-accent': readableTextOn(accent),
        '--sf-secondary': rawSecondary,
        '--sf-on-secondary': readableTextOn(rawSecondary),
        '--sf-accent-soft': withAlpha(accent, isDarkScheme ? 0.22 : 0.1),
        '--sf-btn-bg': btnBg,
        '--sf-btn-text': btnText,
        '--sf-btn-border': btnBorder,
        '--sf-section-py': SECTION_SPACING_MAP[spacing],
        '--sf-card-ratio': CARD_RATIO_MAP[cardRatio],
        '--sf-heading-scale': headingScale === 'extra-large' ? '1.28' : headingScale === 'large' ? '1.14' : '1',
        '--sf-radius': square ? '2px' : '14px',
        '--sf-radius-lg': square ? '4px' : '24px',
        '--sf-radius-pill': square ? '2px' : '999px',
    } as CSSProperties;
    return { style, scheme, accent, onAccent: readableTextOn(accent), accentNeedsOutline: !accentContrastOk };
}

export const FONT_PAIRINGS = ['modern', 'editorial', 'friendly', 'technical', 'condensed'] as const;
export type FontPairing = typeof FONT_PAIRINGS[number];
