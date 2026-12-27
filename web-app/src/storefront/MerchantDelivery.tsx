'use client';

// Livraison générique du commerçant et promotions, partagées par Stockman Basic
// et les modèles à sections. Le serveur devis tout : modes proposés pour la
// destination, prix, franco restant, remises et total. La vitrine affiche le
// devis, la commande le recalcule ; un mode non proposé est refusé côté serveur.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sf } from '../lib/i18nText';

export type MerchantDestination = {
    country: string;
    region: string;
    city: string;
    postal_code: string;
    address: string;
};

export const EMPTY_DESTINATION: MerchantDestination = {
    country: '', region: '', city: '', postal_code: '', address: '',
};

export type ShippingOption = {
    id: string;
    provider: 'merchant';
    kind: 'shipping' | 'local' | 'pickup';
    name: string;
    zone_name?: string | null;
    estimate?: string | null;
    detail?: string | null;
    fee_cents: number;
    fee: number;
    free: boolean;
    free_over?: number | null;
    remaining_for_free?: number | null;
};

export type AppliedDiscount = {
    promotion_id?: string | null;
    title?: string | null;
    code?: string | null;
    automatic?: boolean;
    kind?: string | null;
    target: 'items' | 'shipping';
    amount_cents: number;
    amount: number;
};

export type CheckoutQuote = {
    currency: string;
    subtotal_cents: number;
    subtotal: number;
    weight_kg?: number | null;
    shipping: { enabled: boolean; options: ShippingOption[] };
    delivery_option?: ShippingOption | null;
    delivery_fee_cents: number;
    discounts: AppliedDiscount[];
    discount_cents: number;
    shipping_discount_cents: number;
    amount_due_cents: number;
    amount_due: number;
};

export type QuoteItem = { product_id: string; variant_id?: string | null; quantity: number };

