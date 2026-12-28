'use client';

import { inputClass } from './ui/Field';
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, ImageIcon, Images, Minus, Plus, Search, X } from 'lucide-react';
import { THEME_COLOR_SWATCHES, normalizeHexColor, type ThemeField, type ThemeMediaItem, type ThemeProductItem } from '../lib/ecommerceAppearance';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

const secondaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white transition-colors hover:bg-white/10 disabled:opacity-50';

// Couleur libre : sélecteur du navigateur et code hexadécimal, appliqués dès qu'ils sont valides.
function CustomColor({ label, value, disabled, onChange }: { label: string; value: string; disabled: boolean; onChange: (value: string) => void }) {
    useTranslation();
    const [draft, setDraft] = useState<string | null>(null);
    const current = normalizeHexColor(value) || '#000000';
    return (
        <div className="col-span-2 flex items-center gap-2 md:col-span-3">
            <input
                type="color"
                value={current.toLowerCase()}
                disabled={disabled}
                onChange={(event) => onChange(event.target.value.toUpperCase())}
                aria-label={trWeb('web_text.choisir_une_couleur_personnalisee_6634f9', '{{v0}} : choisir une couleur personnalisée', { v0: (label) })}
                className="h-11 w-14 shrink-0 cursor-pointer rounded-xl border border-white/10 bg-white/5 p-1 disabled:opacity-60"
            />
            <input
                value={draft ?? (normalizeHexColor(value) || '')}
                disabled={disabled}
                maxLength={7}
                spellCheck={false}
                placeholder="#RRGGBB"
                aria-label={trWeb('web_text.code_de_la_couleur_personnalisee_502956', '{{v0}} : code de la couleur personnalisée', { v0: (label) })}
                onChange={(event) => {
                    setDraft(event.target.value);
                    const color = normalizeHexColor(event.target.value);
                    if (color) onChange(color);
                }}
                onBlur={() => setDraft(null)}
                className={`${inputClass} max-w-40 font-mono uppercase`}
            />
            <span className="text-xs text-slate-500">{trWeb('web_text.couleur_personnalisee_a2881b', 'Couleur personnalisée')}</span>
        </div>
    );
}

