'use client';

/* eslint-disable @next/next/no-img-element -- les images des produits et des médias sont déjà optimisées par Stockman. */
import React, { useEffect, useState } from 'react';
import { Check, Minus, Plus, Send, ShoppingBag, Trash2, X } from 'lucide-react';
import { formatAmount, type BillingOrderForm, type OrderForm, type StorefrontCommerce } from './useStorefrontCommerce';
import DenkmaDeliveryPicker, { useDenkmaDelivery } from './DenkmaDelivery';
import BoxtalDeliveryPicker, { useBoxtalDelivery } from './BoxtalDelivery';
import { OrderPaymentPanel, PaymentChoice, offeredPaymentMethod, paymentOptionsFor } from './OrderPayment';
import type { StorefrontProduct, StorefrontSite, StorefrontVariant } from './types';
import { ProductGallery, VariantPicker } from './VariantPicker';
import { cartKey, defaultVariant, hasVariants, priceRange, withVariant } from './variantSelection';
import {
    EMPTY_DESTINATION, MerchantDeliveryPicker, PromoCodeField, QuoteDiscountLines, useCheckoutQuote,
    type MerchantDestination,
} from './MerchantDelivery';
import { AbandonedConsent } from './marketing';
import { RatingSummary, cachedCustomer } from './CustomerAccount';
import { useModalDialog } from './dialog';
import { sf } from '../lib/i18nText';

export type CardStyle = 'minimal' | 'bordered' | 'portrait';

const UNIT_LABELS: Record<string, string> = { kg: 'kg', g: 'g', l: 'L', ml: 'mL', m: 'm' };

export function unitLabel(unit?: string | null) {
    const value = (unit || 'piece').trim();
    if (value.toLowerCase() === 'piece' || value.toLowerCase() === 'pièce') return sf('common.piece');
    return UNIT_LABELS[value.toLowerCase()] || value;
}

function initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('') || '·';
}

export function ProductImage({ product, className = '', sizes, eager = false }: {
    product: StorefrontProduct; className?: string; sizes?: string; eager?: boolean;
}) {
    if (product.image) {
        // Variantes WebP redimensionnées quand Stockman sert la photo ; sinon image telle quelle.
        return <img src={product.image} srcSet={product.image_srcset || undefined}
            sizes={product.image_srcset ? (sizes || '(min-width: 1024px) 25vw, 50vw') : undefined}
            alt={product.name} loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : undefined} decoding="async"
            className={`h-full w-full object-cover ${className}`} />;
    }
    // Sans photo, un monogramme tiré du nom du produit : aucune image inventée.
    return (
        <div aria-hidden="true" className="flex h-full w-full items-center justify-center bg-[var(--sf-surface)] text-2xl font-semibold text-[var(--sf-muted)] [font-family:var(--sf-font-heading)]">
            {initials(product.name)}
        </div>
    );
}

export function accentButtonClass(outline: boolean) {
    return `inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--sf-radius-pill)] [background:var(--sf-btn-bg,var(--sf-accent))] [color:var(--sf-btn-text,var(--sf-on-accent))] [border:var(--sf-btn-border,none)] px-6 text-sm font-semibold transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sf-focus,var(--sf-text))] disabled:cursor-not-allowed disabled:opacity-50 ${outline ? 'ring-1 ring-[var(--sf-text)]' : ''}`;
}

