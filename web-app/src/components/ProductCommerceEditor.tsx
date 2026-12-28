import React from 'react';
import { ImagePlus, Plus, Star, Trash2 } from 'lucide-react';
import {
    MAX_PRODUCT_IMAGES,
    MAX_PRODUCT_OPTIONS,
    MAX_PRODUCT_VARIANTS,
    combinationCount,
    makeGalleryImagePrimary,
    optionsFromDrafts,
    regenerateVariants,
    removeGalleryImage,
    variantsTotalQuantity,
    type ProductOptionDraft,
    type ProductVariantDraft,
} from '../utils/productCommerce';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

// Édition de la galerie et des variantes dans la fiche produit web.
// La première photo est la photo principale ; chaque variante peut montrer
// une photo de la galerie. Le serveur revérifie prix, stock et codes.

const inputClass = 'w-full bg-black/20 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white outline-none focus:border-primary';
const labelClass = 'block text-[10px] font-bold text-slate-500 uppercase mb-1';

export function ProductGalleryEditor({ images, variants, onChange }: {
    images: string[];
    variants: ProductVariantDraft[];
    onChange: (images: string[], variants: ProductVariantDraft[]) => void;
}) {
    useTranslation();
    const handleFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []).slice(0, MAX_PRODUCT_IMAGES - images.length);
        event.target.value = '';
        if (files.length === 0) return;
        Promise.all(files.map((file) => new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
        }))).then((loaded) => {
            const next = [...images, ...loaded.filter(Boolean)].slice(0, MAX_PRODUCT_IMAGES);
            onChange(next, variants);
        });
    };
    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500">
                    {trWeb('web_text.photos_du_produit_c24d54', 'Photos du produit (')}{images.length}/{MAX_PRODUCT_IMAGES})
                </label>
                {images.length < MAX_PRODUCT_IMAGES && (
                    <label className="cursor-pointer text-xs text-primary font-bold flex items-center gap-1 hover:bg-primary/10 px-2 py-1 rounded-lg">
                        <ImagePlus size={14} /> {trWeb('web_text.ajouter_87c57e', 'Ajouter')} <input type="file" className="hidden" accept="image/*" multiple onChange={handleFiles} />
                    </label>
                )}
            </div>
            {images.length === 0 ? (
                <label className="aspect-square rounded-2xl bg-white/5 border-2 border-dashed border-white/10 flex flex-col items-center justify-center gap-2 cursor-pointer">
                    <ImagePlus className="text-slate-600" size={32} />
                    <span className="text-xs text-slate-500 font-bold">{trWeb('web_text.ajouter_des_photos_87315c', 'Ajouter des photos')}</span>
                    <input type="file" className="hidden" accept="image/*" multiple onChange={handleFiles} />
                </label>
            ) : (
                <>
                    <div className="aspect-square rounded-2xl overflow-hidden bg-white/5 border border-white/10">
                        <img src={images[0]} className="w-full h-full object-cover" alt={trWeb('web_text.photo_principale_du_produit_bd7b18', 'Photo principale du produit')} />
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                        {images.map((image, index) => (
                            <div key={`${index}-${image.slice(0, 32)}`} className="relative aspect-square rounded-lg overflow-hidden bg-white/5 border border-white/10 group">
                                <img src={image} className="w-full h-full object-cover" alt={trWeb('web_text.photo_du_produit_536195', 'Photo {{v0}} du produit', { v0: (index + 1) })} />
                                {index === 0 && (
                                    <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                        Principale
                                    </span>
                                )}
                                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity">
                                    {index > 0 ? (
                                        <button
                                            type="button"
                                            title={trWeb('web_text.mettre_en_photo_principale_6b4082', 'Mettre en photo principale')}
                                            aria-label={trWeb('web_text.mettre_la_photo_en_photo_principale_9ae7c4', 'Mettre la photo {{v0}} en photo principale', { v0: (index + 1) })}
                                            onClick={() => {
                                                const next = makeGalleryImagePrimary(images, variants, index);
                                                onChange(next.images, next.variants);
                                            }}
                                            className="p-1.5 text-white hover:text-amber-300"
                                        >
                                            <Star size={14} />
                                        </button>
                                    ) : <span />}
                                    <button
                                        type="button"
                                        title={trWeb('web_text.retirer_cette_photo_b4d811', 'Retirer cette photo')}
                                        aria-label={trWeb('web_text.retirer_la_photo_08489a', 'Retirer la photo {{v0}}', { v0: (index + 1) })}
                                        onClick={() => {
                                            const next = removeGalleryImage(images, variants, index);
                                            onChange(next.images, next.variants);
                                        }}
                                        className="p-1.5 text-white hover:text-rose-300"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="text-[11px] leading-4 text-slate-500">
                        {trWeb('web_text.la_premiere_photo_est_la_photo_e0dc39', 'La première photo est la photo principale. Les autres forment la galerie visible dans la boutique en ligne.')} </p>
                </>
            )}
        </div>
    );
}

export function ProductVariantsEditor({ options, variants, images, parentSellingPrice, parentPurchasePrice, onChange }: {
    options: ProductOptionDraft[];
    variants: ProductVariantDraft[];
    images: string[];
    parentSellingPrice: number;
    parentPurchasePrice: number;
    onChange: (options: ProductOptionDraft[], variants: ProductVariantDraft[]) => void;
}) {
    useTranslation();
    const parsedOptions = optionsFromDrafts(options);
    const structured = parsedOptions.length > 0;
    const count = combinationCount(parsedOptions);
    const tooMany = count > MAX_PRODUCT_VARIANTS;

    const updateOption = (index: number, field: 'name' | 'valuesText', value: string) => {
        onChange(options.map((option, i) => (i === index ? { ...option, [field]: value } : option)), variants);
    };
    const removeOption = (index: number) => {
        // Les variantes redeviennent plates : elles gardent leur nom actuel.
        onChange(
            options.filter((_, i) => i !== index),
            variants.map((variant) => ({ ...variant, option_values: [] })),
        );
    };
    const generate = () => {
        const next = regenerateVariants(parsedOptions, variants, {
            selling_price: parentSellingPrice,
            purchase_price: parentPurchasePrice,
        });
        if (next) onChange(options, next);
    };
    const updateVariant = (index: number, field: keyof ProductVariantDraft, value: any) => {
        onChange(options, variants.map((variant, i) => (i === index ? { ...variant, [field]: value } : variant)));
    };
    const numberValue = (value: number | null | undefined) => (value == null ? '' : value);
    const parseNumber = (value: string) => (value === '' ? null : Number(value));

    return (
        <div className="space-y-4 pt-4 border-t border-white/10">
            <div className="flex justify-between items-center gap-3">
                <h3 className="text-sm font-black uppercase tracking-widest text-slate-400">{trWeb('web_text.variantes_de_produit_e72c30', 'Variantes de produit')}</h3>
                {options.length < MAX_PRODUCT_OPTIONS && (
                    <button
                        type="button"
                        onClick={() => onChange([...options, { name: '', valuesText: '' }], variants)}
                        className="text-xs text-primary font-bold flex items-center gap-1 hover:bg-primary/10 px-2 py-1 rounded-lg"
                    >
                        <Plus size={14} /> {trWeb('web_text.ajouter_une_option_taille_couleur_5cf077', 'Ajouter une option (taille, couleur…)')} </button>
                )}
            </div>
            <p className="text-xs leading-5 text-slate-500">
                {trWeb('web_text.declarez_jusqu_a_acf4cb', 'Déclarez jusqu\'à')} {MAX_PRODUCT_OPTIONS} {trWeb('web_text.options_par_exemple_taille_s_m_d401f8', 'options, par exemple Taille : S, M, L et Couleur : Rouge, Bleu. Chaque combinaison devient une variante avec son prix, son stock, son SKU et sa photo. Sans option, vous pouvez aussi ajouter des variantes simples avec un nom libre.')} </p>

            {options.map((option, index) => (
                <div key={index} className="flex gap-3 items-end bg-white/5 p-3 rounded-xl border border-white/10">
                    <div className="w-40">
                        <label className={labelClass}>Option</label>
                        <input
                            type="text"
                            value={option.name}
                            placeholder="Taille"
                            onChange={(event) => updateOption(index, 'name', event.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <div className="flex-1">
                        <label className={labelClass}>{trWeb('web_text.valeurs_separees_par_des_virgules_83e84c', 'Valeurs, séparées par des virgules')}</label>
                        <input
                            type="text"
                            value={option.valuesText}
                            placeholder="S, M, L"
                            onChange={(event) => updateOption(index, 'valuesText', event.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <button type="button" onClick={() => removeOption(index)} className="p-2 text-slate-500 hover:text-rose-400" aria-label={trWeb('web_text.retirer_cette_option_c7b61a', 'Retirer cette option')}>
                        <Trash2 size={18} />
                    </button>
                </div>
            ))}

            {structured && (
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        onClick={generate}
                        disabled={tooMany}
                        className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-40"
                    >
                        {trWeb('web_text.generer_les_753f5d', 'Générer les')} {count} variante{count > 1 ? 's' : ''}
                    </button>
                    {tooMany ? (
                        <p className="text-xs font-semibold text-rose-300">
                            {count} {trWeb('web_text.combinaisons_depassent_le_maximum_de_b14775', 'combinaisons dépassent le maximum de')} {MAX_PRODUCT_VARIANTS} {trWeb('web_text.variantes_reduisez_les_valeurs_044099', 'variantes : réduisez les valeurs.')} </p>
                    ) : (
                        <p className="text-xs text-slate-500">
                            {trWeb('web_text.les_prix_stocks_et_codes_deja_7e51cc', 'Les prix, stocks et codes déjà saisis sont conservés pour chaque combinaison connue.')} </p>
                    )}
                </div>
            )}

            {variants.length > 0 && (
                <div className="space-y-3">
                    <p className="text-xs text-slate-500">
                        {trWeb('web_text.stock_total_des_variantes_47f70b', 'Stock total des variantes :')} <span className="font-bold text-slate-300">{variantsTotalQuantity(variants)}</span>{trWeb('web_text.un_prix_laisse_vide_reprend_le_8d9efd', '. Un prix laissé vide reprend le prix du produit.')} </p>
                    {variants.map((variant, index) => (
                        <div key={variant.variant_id || `${variant.name}-${index}`} className={`bg-white/5 p-4 rounded-xl border border-white/10 space-y-3 ${variant.is_active === false ? 'opacity-60' : ''}`}>
                            <div className="flex flex-wrap gap-3 items-end">
                                <div className="flex-1 min-w-40">
                                    <label className={labelClass}>{structured ? trWeb('web_text.variante_f51a07', 'Variante') : 'Nom (ex : XL, Rouge)'}</label>
                                    <input
                                        type="text"
                                        value={variant.name}
                                        readOnly={structured}
                                        required={!structured}
                                        onChange={(event) => updateVariant(index, 'name', event.target.value)}
                                        className={`${inputClass} ${structured ? 'text-slate-300' : ''}`}
                                    />
                                </div>
                                <div className="w-24">
                                    <label className={labelClass}>{trWeb('web_text.stock_bcecf4', 'Stock')}</label>
                                    <input type="number" min="0" value={variant.quantity} onChange={(event) => updateVariant(index, 'quantity', Number(event.target.value))} className={inputClass} />
                                </div>
                                <div className="w-28">
                                    <label className={labelClass}>{trWeb('web_text.prix_de_vente_ccbfa9', 'Prix de vente')}</label>
                                    <input type="number" min="0" value={numberValue(variant.selling_price)} onChange={(event) => updateVariant(index, 'selling_price', parseNumber(event.target.value))} className={inputClass} />
                                </div>
                                <div className="w-28">
                                    <label className={labelClass}>{trWeb('web_text.prix_d_achat_16633b', 'Prix d\'achat')}</label>
                                    <input type="number" min="0" value={numberValue(variant.purchase_price)} onChange={(event) => updateVariant(index, 'purchase_price', parseNumber(event.target.value))} className={inputClass} />
                                </div>
                                {!structured && (
                                    <button
                                        type="button"
                                        onClick={() => onChange(options, variants.filter((_, i) => i !== index))}
                                        className="p-2 text-slate-500 hover:text-rose-400"
                                        aria-label={trWeb('web_text.retirer_la_variante_5eca25', 'Retirer la variante {{v0}}', { v0: (variant.name || index + 1) })}
                                    >
                                        <Trash2 size={18} />
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-3 items-end">
                                <div className="w-36">
                                    <label className={labelClass}>{trWeb('web_text.sku_d59192', 'SKU')}</label>
                                    <input type="text" value={variant.sku || ''} onChange={(event) => updateVariant(index, 'sku', event.target.value || null)} className={inputClass} />
                                </div>
                                <div className="w-28">
                                    <label className={labelClass}>{trWeb('web_text.prix_barre_95a1a6', 'Prix barré')}</label>
                                    <input type="number" min="0" value={numberValue(variant.compare_at_price)} onChange={(event) => updateVariant(index, 'compare_at_price', parseNumber(event.target.value))} className={inputClass} />
                                </div>
                                <div className="w-28">
                                    <label className={labelClass}>{trWeb('web_text.poids_kg_d1b9f8', 'Poids (kg)')}</label>
                                    <input type="number" min="0" step="0.001" value={numberValue(variant.weight_kg)} onChange={(event) => updateVariant(index, 'weight_kg', parseNumber(event.target.value))} className={inputClass} />
                                </div>
                                <div className="w-36">
                                    <label className={labelClass}>{trWeb('web_text.code_barres_a5ce85', 'Code-barres')}</label>
                                    <input type="text" value={variant.barcode || ''} onChange={(event) => updateVariant(index, 'barcode', event.target.value || null)} className={inputClass} />
                                </div>
                                {images.length > 0 && (
                                    <div className="w-44">
                                        <label className={labelClass}>{trWeb('web_text.photo_de_la_variante_263942', 'Photo de la variante')}</label>
                                        <select
                                            value={variant.image_index == null ? '' : String(variant.image_index)}
                                            onChange={(event) => updateVariant(index, 'image_index', event.target.value === '' ? null : Number(event.target.value))}
                                            className={inputClass}
                                        >
                                            <option value="">Photo principale</option>
                                            {images.map((_, imageIndex) => (
                                                <option key={imageIndex} value={imageIndex}>Photo {imageIndex + 1}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <label className="flex items-center gap-2 pb-2 text-xs font-semibold text-slate-300">
                                    <input
                                        type="checkbox"
                                        checked={variant.is_active !== false}
                                        onChange={(event) => updateVariant(index, 'is_active', event.target.checked)}
                                    />
                                    {trWeb('web_text.en_vente_b554af', 'En vente')} </label>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {!structured && (
                <button
                    type="button"
                    onClick={() => onChange(options, [...variants, {
                        name: '', option_values: [], quantity: 0,
                        selling_price: parentSellingPrice > 0 ? parentSellingPrice : null,
                        purchase_price: parentPurchasePrice > 0 ? parentPurchasePrice : null,
                        sku: null, barcode: null, image_index: null, is_active: true,
                    }])}
                    className="text-xs text-primary font-bold flex items-center gap-1 hover:bg-primary/10 px-2 py-1 rounded-lg"
                >
                    <Plus size={14} /> {trWeb('web_text.ajouter_une_variante_simple_dda35a', 'Ajouter une variante simple')} </button>
            )}
        </div>
    );
}
