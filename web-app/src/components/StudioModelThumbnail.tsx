'use client';

import React from 'react';
import { studioThumbnail, type ThemeModelSummary } from '../lib/ecommerceAppearance';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

// Miniature = vrai aperçu du haut de la page du modèle : en-tête, hero
// photo dans sa vraie mise en page, rayons et produits de démonstration
// du métier, aux couleurs et à la typographie du style.
export default function StudioModelThumbnail({ model, large = false }: { model: ThemeModelSummary; large?: boolean }) {
    useTranslation();
    const thumb = studioThumbnail(model);
    const demo = thumb.demo;
    const heading = demo?.heading || thumb.shortName;
    const button = (
        <span className={`inline-block font-extrabold ${large ? 'px-4 py-1.5 text-xs' : 'px-2.5 py-1 text-[8px]'}`}
            style={{
                borderRadius: thumb.radius,
                backgroundColor: thumb.buttonStyle === 'outline' ? 'transparent' : thumb.brand,
                color: thumb.buttonStyle === 'outline' ? thumb.brand : '#FFFFFF',
                border: thumb.buttonStyle === 'outline' ? `1.5px solid ${thumb.brand}` : undefined,
                opacity: thumb.buttonStyle === 'soft' ? 0.92 : 1,
            }}>{trWeb('web_text.decouvrir_8969b8', 'Découvrir')}</span>
    );
    const headingClass = `line-clamp-2 ${large ? (thumb.headingLarge ? 'text-3xl' : 'text-2xl') : (thumb.headingLarge ? 'text-[12px] sm:text-[14px]' : 'text-[11px] sm:text-[12px]')} font-black leading-[1.08] ${thumb.condensed ? 'uppercase tracking-tight' : ''}`;
    const headingStyle = { fontFamily: thumb.editorial ? 'Georgia, serif' : undefined } as React.CSSProperties;
    const heroPhoto = demo?.hero_image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={demo.hero_image} alt="" loading="lazy" className="h-full w-full object-cover" />
    ) : (
        <div className="h-full w-full" style={{ background: `linear-gradient(135deg, ${thumb.brand}, ${thumb.secondary})` }} />
    );
    const productColumns = large ? thumb.columns : Math.min(thumb.columns, 3);
    return (
        <div aria-hidden="true" style={{ backgroundColor: thumb.background, borderRadius: thumb.radius, color: thumb.ink }}
            className={`flex flex-col overflow-hidden text-left ${large ? 'h-[320px] w-full sm:h-[340px]' : 'aspect-[4/5]'}`}>
            {thumb.topBar && (
                <div className={`truncate text-center font-bold ${large ? 'py-1.5 text-[11px]' : 'py-1 text-[7px]'}`}
                    style={thumb.topBar === 'marquee'
                        ? { backgroundColor: thumb.brand, color: '#FFFFFF' }
                        : { backgroundColor: thumb.dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)', color: thumb.ink }}>
                    {thumb.topBar === 'marquee' ? trWeb('web_text.commande_en_ligne_retrait_en_boutique_69c6fe', 'Commande en ligne · Retrait en boutique · Nouveautés') : trWeb('web_text.paiement_securise_retrait_en_boutique_livraison_a1f1da', 'Paiement sécurisé · Retrait en boutique · Livraison')}
                </div>
            )}
            <div className={`flex items-center gap-1.5 ${large ? 'px-5 pt-3' : 'px-2.5 pt-2'} ${thumb.headerCenter ? 'justify-center' : ''}`}>
                <span className={`${large ? 'h-5 w-5' : 'h-3 w-3'} shrink-0 rounded-full`} style={{ backgroundColor: thumb.brand }} />
                <span className={`truncate font-black ${large ? 'text-sm' : 'text-[9px]'}`}>{thumb.shortName}</span>
                {!thumb.headerCenter && (
                    <>
                        <span className="flex-1" />
                        <span className={`${large ? 'hidden text-[11px] sm:inline' : 'hidden text-[7px] sm:inline'} font-semibold opacity-60`}>{trWeb('web_text.accueil_a8ff8f', 'Accueil')}</span>
                        <span className={`${large ? 'hidden text-[11px] sm:inline' : 'hidden text-[7px] sm:inline'} font-semibold opacity-60`}>{trWeb('web_text.catalogue_5a2410', 'Catalogue')}</span>
                        {thumb.showSearch && <span className={`${large ? 'text-[11px]' : 'hidden text-[7px] lg:inline'} font-semibold opacity-60`}>{trWeb('web_text.rechercher_91f7d3', 'Rechercher')}</span>}
                    </>
                )}
            </div>
            {thumb.heroLayout === 'overlay' && (
                <div className={`relative mx-0 mt-2 min-h-0 flex-[1.6] overflow-hidden`}>
                    <div className="absolute inset-0">{heroPhoto}</div>
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.82), rgba(0,0,0,0.28) 70%)' }} />
                    <div className={`absolute inset-x-0 bottom-0 ${large ? 'p-5' : 'p-2.5'} ${thumb.heroCenter ? 'text-center' : ''}`}>
                        <p className={headingClass} style={{ ...headingStyle, color: '#FFFFFF' }}>{heading}</p>
                        {large && demo?.subheading && <p className="mt-1 text-sm font-semibold text-white/85">{demo.subheading}</p>}
                        <span className="mt-1.5 inline-block">{button}</span>
                    </div>
                </div>
            )}
            {thumb.heroLayout === 'split' && (
                <div className={`flex min-h-0 flex-[1.6] items-stretch gap-2 overflow-hidden ${large ? 'px-5 pt-4' : 'px-2.5 pt-2'}`}>
                    <div className={`flex min-w-0 flex-1 flex-col justify-center ${thumb.heroCenter ? 'items-center text-center' : 'items-start'}`}>
                        <p className={headingClass} style={headingStyle}>{heading}</p>
                        {large && demo?.subheading && <p className="mt-1 text-sm font-medium opacity-70">{demo.subheading}</p>}
                        <span className="mt-1.5 inline-block">{button}</span>
                    </div>
                    <div className="min-w-0 flex-1 overflow-hidden" style={{ borderRadius: thumb.radius }}>{heroPhoto}</div>
                </div>
            )}
            {thumb.heroLayout === 'text' && (
                <div className={`min-h-0 flex-[1.1] overflow-hidden ${large ? 'px-5 pt-4' : 'px-2.5 pt-2'} ${thumb.heroCenter ? 'text-center' : ''}`}>
                    <p className={headingClass} style={headingStyle}>{heading}</p>
                    {large && demo?.subheading && <p className="mt-1 text-sm font-medium opacity-70">{demo.subheading}</p>}
                    {thumb.showSearch && (
                        <div className={`mt-2 truncate border font-medium opacity-80 ${large ? 'px-4 py-2 text-xs' : 'px-2 py-1 text-[8px]'}`}
                            style={{ borderRadius: thumb.radius, borderColor: thumb.dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.15)' }}>
                            {trWeb('web_text.rechercher_un_produit_1e4e8d', 'Rechercher un produit…')} </div>
                    )}
                    <span className="mt-2 inline-block">{button}</span>
                </div>
            )}
            {demo && thumb.categoryStyle && (
                <div className={`flex gap-1.5 overflow-hidden ${large ? 'flex-wrap px-5 pt-3' : 'px-2.5 pt-2'}`}>
                    {demo.categories?.slice(0, large ? 4 : 3).map((category) => (
                        <span key={category} className={`truncate font-bold ${large ? 'px-3 py-1.5 text-xs' : 'px-2 py-0.5 text-[7px]'}`}
                            style={thumb.categoryStyle === 'chips'
                                ? { borderRadius: 999, border: `1px solid ${thumb.brand}`, color: thumb.brand }
                                : { borderRadius: thumb.radius, backgroundColor: thumb.dark ? 'rgba(255,255,255,0.1)' : `${thumb.secondary}2E`, color: thumb.ink, flex: 1, textAlign: 'center' }}>
                            {category}
                        </span>
                    ))}
                </div>
            )}
            {demo?.products && demo.products.length > 0 && (
                <div className={`grid min-h-0 flex-1 gap-1.5 overflow-hidden ${large ? 'px-5 pb-4 pt-3' : 'px-2.5 pb-2 pt-2'}`}
                    style={{ gridTemplateColumns: `repeat(${productColumns}, minmax(0, 1fr))` }}>
                    {demo.products.slice(0, productColumns).map((product) => (
                        <div key={product.name} className="min-w-0">
                            <div className="overflow-hidden" style={{ borderRadius: thumb.radius, aspectRatio: thumb.cardRatio === 'portrait' ? '3/4' : thumb.cardRatio === 'landscape' ? '4/3' : '1/1', maxHeight: large ? 96 : 54 }}>
                                {product.image
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img src={product.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                                    : <div className="h-full w-full" style={{ backgroundColor: thumb.secondary, opacity: 0.5 }} />}
                            </div>
                            <p className={`mt-1 truncate font-bold ${large ? 'text-xs' : 'text-[7px]'}`}>{product.name}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

