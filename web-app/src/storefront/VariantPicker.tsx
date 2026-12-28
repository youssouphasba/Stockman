'use client';

/* eslint-disable @next/next/no-img-element -- les photos des produits sont déjà optimisées par Stockman. */
// Choix de la variante (taille, couleur…) et galerie de photos, partagés par
// la vitrine Basic et les modèles à sections. Les couleurs suivent le thème
// quand il en définit, avec un repli neutre pour la vitrine Basic.
import React from 'react';
import type { StorefrontProduct, StorefrontVariant } from './types';
import { chooseValue, selectionFromVariant, valueAvailable } from './variantSelection';
import { sf } from '../lib/i18nText';

const selectedStyle: React.CSSProperties = {
    background: 'var(--sf-text, #0f172a)',
    color: 'var(--sf-bg, #ffffff)',
    borderColor: 'var(--sf-text, #0f172a)',
};
const idleStyle: React.CSSProperties = {
    borderColor: 'var(--sf-border, #e2e8f0)',
    color: 'inherit',
};

export function VariantPicker({ product, variant, onChange }: {
    product: StorefrontProduct;
    variant: StorefrontVariant | null;
    onChange: (variant: StorefrontVariant | null) => void;
}) {
    const options = product.options || [];
    const variants = product.variants || [];
    if (variants.length === 0) return null;

    // Anciennes variantes plates, sans options structurées : choix direct.
    if (options.length === 0) {
        return (
            <div className="mt-5">
                <p className="text-sm font-semibold">{variant ? sf('product.variant_named', { name: variant.name }) : sf('product.variant')}</p>
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={sf('product.variant')}>
                    {variants.map((item) => (
                        <button
                            key={item.variant_id}
                            type="button"
                            role="radio"
                            aria-checked={variant?.variant_id === item.variant_id}
                            disabled={!item.available}
                            onClick={() => onChange(item)}
                            className="min-h-11 rounded-full border px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through"
                            style={variant?.variant_id === item.variant_id ? selectedStyle : idleStyle}
                        >
                            {item.name}
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    const selection = selectionFromVariant(product, variant);
    return (
        <div className="mt-5 space-y-4">
            {options.map((option, optionIndex) => (
                <div key={option.name}>
                    <p className="text-sm font-semibold">
                        {option.name}{selection[option.name] ? ` : ${selection[option.name]}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={option.name}>
                        {option.values.map((value) => {
                            const available = valueAvailable(product, selection, optionIndex, value);
                            const chosen = selection[option.name] === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    role="radio"
                                    aria-checked={chosen}
                                    disabled={!available && !chosen}
                                    onClick={() => onChange(chooseValue(product, selection, option.name, value).variant)}
                                    className="min-h-11 rounded-full border px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through"
                                    style={chosen ? selectedStyle : idleStyle}
                                >
                                    {value}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}

export function ProductGallery({ product, image, onSelect }: {
    product: StorefrontProduct;
    image: string | null;
    onSelect: (image: string) => void;
}) {
    const images = product.images && product.images.length > 0
        ? product.images
        : product.image ? [product.image] : [];
    if (images.length < 2) return null;
    return (
        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={sf('product.photos_of', { name: product.name })}>
            {images.map((item, index) => (
                <button
                    key={`${item}-${index}`}
                    type="button"
                    role="radio"
                    aria-checked={image === item}
                    aria-label={sf('product.photo_of', { index: index + 1, name: product.name })}
                    onClick={() => onSelect(item)}
                    className="h-16 w-16 overflow-hidden rounded-xl border-2"
                    style={{ borderColor: image === item ? 'var(--sf-text, #0f172a)' : 'var(--sf-border, #e2e8f0)' }}
                >
                    <img src={item} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </button>
            ))}
        </div>
    );
}