export function useCheckoutQuote(args: {
    slug: string;
    preview: boolean;
    enabled: boolean;
    items: QuoteItem[];
    destination: MerchantDestination;
    deliveryOptionId: string | null;
    externalDeliveryFee: number;
    promoCode: string | null;
    email: string;
    phone: string;
}) {
    const [quote, setQuote] = useState<CheckoutQuote | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const requestRef = useRef(0);
    const body = useMemo(() => ({
        items: args.items,
        destination: args.destination,
        delivery_option_id: args.deliveryOptionId,
        external_delivery_fee: args.deliveryOptionId ? null : args.externalDeliveryFee,
        promo_code: args.promoCode,
        customer_email: args.email.trim() || null,
        customer_phone: args.phone.trim() || null,
    }), [args.items, args.destination, args.deliveryOptionId, args.externalDeliveryFee, args.promoCode, args.email, args.phone]);
    const bodyKey = JSON.stringify(body);

    useEffect(() => {
        if (!args.enabled || args.preview || !args.slug || args.items.length === 0) {
            setQuote(null);
            setError(null);
            setLoading(false);
            return;
        }
        const requestId = ++requestRef.current;
        setLoading(true);
        const timer = setTimeout(() => {
            fetch(`/api/public/ecommerce/${args.slug}/checkout/quote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: bodyKey,
            })
                .then(async (response) => {
                    const data = await response.json().catch(() => null);
                    if (requestRef.current !== requestId) return;
                    if (!response.ok) {
                        setQuote(null);
                        setError(typeof data?.detail === 'string' ? data.detail : sf('delivery.quote_unavailable'));
                        return;
                    }
                    setQuote(data as CheckoutQuote);
                    setError(null);
                })
                .catch(() => {
                    if (requestRef.current !== requestId) return;
                    setQuote(null);
                    setError(sf('delivery.quote_unavailable_check'));
                })
                .finally(() => {
                    if (requestRef.current === requestId) setLoading(false);
                });
        }, 350);
        return () => clearTimeout(timer);
        // bodyKey porte tout le corps du devis.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [args.enabled, args.preview, args.slug, args.items.length, bodyKey]);

    return { quote, loading, error };
}

const fieldClass = {
    basic: 'w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500',
    theme: 'w-full rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-4 py-3 text-sm outline-none focus:border-[var(--sf-accent)]',
};
const mutedClass = { basic: 'text-slate-500', theme: 'text-[var(--sf-muted)]' };
const boxClass = {
    basic: 'rounded-xl border border-slate-200 bg-slate-50 p-4',
    theme: 'rounded-[var(--sf-radius)] bg-[var(--sf-surface)] p-4',
};

export function MerchantDeliveryPicker({ variant, destination, onDestination, options, selectedId, onSelect, loading, format }: {
    variant: 'basic' | 'theme';
    destination: MerchantDestination;
    onDestination: (next: MerchantDestination) => void;
    options: ShippingOption[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    loading: boolean;
    format: (amount: number) => string;
}) {
    const update = (key: keyof MerchantDestination) => (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => onDestination({ ...destination, [key]: event.target.value });
    const selected = options.find((option) => option.id === selectedId) || null;
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
                <input value={destination.city} onChange={update('city')} placeholder={sf('common.city')} autoComplete="address-level2" aria-label={sf('delivery.delivery_city')} className={fieldClass[variant]} />
                <input value={destination.postal_code} onChange={update('postal_code')} placeholder={sf('common.postal_code')} autoComplete="postal-code" aria-label={sf('common.postal_code')} className={fieldClass[variant]} />
                <input value={destination.region} onChange={update('region')} placeholder={sf('delivery.region_if_requested')} autoComplete="address-level1" aria-label={sf('delivery.region')} className={fieldClass[variant]} />
                <input value={destination.country} onChange={(event) => onDestination({ ...destination, country: event.target.value.toUpperCase().slice(0, 2) })} placeholder={sf('account.country_code_fr_sn')} autoComplete="country" aria-label={sf('delivery.country_code')} className={fieldClass[variant]} />
            </div>
            {loading && <p className={`text-sm ${mutedClass[variant]}`}>{sf('delivery.calculating_methods')}</p>}
            {!loading && options.length === 0 && (
                <p className={`text-sm ${mutedClass[variant]}`}>
                    {sf('delivery.enter_city_postal_country')}
                </p>
            )}
            <div className="space-y-2" role="radiogroup" aria-label={sf('checkout.delivery_method')}>
                {options.map((option) => (
                    <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={selectedId === option.id}
                        onClick={() => onSelect(option.id)}
                        className={`flex w-full items-baseline justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm ${variant === 'basic'
                            ? selectedId === option.id ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-slate-200'
                            : selectedId === option.id ? 'border-[var(--sf-accent)] ring-1 ring-[var(--sf-accent)]' : 'border-[var(--sf-border)]'}`}
                    >
                        <span>
                            <span className="font-semibold">{option.name}</span>
                            {option.zone_name && <span className={`block text-xs ${mutedClass[variant]}`}>{option.zone_name}</span>}
                            {option.estimate && <span className={`block text-xs ${mutedClass[variant]}`}>{option.estimate}</span>}
                            {option.detail && <span className={`block text-xs ${mutedClass[variant]}`}>{option.detail}</span>}
                            {option.remaining_for_free != null && option.remaining_for_free > 0 && (
                                <span className="block text-xs font-medium">
                                    {sf('delivery.more_for_free_delivery', { amount: format(option.remaining_for_free) })}
                                </span>
                            )}
                        </span>
                        <span className="font-semibold">{option.fee === 0 ? sf('common.free_delivery') : format(option.fee)}</span>
                    </button>
                ))}
            </div>
            {selected && selected.kind !== 'pickup' && (
                <textarea
                    value={destination.address}
                    onChange={update('address')}
                    placeholder={sf('delivery.full_delivery_address')}
                    rows={2}
                    autoComplete="street-address"
                    aria-label={sf('delivery.full_delivery_address')}
                    className={`${fieldClass[variant]} resize-none`}
                />
            )}
        </div>
    );
}

export function PromoCodeField({ variant, appliedCode, onApply, error, automaticTitles }: {
    variant: 'basic' | 'theme';
    appliedCode: string | null;
    onApply: (code: string | null) => void;
    error: string | null;
    automaticTitles: string[];
}) {
    const [draft, setDraft] = useState('');
    return (
        <div className="space-y-2">
            {automaticTitles.length > 0 && (
                <div className={`${boxClass[variant]} text-sm`}>
                    <p className="font-semibold">{sf('delivery.current_promotions')}</p>
                    <ul className={`mt-1 list-disc pl-5 ${mutedClass[variant]}`}>
                        {automaticTitles.map((title) => <li key={title}>{title}</li>)}
                    </ul>
                </div>
            )}
            <div className="flex gap-2">
                <input
                    value={appliedCode ?? draft}
                    onChange={(event) => { setDraft(event.target.value.toUpperCase()); if (appliedCode) onApply(null); }}
                    placeholder={sf('delivery.promo_code')}
                    aria-label={sf('delivery.promo_code')}
                    className={fieldClass[variant]}
                />
                <button
                    type="button"
                    disabled={!draft.trim() && !appliedCode}
                    onClick={() => onApply(appliedCode ? null : draft.trim().toUpperCase() || null)}
                    className={`shrink-0 rounded-xl border px-4 text-sm font-semibold disabled:opacity-40 ${variant === 'basic' ? 'border-slate-200' : 'border-[var(--sf-border)]'}`}
                >
                    {appliedCode ? sf('common.remove') : sf('common.apply')}
                </button>
            </div>
            {error && <p role="alert" className="text-sm font-medium">{error}</p>}
        </div>
    );
}

export function QuoteDiscountLines({ variant, quote, format }: {
    variant: 'basic' | 'theme';
    quote: CheckoutQuote | null;
    format: (amount: number) => string;
}) {
    if (!quote || quote.discounts.length === 0) return null;
    return (
        <>
            {quote.discounts.map((discount, index) => (
                <div key={`${discount.promotion_id || discount.title}-${index}`} className={`flex items-baseline justify-between text-sm ${mutedClass[variant]}`}>
                    <span>{discount.title || sf('delivery.discount')}{discount.code ? ` (${discount.code})` : ''}</span>
                    <span>-{format(discount.amount)}</span>
                </div>
            ))}
        </>
    );
}