function normalizeToken(text: string) {
    return text.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

// Sélection manuelle ordonnée de produits du catalogue (épinglage en tête de grille).
function ProductMultiPicker({ field, value, disabled, products, onChange }: {
    field: ThemeField;
    value: string;
    disabled: boolean;
    products: ThemeProductItem[];
    onChange: (value: string) => void;
}) {
    useTranslation();
    const [query, setQuery] = useState('');
    const selected = value.split(',').map((token) => token.trim()).filter(Boolean);
    const maxLen = field.max_length || 500;
    const known = new Map<string, ThemeProductItem>();
    for (const p of products) known.set(normalizeToken(p.name).toLowerCase(), p);

    const commit = (next: string[]) => {
        const cleaned = next.map(normalizeToken).filter(Boolean);
        let joined = cleaned.join(', ');
        while (joined.length > maxLen && cleaned.length > 0) {
            cleaned.pop();
            joined = cleaned.join(', ');
        }
        onChange(joined);
    };

    const move = (index: number, delta: number) => {
        const target = index + delta;
        if (target < 0 || target >= selected.length) return;
        const copy = [...selected];
        const [item] = copy.splice(index, 1);
        copy.splice(target, 0, item);
        commit(copy);
    };

    const selectedKeys = new Set(selected.map((s) => s.toLowerCase()));
    const normalizedQuery = query.trim().toLowerCase();
    const candidates = products.filter((p) => {
        const token = normalizeToken(p.name);
        if (!token || selectedKeys.has(token.toLowerCase())) return false;
        if (!normalizedQuery) return true;
        return token.toLowerCase().includes(normalizedQuery)
            || (p.category || '').toLowerCase().includes(normalizedQuery);
    });

    if (!products.length && !selected.length) {
        return <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.aucun_produit_actif_dans_votre_catalogue_8d6fa1', 'Aucun produit actif dans votre catalogue pour le moment.')}</p>;
    }

    return (
        <div className="space-y-2.5">
            {selected.length > 0 && (
                <ol className="space-y-1.5" aria-label={trWeb('web_text.produits_selectionnes_dans_l_ordre_d_1e1c97', 'Produits sélectionnés dans l\'ordre d\'affichage')}>
                    {selected.map((token, index) => {
                        const match = known.get(token.toLowerCase());
                        return (
                            <li key={`${token}-${index}`} className="flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-sm text-white">
                                <span className="w-5 shrink-0 text-xs font-black text-primary">{index + 1}.</span>
                                <span className="min-w-0 flex-1 truncate font-semibold" title={match?.name || token}>{match?.name || token}</span>
                                {!match && <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">introuvable</span>}
                                {!disabled && (
                                    <div className="flex shrink-0 items-center gap-0.5">
                                        <button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Monter ${token}`} title={trWeb('web_text.monter_dd1b79', 'Monter')} className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 disabled:opacity-30"><ArrowUp size={13} /></button>
                                        <button type="button" disabled={index === selected.length - 1} onClick={() => move(index, 1)} aria-label={`Descendre ${token}`} title={trWeb('web_text.descendre_383f2e', 'Descendre')} className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 disabled:opacity-30"><ArrowDown size={13} /></button>
                                        <button type="button" onClick={() => commit(selected.filter((_, i) => i !== index))} aria-label={`Retirer ${token}`} title={trWeb('web_text.retirer_54ec24', 'Retirer')} className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-200 hover:bg-rose-500/20 hover:text-rose-200"><X size={13} /></button>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            )}
            {!disabled && products.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2 space-y-2">
                    <div className="relative">
                        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={trWeb('web_text.rechercher_un_produit_a_ajouter_dd3b2c', 'Rechercher un produit à ajouter...')}
                            aria-label={trWeb('web_text.rechercher_un_produit_b46072', '{{v0}} : rechercher un produit', { v0: (field.label) })}
                            className={`${inputClass} py-2 pl-8 text-xs`}
                        />
                    </div>
                    <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                        {candidates.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-slate-400">
                                {normalizedQuery ? trWeb('web_text.aucun_produit_ne_correspond_a_cette_6a7f87', 'Aucun produit ne correspond à cette recherche.') : trWeb('web_text.tous_les_produits_disponibles_sont_deja_88b323', 'Tous les produits disponibles sont déjà sélectionnés.')}
                            </p>
                        ) : candidates.map((product) => {
                            const token = normalizeToken(product.name);
                            const projected = selected.length ? `${selected.join(', ')}, ${token}` : token;
                            const tooLong = projected.length > maxLen;
                            return (
                                <button
                                    key={product.product_id || token}
                                    type="button"
                                    disabled={tooLong}
                                    onClick={() => commit([...selected, token])}
                                    title={tooLong ? trWeb('web_text.limite_maximale_de_selection_atteinte_8b2bbf', 'Limite maximale de sélection atteinte') : `Ajouter ${product.name}`}
                                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
                                >
                                    <span className="min-w-0 flex-1 truncate font-medium">{product.name}</span>
                                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400">
                                        {product.category && <span className="max-w-[90px] truncate rounded bg-white/5 px-1.5 py-0.5">{product.category}</span>}
                                        {product.available === false && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">{trWeb('web_text.epuise_c9df52', 'Épuisé')}</span>}
                                        <Plus size={14} className="text-primary" aria-hidden="true" />
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// Sélection visuelle d'un seul produit du catalogue (Produit mis en avant).
function ProductSinglePicker({ field, value, disabled, products, onChange }: {
    field: ThemeField;
    value: string;
    disabled: boolean;
    products: ThemeProductItem[];
    onChange: (value: string) => void;
}) {
    useTranslation();
    const [query, setQuery] = useState('');
    const maxLen = field.max_length || 120;
    const normalizedQuery = query.trim().toLowerCase();
    const currentLower = value.trim().toLowerCase();
    const candidates = products.filter((p) => {
        if (!normalizedQuery) return true;
        return p.name.toLowerCase().includes(normalizedQuery)
            || (p.category || '').toLowerCase().includes(normalizedQuery);
    });

    if (!products.length && !value) {
        return <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.aucun_produit_actif_dans_votre_catalogue_8d6fa1', 'Aucun produit actif dans votre catalogue pour le moment.')}</p>;
    }

    return (
        <div className="space-y-2">
            {value && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-white">
                    <span className="min-w-0 flex-1 truncate font-semibold" title={value}>{value}</span>
                    {!disabled && (
                        <button type="button" onClick={() => onChange('')} aria-label={trWeb('web_text.revenir_au_choix_automatique_fe666a', 'Revenir au choix automatique')} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-200 hover:bg-white/10">
                            <X size={13} />Automatique
                        </button>
                    )}
                </div>
            )}
            {!disabled && products.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2 space-y-2">
                    <div className="relative">
                        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={trWeb('web_text.rechercher_un_produit_0da008', 'Rechercher un produit...')}
                            aria-label={trWeb('web_text.rechercher_un_produit_b46072', '{{v0}} : rechercher un produit', { v0: (field.label) })}
                            className={`${inputClass} py-2 pl-8 text-xs`}
                        />
                    </div>
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                        {candidates.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-slate-400">{trWeb('web_text.aucun_produit_ne_correspond_a_cette_6a7f87', 'Aucun produit ne correspond à cette recherche.')}</p>
                        ) : candidates.map((product) => {
                            const token = product.name.trim().slice(0, maxLen);
                            const active = currentLower === token.toLowerCase();
                            return (
                                <button
                                    key={product.product_id || token}
                                    type="button"
                                    onClick={() => onChange(active ? '' : token)}
                                    aria-pressed={active}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${active ? 'bg-primary/20 text-white' : 'text-slate-200 hover:bg-white/10'}`}
                                >
                                    <span className="min-w-0 flex-1 truncate font-medium">{product.name}</span>
                                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400">
                                        {product.category && <span className="max-w-[90px] truncate rounded bg-white/5 px-1.5 py-0.5">{product.category}</span>}
                                        {product.available === false && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">{trWeb('web_text.epuise_c9df52', 'Épuisé')}</span>}
                                        {active && <Check size={14} className="text-primary" aria-hidden="true" />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// Champ de réglage commun au panneau d'apparence et à l'éditeur visuel, généré depuis le registre.
export default function ThemeFieldInput({ field, value, disabled, media, categories, products, onChange, onPick }: {
    field: ThemeField;
    value: string;
    disabled: boolean;
    media?: ThemeMediaItem | null;
    // Catégories et produits réels du catalogue, pour les champs qui les proposent.
    categories?: string[];
    products?: ThemeProductItem[];
    onChange: (value: string) => void;
    onPick?: () => void;
}) {
    useTranslation();
    if (field.type === 'media_id') {
        return (
            <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/5">
                    {media?.thumbnail_url ? (
                        // Les médias sont déjà optimisés en WebP par le serveur.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={media.thumbnail_url} alt={media.alt || field.label} width={64} height={64} className="h-16 w-16 object-cover" />
                    ) : (
                        <ImageIcon size={22} className="text-slate-500" aria-label={value ? 'Image indisponible' : trWeb('web_text.aucune_image_768c8a', 'Aucune image')} />
                    )}
                </div>
                {!disabled && onPick && (
                    <button type="button" className={secondaryButton} onClick={onPick}>
                        <Images size={16} />{value ? "Changer l'image" : trWeb('web_text.choisir_une_image_7f4f6a', 'Choisir une image')}
                    </button>
                )}
                {!disabled && value && <button type="button" className={secondaryButton} onClick={() => onChange('')}>{trWeb('web_text.retirer_54ec24', 'Retirer')}</button>}
            </div>
        );
    }
    if (field.type === 'color' || field.type === 'enum') {
        const options = field.type === 'color' ? THEME_COLOR_SWATCHES.map((swatch) => ({ value: swatch.value, label: swatch.label })) : field.options || [];
        const current = field.type === 'color' ? value.toUpperCase() : value;
        const custom = field.type === 'color' && current && !options.some((option) => option.value === current);
        return (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3" role="radiogroup" aria-label={field.label}>
                {options.map((option) => {
                    const active = current === option.value;
                    return (
                        <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            disabled={disabled}
                            onClick={() => onChange(option.value)}
                            className={`flex min-h-11 items-center gap-2 rounded-2xl border px-3 text-left text-sm font-bold transition disabled:opacity-60 ${active ? 'border-primary bg-primary/10 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}
                        >
                            {field.type === 'color' && <span className="h-5 w-5 shrink-0 rounded-full border border-white/20" style={{ backgroundColor: option.value }} />}
                            {option.label}
                        </button>
                    );
                })}
                {custom && (
                    <span className="flex min-h-11 items-center gap-2 rounded-2xl border border-primary bg-primary/10 px-3 text-sm font-bold text-white">
                        <span className="h-5 w-5 shrink-0 rounded-full border border-white/20" style={{ backgroundColor: current }} />
                        {trWeb('web_text.couleur_actuelle_8186d4', 'Couleur actuelle')} {current}
                    </span>
                )}
                {field.type === 'color' && <CustomColor label={field.label} value={value} disabled={disabled} onChange={onChange} />}
            </div>
        );
    }
    if (field.source === 'categories') {
        const list = categories || [];
        const missing = !!value && !list.includes(value);
        if (!list.length && !value) {
            return <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.aucune_categorie_dans_votre_catalogue_pour_2681ff', 'Aucune catégorie dans votre catalogue pour le moment : classez vos produits pour utiliser cette section.')}</p>;
        }
        return (
            <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-label={field.label} className={`${inputClass} bg-background`}>
                <option value="">{trWeb('web_text.choisir_une_categorie_b17558', 'Choisir une catégorie')}</option>
                {missing && <option value={value}>{value} {trWeb('web_text.introuvable_dans_le_catalogue_768cd4', '(introuvable dans le catalogue)')}</option>}
                {list.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
        );
    }
    if (field.source === 'products') {
        return <ProductMultiPicker field={field} value={value} disabled={disabled} products={products || []} onChange={onChange} />;
    }
    if (field.source === 'product') {
        return <ProductSinglePicker field={field} value={value} disabled={disabled} products={products || []} onChange={onChange} />;
    }
    if (field.type === 'boolean') {
        const checked = value === 'true';
        return (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold text-white">
                <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked ? 'true' : 'false')} className="h-5 w-5 accent-[#10B981]" />
                {checked ? trWeb('web_text.active_42ce0b', 'Activé') : trWeb('web_text.desactive_2d32fa', 'Désactivé')}
            </label>
        );
    }
    if (field.type === 'integer') {
        const min = field.min ?? 0;
        const max = field.max ?? 99;
        const number = value ? Number(value) : min;
        const step = (delta: number) => onChange(String(Math.min(max, Math.max(min, number + delta))));
        return (
            <div className="flex items-center gap-3">
                <button type="button" aria-label={`Diminuer : ${field.label}`} className={secondaryButton} disabled={disabled || number <= min} onClick={() => step(-1)}><Minus size={16} /></button>
                <span className="min-w-10 text-center text-base font-black text-white" aria-live="polite">{number}</span>
                <button type="button" aria-label={`Augmenter : ${field.label}`} className={secondaryButton} disabled={disabled || number >= max} onClick={() => step(1)}><Plus size={16} /></button>
                <span className="text-xs text-slate-500">{trWeb('web_text.de_600ccd', 'de')} {min} {trWeb('web_text.a_c34f17', 'à')} {max}</span>
            </div>
        );
    }
    const common = {
        value,
        disabled,
        maxLength: field.max_length,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
        className: field.multiline ? `${inputClass} resize-none` : inputClass,
        'aria-label': field.label,
    };
    return field.multiline ? <textarea rows={3} {...common} /> : <input {...common} />;
}
