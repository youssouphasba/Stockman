'use client';

// Partage d'un produit : feuille de partage du téléphone si elle existe, sinon WhatsApp et la copie
// du lien. Le lien ouvre la page du produit, avec sa photo et son prix dans l'aperçu.
import React, { useState } from 'react';
import { Check, Link2, Share2 } from 'lucide-react';
import { productUrl } from './productLinks';
import { sf } from '../lib/i18nText';

export default function ShareProduct({ slug, productId, name, className = '', disabled = false }: {
    slug: string;
    productId: string;
    name: string;
    className?: string;
    disabled?: boolean;
}) {
    const [state, setState] = useState<'idle' | 'menu' | 'copied'>('idle');
    if (disabled) return null;

    const share = async () => {
        const url = `${productUrl(slug, productId)}?utm_source=partage&utm_medium=share&utm_campaign=partage-produit`;
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: name, url });
                return;
            } catch (error) {
                // Partage annulé par le visiteur : rien d'autre à faire.
                if (error instanceof DOMException && error.name === 'AbortError') return;
            }
        }
        setState((current) => (current === 'menu' ? 'idle' : 'menu'));
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(`${productUrl(slug, productId)}?utm_source=copie-lien&utm_medium=share&utm_campaign=partage-produit`);
            setState('copied');
            window.setTimeout(() => setState('idle'), 2500);
        } catch {
            setState('idle');
        }
    };

    const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${name} ${productUrl(slug, productId)}?utm_source=whatsapp&utm_medium=share&utm_campaign=partage-produit`)}`;

    return (
        <div className="relative">
            <button type="button" onClick={share} className={className} aria-label={sf('share.share_named', { name })} aria-expanded={state === 'menu'}>
                {state === 'copied' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
                <span>{state === 'copied' ? sf('share.link_copied') : sf('share.share')}</span>
            </button>
            {state === 'menu' && (
                <div className="absolute bottom-full left-0 z-20 mb-2 w-56 overflow-hidden rounded-xl border border-black/10 bg-white text-sm text-[#111827] shadow-xl">
                    <a href={whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => setState('idle')} className="flex items-center gap-2 px-4 py-3 font-medium hover:bg-black/5">
                        <Share2 className="h-4 w-4" aria-hidden="true" />{sf('share.send_whatsapp')}
                    </a>
                    <button type="button" onClick={copy} className="flex w-full items-center gap-2 px-4 py-3 text-left font-medium hover:bg-black/5">
                        <Link2 className="h-4 w-4" aria-hidden="true" />{sf('share.copy_link')}
                    </button>
                </div>
            )}
        </div>
    );
}