export function ProductCard({ product, cardStyle, currency, outline, showStockQuantity = true, onOpen, onAdd }: {
    product: StorefrontProduct;
    cardStyle: CardStyle;
    currency: string;
    outline: boolean;
    showStockQuantity?: boolean;
    onOpen: (product: StorefrontProduct) => void;
    onAdd: (product: StorefrontProduct) => void;
}) {
    const range = priceRange(product);
    const price = range && range.max > range.min
        ? sf('common.from_price', { price: formatAmount(range.min, currency) })
        : formatAmount(product.selling_price, currency);
    const unit = unitLabel(product.unit);
    const showUnit = unit !== sf('common.piece');
    const portrait = cardStyle === 'portrait';
    const bordered = cardStyle === 'bordered';
    return (
        <article className={`sf-card group flex h-full flex-col ${bordered ? 'rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-3' : ''}`}>
            <button type="button" onClick={() => onOpen(product)} className="text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--sf-focus,var(--sf-text))]" aria-label={sf('sections.see_named', { name: product.name })}>
                <div
                    className="relative overflow-hidden rounded-[var(--sf-radius)] bg-[var(--sf-surface)]"
                    style={{ aspectRatio: portrait ? '3 / 4' : 'var(--sf-card-ratio, 1 / 1)' }}
                >
                    <ProductImage product={product} className="transition duration-700 group-hover:scale-105" />
                    {product.is_demo ? (
                        <span className="absolute left-3 top-3 rounded-[var(--sf-radius-pill)] bg-[#F59E0B] px-3 py-1 text-xs font-bold text-[#451A03] shadow-sm">{sf('common.demonstration')}</span>
                    ) : !product.available && (
                        <span className="absolute left-3 top-3 rounded-[var(--sf-radius-pill)] bg-[var(--sf-bg)] px-3 py-1 text-xs font-semibold text-[var(--sf-text)] shadow-sm">{sf('common.unavailable')}</span>
                    )}
                    {showStockQuantity && product.available && product.quantity > 0 && product.quantity <= 3 && (
                        <span className="absolute left-3 top-3 rounded-[var(--sf-radius-pill)] bg-[var(--sf-secondary,var(--sf-accent))] px-2.5 py-1 text-[11px] font-semibold text-[var(--sf-on-secondary,var(--sf-on-accent))] shadow-sm">
                            {sf('product.only_left', { count: product.quantity })}
                        </span>
                    )}
                </div>
            </button>
            <div className={`flex flex-1 flex-col ${portrait ? 'pt-4 text-center' : 'pt-3'}`}>
                {product.category && !portrait && <p className="text-xs font-medium uppercase tracking-wide text-[var(--sf-muted)]">{product.category}</p>}
                <h3 className={`mt-1 text-[var(--sf-text)] [font-family:var(--sf-font-heading)] ${portrait ? 'text-base font-medium' : 'text-sm font-semibold'} line-clamp-2`}>{product.name}</h3>
                <p className={`mt-1 text-sm text-[var(--sf-text)] ${portrait ? '' : 'font-semibold'}`}>
                    {price}{showUnit && <span className="font-normal text-[var(--sf-muted)]"> / {unit}</span>}
                    {product.compare_at_price != null && product.compare_at_price > product.selling_price && (
                        <span className="ml-2 font-normal text-[var(--sf-muted)] line-through">{formatAmount(product.compare_at_price, currency)}</span>
                    )}
                </p>
                <RatingSummary product={product} />
                {bordered && (
                    <p className={`mt-1 text-xs font-medium ${product.available ? 'text-[var(--sf-muted)]' : 'text-[var(--sf-text)]'}`}>
                        {product.is_demo ? sf('product.demo_price') : product.available ? sf('common.available') : sf('common.out_of_stock')}
                    </p>
                )}
                <div className={`mt-auto pt-3 ${portrait ? 'flex justify-center' : ''}`}>
                    <button
                        type="button"
                        onClick={() => (hasVariants(product) ? onOpen(product) : onAdd(product))}
                        disabled={!product.available}
                        className={bordered ? `${accentButtonClass(outline)} w-full` : 'inline-flex min-h-11 items-center gap-2 rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] px-4 text-sm font-medium text-[var(--sf-text)] transition hover:border-[var(--sf-text)] disabled:cursor-not-allowed disabled:opacity-50'}
                        aria-label={hasVariants(product) ? sf('product.choose_variant', { name: product.name }) : sf('product.add_named_to_cart', { name: product.name })}
                    >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {product.is_demo ? sf('common.demo') : hasVariants(product) ? sf('product.choose') : sf('common.add')}
                    </button>
                </div>
            </div>
        </article>
    );
}

export function ProductDialog({ product, currency, outline, cartQuantities = {}, onClose, onAdd, share, related = [], onOpenRelated, reviews, templateSections }: {
    product: StorefrontProduct;
    currency: string;
    outline: boolean;
    // Quantités déjà au panier, par clé de ligne (produit ou produit::variante).
    cartQuantities?: Record<string, number>;
    onClose: () => void;
    onAdd: (product: StorefrontProduct, quantity: number, variant?: StorefrontVariant | null) => void;
    share?: React.ReactNode;
    // Produits de la même catégorie : un clic ouvre leur fiche à la place de celle-ci.
    related?: StorefrontProduct[];
    onOpenRelated?: (product: StorefrontProduct) => void;
    // Avis clients du produit, sous la description.
    reviews?: React.ReactNode;
    // Sections du gabarit produit du thème, sous la fiche ; absent : fiche habituelle.
    templateSections?: React.ReactNode;
}) {
    const dialogRef = useModalDialog<HTMLDivElement>(onClose);
    const [quantity, setQuantity] = useState(1);
    const [variant, setVariant] = useState<StorefrontVariant | null>(() => defaultVariant(product));
    const [galleryImage, setGalleryImage] = useState<string | null>(null);
    const unit = unitLabel(product.unit);
    const selected = variant ? withVariant(product, variant) : product;
    const shownImage = galleryImage || selected.image || product.image || null;
    // Le stock publié borne la quantité, en tenant compte de ce qui est déjà au panier.
    const inCart = cartQuantities[cartKey(selected)] || 0;
    const remaining = Math.max(0, Math.floor(selected.quantity) - inCart);
    const canAdd = selected.available && remaining > 0 && (!hasVariants(product) || Boolean(variant));
    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
            <div className="sf-overlay absolute inset-0 bg-[var(--sf-overlay)]" onClick={onClose} aria-hidden="true" />
            <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="sf-product-title" className="sf-sheet relative grid max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-[var(--sf-radius-lg)] bg-[var(--sf-bg)] text-[var(--sf-text)] shadow-2xl sm:grid-cols-2 sm:rounded-[var(--sf-radius-lg)]">
                {/* Un seul bouton de fermeture : sur la photo au téléphone, en haut à droite sur ordinateur. */}
                <button type="button" onClick={onClose} aria-label={sf('common.close')} className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--sf-bg)] text-[var(--sf-text)] shadow-md hover:bg-[var(--sf-surface)]">
                    <X className="h-5 w-5" aria-hidden="true" />
                </button>
                <div className="relative aspect-square overflow-hidden bg-[var(--sf-surface)] sm:aspect-auto sm:min-h-[460px]">
                    <ProductImage product={{ ...product, image: shownImage, image_srcset: shownImage === product.image ? product.image_srcset : undefined }} sizes="(min-width: 640px) 50vw, 100vw" eager />
                </div>
                <div className="flex flex-col p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-8 sm:pt-16">
                    {product.category && <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--sf-muted)]">{product.category}</p>}
                    <h2 id="sf-product-title" className="mt-2 text-2xl font-semibold leading-tight [font-family:var(--sf-font-heading)] sm:text-3xl">{product.name}</h2>
                    <p className="mt-3 text-xl font-semibold">
                        {formatAmount(selected.selling_price, currency)}
                        {selected.compare_at_price != null && selected.compare_at_price > selected.selling_price && (
                            <span className="ml-2 text-base font-normal text-[var(--sf-muted)] line-through">{formatAmount(selected.compare_at_price, currency)}</span>
                        )}
                        {unit !== sf('common.piece') && <span className="text-base font-normal text-[var(--sf-muted)]"> / {unit}</span>}
                    </p>
                    <p className="mt-3 inline-flex items-center gap-2 text-sm text-[var(--sf-muted)]">
                        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${selected.available ? 'bg-[#16A34A]' : 'bg-[var(--sf-muted)]'}`} />
                        {selected.available
                            ? variant ? sf('product.available_in_variant', { variant: variant.name }) : sf('common.available')
                            : variant ? sf('product.variant_out_of_stock', { variant: variant.name }) : sf('product.cannot_order')}
                    </p>
                    <VariantPicker
                        product={product}
                        variant={variant}
                        onChange={(next) => { setVariant(next); setGalleryImage(null); setQuantity(1); }}
                    />
                    <ProductGallery product={product} image={shownImage} onSelect={setGalleryImage} />
                    {product.description && <p className="mt-5 whitespace-pre-line text-sm leading-7 text-[var(--sf-text)]">{product.description}</p>}
                    {share && <div className="mt-5">{share}</div>}
                    {reviews}
                    {related.length > 0 && onOpenRelated && (
                        <div className="mt-8">
                            <h3 className="text-sm font-semibold [font-family:var(--sf-font-heading)]">{sf('product.same_category')}</h3>
                            <ul className="mt-3 grid grid-cols-2 gap-3">
                                {related.map((item) => (
                                    <li key={item.product_id}>
                                        <button type="button" onClick={() => onOpenRelated(item)} className="flex w-full items-center gap-3 rounded-[var(--sf-radius)] border border-[var(--sf-border)] p-2 text-left transition hover:border-[var(--sf-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sf-focus,var(--sf-text))]" aria-label={sf('sections.see_named', { name: item.name })}>
                                            <span className="h-12 w-12 shrink-0 overflow-hidden rounded-[var(--sf-radius)] bg-[var(--sf-surface)]"><ProductImage product={item} /></span>
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-medium">{item.name}</span>
                                                <span className="block text-sm text-[var(--sf-muted)]">{item.available ? formatAmount(item.selling_price, currency) : sf('common.unavailable')}</span>
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    <div className="mt-auto flex items-center gap-3 pt-8">
                        {canAdd && (
                            <div className="inline-flex h-12 shrink-0 items-center rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)]" role="group" aria-label={sf('common.quantity')}>
                                <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label={sf('product.decrease_quantity')} className="inline-flex h-12 w-11 items-center justify-center disabled:opacity-40"><Minus className="h-4 w-4" aria-hidden="true" /></button>
                                <span className="min-w-8 text-center text-sm font-semibold" aria-live="polite">{quantity}</span>
                                <button type="button" onClick={() => setQuantity((value) => Math.min(remaining, value + 1))} disabled={quantity >= remaining} aria-label={sf('product.increase_quantity')} className="inline-flex h-12 w-11 items-center justify-center disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden="true" /></button>
                            </div>
                        )}
                        <button type="button" onClick={() => onAdd(product, Math.min(quantity, remaining), variant)} disabled={!canAdd} className={`${accentButtonClass(outline)} min-h-12 flex-1`}>
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            {product.is_demo ? sf('product.demo_not_orderable') : selected.available && remaining === 0 ? sf('product.max_quantity_in_cart') : sf('product.add_to_cart')}
                        </button>
                    </div>
                </div>
                {templateSections && (
                    <div className="border-t border-[var(--sf-border)] sm:col-span-2">
                        {templateSections}
                    </div>
                )}
            </div>
        </div>
    );
}

// Confirmation d'ajout : en bas de l'écran sur téléphone, en haut à droite sur ordinateur.
export function CartToast({ product, currency, count, outline, onOpenCart, onClose }: {
    product: StorefrontProduct;
    currency: string;
    count: number;
    outline: boolean;
    onOpenCart: () => void;
    onClose: () => void;
}) {
    return (
        <div className="sf-pop fixed inset-x-3 bottom-3 z-[45] mx-auto max-w-md rounded-[var(--sf-radius-lg)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-[var(--sf-text)] shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-6 sm:top-24 sm:w-96 sm:pb-4">
            <div className="flex items-center justify-between gap-3">
                <p className="inline-flex items-center gap-2 text-sm font-semibold">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--sf-accent)] text-[var(--sf-on-accent)]"><Check className="h-3.5 w-3.5" aria-hidden="true" /></span>
                    {sf('cart.added_to_cart')}
                </p>
                <button type="button" onClick={onClose} aria-label={sf('cart.close_confirmation')} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--sf-muted)] hover:bg-[var(--sf-surface)]"><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <div className="mt-3 flex items-center gap-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[var(--sf-radius)] bg-[var(--sf-surface)]"><ProductImage product={product} /></div>
                <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{product.name}{product.variant_name ? ` — ${product.variant_name}` : ''}</p>
                    <p className="text-sm text-[var(--sf-muted)]">{formatAmount(product.selling_price, currency)}</p>
                </div>
            </div>
            <button type="button" onClick={onOpenCart} className={`${accentButtonClass(outline)} mt-4 w-full`}>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                {sf('cart.view_cart', { count })}
            </button>
        </div>
    );
}

const EMPTY_ORDER: BillingOrderForm = { name: '', phone: '', email: '', address: '', notes: '', company: '', billingAddress: '', legalId: '' };
const fieldClass = 'w-full rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-4 py-3 text-sm text-[var(--sf-text)] outline-none placeholder:text-[var(--sf-muted)] focus:border-[var(--sf-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sf-focus,var(--sf-text))]';

export function CartDrawer({ commerce, site, preview, outline, onClose }: {
    commerce: StorefrontCommerce;
    site: StorefrontSite;
    preview: boolean;
    outline: boolean;
    onClose: () => void;
}) {
    const [form, setForm] = useState<BillingOrderForm>(EMPTY_ORDER);
    const dialogRef = useModalDialog<HTMLElement>(onClose);
    // Client connecté : ses coordonnées et son adresse par défaut préremplissent la commande.
    useEffect(() => {
        const customer = cachedCustomer(site.slug);
        if (!customer) return;
        const address = customer.addresses.find((item) => item.is_default) || customer.addresses[0];
        setForm((current) => ({
            name: current.name || customer.name || address?.name || '',
            phone: current.phone || customer.phone || address?.phone || '',
            email: current.email || customer.email || '',
            address: current.address || [address?.street, address?.postal_code, address?.city].filter(Boolean).join(', '),
            notes: current.notes,
            company: current.company,
            billingAddress: current.billingAddress,
            legalId: current.legalId,
        }));
    }, [site.slug]);
    const currency = site.currency || 'XOF';
    const denkma = useDenkmaDelivery(site.slug, Boolean(site.denkma_delivery), preview, commerce.cartWeightKg);
    const boxtal = useBoxtalDelivery(site.slug, Boolean(site.boxtal_delivery), preview, commerce.total, commerce.cartWeightKg);
    // Denkma et Boxtal peuvent coexister : le client choisit son mode de livraison. Le paiement
    // à la livraison est retiré quand personne ne peut encaisser à la réception : Denkma et
    // point relais Boxtal ; il reste possible à domicile si le commerçant l'a activé.
    const merchantAvailable = Boolean(site.merchant_delivery?.enabled);
    const [chosenProvider, setChosenProvider] = useState<'denkma' | 'boxtal' | 'merchant' | null>(null);
    const availableProviders = [
        ...(denkma.available ? ['denkma' as const] : []),
        ...(boxtal.available ? ['boxtal' as const] : []),
        ...(merchantAvailable ? ['merchant' as const] : []),
    ];
    const provider = chosenProvider && availableProviders.includes(chosenProvider)
        ? chosenProvider
        : availableProviders[0] || null;
    const [destination, setDestination] = useState<MerchantDestination>(EMPTY_DESTINATION);
    const [merchantOptionId, setMerchantOptionId] = useState<string | null>(null);
    const [promoCode, setPromoCode] = useState<string | null>(null);
    const externalFee = provider === 'denkma' ? (denkma.choice ? denkma.fee : 0) : provider === 'boxtal' ? (boxtal.selected ? boxtal.fee : 0) : 0;
    const quoteState = useCheckoutQuote({
        slug: site.slug, preview,
        enabled: merchantAvailable || Boolean(site.promotions),
        items: commerce.lines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity })),
        destination,
        deliveryOptionId: provider === 'merchant' ? merchantOptionId : null,
        externalDeliveryFee: externalFee,
        promoCode, email: form.email, phone: form.phone,
    });
    const quote = quoteState.quote;
    const merchantOption = quote?.delivery_option || quote?.shipping.options.find((option) => option.id === merchantOptionId) || null;
    // Aucun frais tant que le panier est vide ou qu'aucun mode n'est choisi.
    const deliveryFee = commerce.lines.length === 0 ? 0
        : provider === 'merchant' ? (merchantOption ? merchantOption.fee : 0)
        : externalFee;
    const shippingDiscount = quote ? quote.shipping_discount_cents / 100 : 0;
    const amountDue = quote && (provider === 'merchant' || promoCode || quote.discounts.length > 0)
        ? quote.amount_due
        : commerce.total + deliveryFee;
    const paymentOptions = paymentOptionsFor(site.payment, provider === 'denkma' || (provider === 'boxtal' && boxtal.selected?.mode === 'relay'));
    const [chosenPayment, setPaymentMethod] = useState<string | null>(null);
    const paymentMethod = offeredPaymentMethod(paymentOptions, chosenPayment);
    // Avec Denkma, le lieu de livraison et un téléphone joignable par le livreur sont indispensables.
    // Avec Boxtal, l'offre, l'adresse structurée complète et le point relais choisi sont exigés.
    const deliveryReady = provider === 'denkma'
        ? Boolean(denkma.choice && form.phone.trim())
        : provider === 'boxtal'
            ? boxtal.ready
            : provider === 'merchant'
                ? Boolean(merchantOption && (merchantOption.kind === 'pickup' || destination.address.trim() || form.address.trim()))
                : true;
    const canSubmit = !preview && !commerce.order.submitting && form.name.trim() && (form.phone.trim() || form.email.trim()) && (!site.terms_published || form.termsAccepted) && commerce.lines.length > 0 && !denkma.loading && !boxtal.loading && deliveryReady;
    const update = (key: keyof OrderForm) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));

    return (
        <div className="fixed inset-0 z-50 flex justify-end">
            <div className="sf-overlay absolute inset-0 bg-[var(--sf-overlay)]" onClick={onClose} aria-hidden="true" />
            <aside ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="sf-cart-title" className="sf-drawer relative flex h-full w-full max-w-md flex-col bg-[var(--sf-bg)] text-[var(--sf-text)] shadow-2xl">
                <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-6 py-5">
                    <h2 id="sf-cart-title" className="text-lg font-semibold [font-family:var(--sf-font-heading)]">{sf('cart.your_cart')}</h2>
                    <button type="button" onClick={onClose} aria-label={sf('cart.close_cart')} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--sf-muted)] hover:bg-[var(--sf-surface)]">
                        <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {commerce.order.success && <p role="status" className="mb-5 rounded-[var(--sf-radius)] bg-[var(--sf-accent-soft)] p-4 text-sm font-medium">{commerce.order.success}</p>}
                    {commerce.placedOrder.placed && (
                        <div className="mb-5"><OrderPaymentPanel state={commerce.placedOrder} options={site.payment} variant="theme" format={formatAmount} preview={preview} onRestoreCart={commerce.restoreCart} /></div>
                    )}
                    {commerce.lines.length === 0 ? (
                        commerce.placedOrder.placed ? null :
                        <p className="text-sm text-[var(--sf-muted)]">{sf('cart.empty')}</p>
                    ) : (
                        <ul className="space-y-4">
                            {commerce.lines.map((line) => (
                                <li key={line.key} className="flex gap-4">
                                    <div className="h-20 w-20 shrink-0 overflow-hidden rounded-[var(--sf-radius)] bg-[var(--sf-surface)]"><ProductImage product={line.product} /></div>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-semibold">{line.product.name}</p>
                                        {line.product.variant_name && <p className="text-sm text-[var(--sf-muted)]">{line.product.variant_name}</p>}
                                        <p className="text-sm text-[var(--sf-muted)]">{formatAmount(line.product.selling_price, currency)}</p>
                                        <div className="mt-2 flex items-center gap-2">
                                            <button type="button" onClick={() => commerce.updateQuantity(line.key, line.quantity - 1)} aria-label={sf('cart.remove_one', { name: line.product.name })} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--sf-border)]"><Minus className="h-4 w-4" aria-hidden="true" /></button>
                                            <span className="min-w-8 text-center text-sm font-semibold" aria-live="polite">{line.quantity}</span>
                                            <button type="button" onClick={() => commerce.updateQuantity(line.key, line.quantity + 1)} disabled={line.quantity >= line.product.quantity} aria-label={sf('cart.add_one', { name: line.product.name })} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--sf-border)] disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden="true" /></button>
                                            <button type="button" onClick={() => commerce.updateQuantity(line.key, 0)} aria-label={sf('cart.remove_named', { name: line.product.name })} className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--sf-muted)] hover:bg-[var(--sf-surface)]"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {commerce.lines.length > 0 && (
                        <button type="button" onClick={commerce.clearCart} className="mt-4 text-sm font-semibold text-[var(--sf-muted)] underline underline-offset-4">{sf('cart.clear')}</button>
                    )}
                    {commerce.lines.length > 0 && (
                        <form className="mt-6 space-y-3 border-t border-[var(--sf-border)] pt-6" onSubmit={(event) => { event.preventDefault(); const boxtalChoice = provider === 'boxtal' ? boxtal.payload() : null; void commerce.submitOrder(form, provider === 'denkma' && denkma.choice ? { destination_session_id: denkma.choice.sessionId } : boxtalChoice ? { boxtal: boxtalChoice } : provider === 'merchant' && merchantOptionId ? { merchant: { option_id: merchantOptionId, destination: { ...destination, address: destination.address || form.address } } } : null, paymentMethod, promoCode).then((ok) => { if (ok) { setForm(EMPTY_ORDER); denkma.reset(); boxtal.reset(); setPromoCode(null); setMerchantOptionId(null); } }); }}>
                            {(provider || (quote && quote.discounts.length > 0)) && (
                                <>
                                    <div className="flex items-baseline justify-between text-sm text-[var(--sf-muted)]"><span>{sf('cart.items')}</span><span>{formatAmount(commerce.total, currency)}</span></div>
                                    <QuoteDiscountLines variant="theme" quote={quote} format={(amount) => formatAmount(amount, currency)} />
                                    {provider && <div className="flex items-baseline justify-between text-sm text-[var(--sf-muted)]"><span>{provider === 'boxtal' ? sf('checkout.boxtal_delivery') : provider === 'merchant' ? (merchantOption?.name || sf('common.delivery')) : sf('layout.denkma_delivery')}</span><span>{deliveryFee - shippingDiscount <= 0 ? sf('common.free_delivery') : formatAmount(deliveryFee - shippingDiscount, currency)}</span></div>}
                                </>
                            )}
                            <div className="flex items-baseline justify-between">
                                <span className="text-sm text-[var(--sf-muted)]">{sf('common.total')}</span>
                                <span className="text-xl font-semibold">{formatAmount(amountDue, currency)}</span>
                            </div>
                            <label className="block text-sm font-medium" htmlFor="sf-order-name">{provider === 'boxtal' ? sf('checkout.first_last_name') : sf('checkout.full_name')} <span aria-hidden="true">*</span></label>
                            <input id="sf-order-name" required value={form.name} onChange={update('name')} autoComplete="name" className={fieldClass} />
                            <label className="block text-sm font-medium" htmlFor="sf-order-phone">{provider === 'denkma' ? sf('checkout.phone_for_courier') : provider === 'boxtal' ? sf('checkout.phone_for_delivery') : sf('common.phone')}{(provider === 'denkma' || provider === 'boxtal') && <> <span aria-hidden="true">*</span></>}</label>
                            <input id="sf-order-phone" type="tel" required={provider === 'denkma' || provider === 'boxtal'} value={form.phone} onChange={update('phone')} autoComplete="tel" className={fieldClass} />
                            <label className="block text-sm font-medium" htmlFor="sf-order-email">{provider === 'boxtal' ? sf('checkout.email_for_tracking') : sf('common.email')}{provider === 'boxtal' && <> <span aria-hidden="true">*</span></>}</label>
                            <input id="sf-order-email" type="email" required={provider === 'boxtal'} value={form.email} onChange={update('email')} autoComplete="email" className={fieldClass} />
                            {site.promotions && (
                                <PromoCodeField
                                    variant="theme"
                                    appliedCode={promoCode}
                                    onApply={setPromoCode}
                                    error={promoCode ? quoteState.error : null}
                                    automaticTitles={(site.promotions.automatic || []).map((promo) => promo.title)}
                                />
                            )}
                            {denkma.available || denkma.loading || boxtal.available || boxtal.loading || merchantAvailable ? (
                                <div className="space-y-3">
                                    {availableProviders.length > 1 && (
                                        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={sf('checkout.delivery_method')}>
                                            {availableProviders.map((value) => (
                                                <button key={value} type="button" role="radio" aria-checked={provider === value} onClick={() => setChosenProvider(value)} className={`min-h-11 rounded-[var(--sf-radius)] border px-4 text-sm font-semibold ${provider === value ? 'border-[var(--sf-accent)] ring-1 ring-[var(--sf-accent)]' : 'border-[var(--sf-border)]'}`}>{value === 'denkma' ? sf('layout.denkma_delivery') : value === 'boxtal' ? sf('checkout.boxtal_delivery') : sf('checkout.shop_delivery')}</button>
                                            ))}
                                        </div>
                                    )}
                                    {provider === 'boxtal' ? (
                                        <BoxtalDeliveryPicker delivery={boxtal} variant="theme" format={(amount) => formatAmount(amount, currency)} itemsTotal={commerce.total} contact={{ name: form.name, phone: form.phone, email: form.email }} />
                                    ) : provider === 'merchant' ? (
                                        <MerchantDeliveryPicker
                                            variant="theme"
                                            destination={destination}
                                            onDestination={setDestination}
                                            options={quote?.shipping.options || []}
                                            selectedId={merchantOptionId}
                                            onSelect={setMerchantOptionId}
                                            loading={quoteState.loading}
                                            format={(amount) => formatAmount(amount, currency)}
                                        />
                                    ) : (
                                        <DenkmaDeliveryPicker delivery={denkma} variant="theme" format={(amount) => formatAmount(amount, currency)} />
                                    )}
                                    {provider === 'merchant' && quoteState.error && !promoCode && (
                                        <p role="alert" className="text-sm font-medium">{quoteState.error}</p>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <label className="block text-sm font-medium" htmlFor="sf-order-address">{sf('checkout.delivery_address')}</label>
                                    <textarea id="sf-order-address" rows={2} value={form.address} onChange={update('address')} autoComplete="street-address" className={`${fieldClass} resize-none`} />
                                </>
                            )}
                            <AbandonedConsent slug={site.slug} enabled={Boolean(site.marketing?.abandoned_capture) && !preview}
                                items={commerce.lines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity }))}
                                name={form.name} email={form.email} phone={form.phone} variant="theme" />
                            <details>
                                <summary className="cursor-pointer text-sm font-medium">{sf('checkout.invoice_for_company')}</summary>
                                <div className="mt-2 space-y-2">
                                    <input value={form.company} onChange={update('company' as keyof OrderForm)} placeholder={sf('checkout.company_name')} autoComplete="organization" className={fieldClass} />
                                    <textarea rows={2} value={form.billingAddress} onChange={update('billingAddress' as keyof OrderForm)} placeholder={sf('checkout.billing_address')} className={`${fieldClass} resize-none`} />
                                    <input value={form.legalId} onChange={update('legalId' as keyof OrderForm)} placeholder={sf('checkout.legal_id')} className={fieldClass} />
                                </div>
                            </details>
                            <label className="block text-sm font-medium" htmlFor="sf-order-notes">{sf('checkout.note_for_shop')}</label>
                            <textarea id="sf-order-notes" rows={2} value={form.notes} onChange={update('notes')} className={`${fieldClass} resize-none`} />
                            {paymentOptions && <PaymentChoice options={paymentOptions} value={paymentMethod} onChange={setPaymentMethod} variant="theme" />}
                            {site.payment_instructions && (
                                <div className="rounded-[var(--sf-radius)] bg-[var(--sf-surface)] p-4 text-sm leading-6"><p className="font-semibold">{site.payment ? sf('checkout.payment_info') : sf('common.payment')}</p><p className="mt-1 whitespace-pre-line text-[var(--sf-muted)]">{site.payment_instructions}</p></div>
                            )}
                            {site.delivery_info && (
                                <div className="rounded-[var(--sf-radius)] bg-[var(--sf-surface)] p-4 text-sm leading-6"><p className="font-semibold">{sf('common.delivery')}</p><p className="mt-1 whitespace-pre-line text-[var(--sf-muted)]">{site.delivery_info}</p></div>
                            )}
                            {provider === 'denkma' && (
                                <label className="flex items-start gap-3 text-sm leading-6">
                                    <input type="checkbox" checked={Boolean(form.whatsappTrackingConsent)}
                                        onChange={(event) => setForm((current) => ({ ...current, whatsappTrackingConsent: event.target.checked }))}
                                        className="mt-1 h-4 w-4 shrink-0" />
                                    <span>{sf('checkout.whatsapp_consent')}</span>
                                </label>
                            )}
                            {site.terms_published && (
                                <label className="flex items-start gap-3 text-sm leading-6">
                                    <input type="checkbox" required checked={Boolean(form.termsAccepted)}
                                        onChange={(event) => setForm((current) => ({ ...current, termsAccepted: event.target.checked }))}
                                        className="mt-1 h-4 w-4 shrink-0" />
                                    <span>{sf('checkout.accept_terms')}</span>
                                </label>
                            )}
                            {commerce.order.error && <p role="alert" className="rounded-[var(--sf-radius)] border border-[var(--sf-text)] p-3 text-sm font-medium">{commerce.order.error}</p>}
                            <button type="submit" disabled={!canSubmit} className={`${accentButtonClass(outline)} w-full`}>
                                <Send className="h-4 w-4" aria-hidden="true" />
                                {preview ? sf('checkout.orders_disabled_preview') : commerce.order.submitting ? sf('checkout.sending') : paymentMethod && paymentMethod !== 'on_delivery' && site.payment ? sf('checkout.order_and_pay') : sf('checkout.send_order')}
                            </button>
                        </form>
                    )}
                </div>
            </aside>
        </div>
    );
}
