'use client';

// Livraison Boxtal au moment de la commande : le client choisit une offre du commerçant
// (point relais ou domicile), écrit son adresse structurée et, en point relais, choisit son
// point de retrait. Les frais sont ceux réglés par le commerçant, offerts dès son seuil.
// Commun aux deux rendus de la vitrine, comme DenkmaDelivery.
import React, { useCallback, useEffect, useState } from 'react';
import {
    BOXTAL_STOREFRONT_VISIBLE_PER_MODE,
    boxtalChoicePayload,
    boxtalDeliveryFee,
    boxtalSpeedLabel,
    groupBoxtalPublicOptions,
    sortBoxtalPublicOptions,
    validateBoxtalAddress,
    type BoxtalCustomerAddress,
    type BoxtalDeliveryChoice,
    type BoxtalParcelPoint,
    type BoxtalPublicOption,
} from '../lib/boxtalShipping';
import { sf } from '../lib/i18nText';

export type { BoxtalDeliveryChoice };

const EMPTY_ADDRESS: BoxtalCustomerAddress = {
    first_name: '',
    last_name: '',
    street: '',
    number: '',
    postal_code: '',
    city: '',
    country: 'FR',
    phone: '',
    email: '',
};

async function readError(response: Response, fallback: string) {
    try {
        const data = await response.json();
        return typeof data?.detail === 'string' ? data.detail : fallback;
    } catch {
        return fallback;
    }
}

export function useBoxtalDelivery(slug: string, enabled: boolean, disabled: boolean, itemsTotal: number, weightKg?: number | null) {
    const [options, setOptions] = useState<BoxtalPublicOption[] | null>(null);
    const [freeShippingThreshold, setFreeShippingThreshold] = useState<number | null>(null);
    const [selectedCode, setSelectedCode] = useState<string | null>(null);
    const [address, setAddress] = useState<BoxtalCustomerAddress>(EMPTY_ADDRESS);
    const [parcelPoint, setParcelPoint] = useState<BoxtalParcelPoint | null>(null);
    const [points, setPoints] = useState<BoxtalParcelPoint[] | null>(null);
    const [searching, setSearching] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (!enabled || disabled || !slug) {
            setOptions([]);
            return undefined;
        }
        setOptions(null);
        fetch(`/api/public/ecommerce/${encodeURIComponent(slug)}/boxtal/options${weightKg ? `?weight_kg=${weightKg}` : ''}`, { cache: 'no-store' })
            .then((response) => (response.ok ? response.json() : { available: false, options: [] }))
            .then((data) => {
                if (cancelled) return;
                const list = data?.available && Array.isArray(data.options) ? data.options : [];
                setOptions(list);
                setFreeShippingThreshold(typeof data?.free_shipping_threshold === 'number' ? data.free_shipping_threshold : null);
                const best = sortBoxtalPublicOptions(list, itemsTotal, typeof data?.free_shipping_threshold === 'number' ? data.free_shipping_threshold : null)[0];
                setSelectedCode((current) => (list.some((option: BoxtalPublicOption) => option.offer_code === current) ? current : best?.offer_code || null));
            })
            .catch(() => { if (!cancelled) setOptions([]); });
        return () => { cancelled = true; };
    }, [disabled, enabled, slug, weightKg]);

    const selected = (options || []).find((option) => option.offer_code === selectedCode) || null;
    const fee = selected ? boxtalDeliveryFee(selected.fee, itemsTotal, freeShippingThreshold) : 0;
    const addressMissing = validateBoxtalAddress(address);
    const ready = Boolean(selected && addressMissing.length === 0 && (selected.mode !== 'relay' || parcelPoint));

    const selectOffer = useCallback((code: string) => {
        setSelectedCode(code);
        // Le point relais dépend de l'offre : un autre choix repart d'une recherche propre.
        setParcelPoint(null);
        setPoints(null);
        setError(null);
    }, []);

    const setAddressField = useCallback((field: keyof BoxtalCustomerAddress, value: string) => {
        setAddress((current) => (current[field] === value ? current : { ...current, [field]: value }));
    }, []);

    const searchPoints = useCallback(async () => {
        if (!selected || selected.mode !== 'relay') return;
        if (!address.postal_code.trim() || !address.city.trim()) {
            setError(sf('delivery.boxtal_postal_city_required'));
            return;
        }
        setSearching(true);
        setError(null);
        try {
            const response = await fetch(`/api/public/ecommerce/${encodeURIComponent(slug)}/boxtal/parcel-points`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    offer_code: selected.offer_code,
                    postal_code: address.postal_code.trim(),
                    city: address.city.trim(),
                    // Boxtal trie les points autour de l'adresse : la rue part avec son numéro.
                    ...([address.number.trim(), address.street.trim()].filter(Boolean).length
                        ? { street: [address.number.trim(), address.street.trim()].filter(Boolean).join(' ') }
                        : {}),
                }),
            });
            if (!response.ok) throw new Error(await readError(response, sf('delivery.pickup_search_unavailable')));
            const data = await response.json();
            const list = Array.isArray(data?.points) ? data.points : [];
            setPoints(list);
            setParcelPoint((current) => (list.some((point: BoxtalParcelPoint) => point.code === current?.code) ? current : null));
            if (list.length === 0) setError(sf('delivery.no_pickup_found'));
        } catch (err) {
            setPoints([]);
            setError(err instanceof Error && err.message ? err.message : sf('delivery.pickup_search_unavailable'));
        } finally {
            setSearching(false);
        }
    }, [address.city, address.number, address.postal_code, address.street, selected, slug]);

    const payload = useCallback((): BoxtalDeliveryChoice | null => {
        if (!selected || !ready) return null;
        return boxtalChoicePayload(selected, address, parcelPoint);
    }, [address, parcelPoint, ready, selected]);

    return {
        loading: enabled && !disabled && options === null,
        available: enabled && !disabled && (options?.length ?? 0) > 0,
        options: options || [],
        freeShippingThreshold,
        selected,
        selectOffer,
        address,
        setAddressField,
        parcelPoint,
        setParcelPoint,
        points,
        searching,
        searchPoints,
        error,
        ready,
        addressMissing,
        fee,
        payload,
        reset: () => {
            setAddress(EMPTY_ADDRESS);
            setParcelPoint(null);
            setPoints(null);
            setError(null);
        },
    };
}

export type BoxtalDelivery = ReturnType<typeof useBoxtalDelivery>;

const STYLES = {
    theme: {
        title: 'text-sm font-medium',
        card: 'flex w-full flex-col gap-1 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-4 text-left text-sm transition hover:border-[var(--sf-accent)] disabled:opacity-60',
        cardActive: 'border-[var(--sf-accent)] ring-1 ring-[var(--sf-accent)]',
        muted: 'text-[var(--sf-muted)]',
        input: 'w-full rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-4 py-3 text-sm text-[var(--sf-text)] outline-none placeholder:text-[var(--sf-muted)] focus:border-[var(--sf-text)]',
        label: 'block text-sm font-medium',
        button: 'inline-flex min-h-11 items-center justify-center rounded-[var(--sf-radius-pill)] bg-[var(--sf-accent)] px-6 text-sm font-semibold text-[var(--sf-on-accent)] disabled:opacity-60',
        error: 'rounded-[var(--sf-radius)] border border-[var(--sf-text)] p-3 text-sm font-medium',
    },
    basic: {
        title: 'text-sm font-black text-slate-950',
        card: 'flex w-full flex-col gap-1 rounded-xl border border-slate-200 bg-white p-4 text-left text-sm transition hover:border-emerald-500 disabled:opacity-60',
        cardActive: 'border-emerald-500 ring-1 ring-emerald-500',
        muted: 'text-slate-500',
        input: 'w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500',
        label: 'block text-sm font-bold text-slate-950',
        button: 'inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-6 text-sm font-black text-white disabled:opacity-60',
        error: 'rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700',
    },
};

export default function BoxtalDeliveryPicker({ delivery, variant, format, itemsTotal, contact }: {
    delivery: BoxtalDelivery;
    variant: 'theme' | 'basic';
    format: (amount: number) => string;
    itemsTotal: number;
    // Coordonnées demandées une seule fois, dans le bloc client du panier :
    // elles alimentent l'adresse Boxtal sans être redemandées ici.
    contact: { name: string; phone: string; email: string };
}) {
    const s = STYLES[variant];
    const [expandedModes, setExpandedModes] = useState<Record<string, boolean>>({});
    const { address, selected } = delivery;
    const threshold = delivery.freeShippingThreshold;
    const freeReached = threshold !== null && itemsTotal >= threshold;

    // Le nom complet, le téléphone et l'e-mail du panier alimentent l'adresse
    // Boxtal structurée (prénom et nom séparés pour l'étiquette), y compris
    // quand le client les corrige ou les efface : un seul bloc coordonnées.
    useEffect(() => {
        const parts = contact.name.trim().split(/\s+/).filter(Boolean);
        delivery.setAddressField('first_name', parts[0] || '');
        delivery.setAddressField('last_name', parts.slice(1).join(' '));
        delivery.setAddressField('phone', contact.phone);
        delivery.setAddressField('email', contact.email);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contact.name, contact.phone, contact.email]);

    const update = (field: keyof BoxtalCustomerAddress) => (event: React.ChangeEvent<HTMLInputElement>) => {
        delivery.setAddressField(field, event.target.value);
    };

    const field = (label: string, name: keyof BoxtalCustomerAddress, options: { type?: string; autoComplete?: string; placeholder?: string } = {}) => (
        <div>
            <label className={s.label} htmlFor={`boxtal-${variant}-${name}`}>{label} <span aria-hidden="true">*</span></label>
            <input
                id={`boxtal-${variant}-${name}`}
                required
                type={options.type || 'text'}
                autoComplete={options.autoComplete}
                placeholder={options.placeholder}
                value={address[name]}
                onChange={update(name)}
                className={`${s.input} mt-1`}
            />
        </div>
    );

    return (
        <div className="space-y-3" role="group" aria-labelledby={`boxtal-delivery-title-${variant}`}>
            <p id={`boxtal-delivery-title-${variant}`} className={s.title}>{sf('checkout.boxtal_delivery')} <span aria-hidden="true">*</span></p>
            {delivery.loading && <p className={`text-sm ${s.muted}`}>{sf('delivery.loading_methods')}</p>}
            <div className="space-y-4" role="radiogroup" aria-label={sf('delivery.boxtal_method')}>
                {groupBoxtalPublicOptions(delivery.options, itemsTotal, threshold).map((group) => {
                    const expanded = Boolean(expandedModes[group.mode]);
                    const visible = expanded ? group.options : group.options.slice(0, BOXTAL_STOREFRONT_VISIBLE_PER_MODE);
                    // Le choix en cours reste toujours visible, même replié.
                    const shown = selected && selected.mode === group.mode && !visible.some((option) => option.offer_code === selected.offer_code)
                        ? [...visible, selected]
                        : visible;
                    const hiddenCount = group.options.length - BOXTAL_STOREFRONT_VISIBLE_PER_MODE;
                    return (
                        <div key={group.mode} className="space-y-2">
                            <p className={`text-sm font-semibold ${s.muted}`}>
                                {group.mode === 'relay' ? sf('delivery.pickup_point_short') : sf('delivery.at_home')}
                                {' · '}{group.bestFee === 0 ? sf('delivery.free_delivery_lower') : sf('delivery.from_amount_plain', { amount: format(group.bestFee) })}
                                {group.options.length > 1 ? sf('delivery.carriers_count', { count: group.options.length }) : ''}
                            </p>
                            {shown.map((option) => {
                                const optionFee = boxtalDeliveryFee(option.fee, itemsTotal, threshold);
                                const active = selected?.offer_code === option.offer_code;
                                const speed = boxtalSpeedLabel(option.speed);
                                return (
                                    <button
                                        key={option.offer_code}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        className={`${s.card} ${active ? s.cardActive : ''}`}
                                        onClick={() => delivery.selectOffer(option.offer_code)}
                                    >
                                        <span className="font-semibold">
                                            {option.label} · {optionFee === 0 ? sf('delivery.free_delivery_title') : format(optionFee)}
                                        </span>
                                        <span className={s.muted}>
                                            {speed ? `${speed} · ` : ''}
                                            {option.mode === 'relay' ? sf('delivery.pickup_near_you') : sf('delivery.delivered_to_address')}
                                        </span>
                                    </button>
                                );
                            })}
                            {hiddenCount > 0 && (
                                <button
                                    type="button"
                                    aria-expanded={expanded}
                                    className={`text-sm font-semibold underline ${s.muted}`}
                                    onClick={() => setExpandedModes((current) => ({ ...current, [group.mode]: !expanded }))}
                                >
                                    {expanded ? sf('delivery.see_fewer_carriers') : sf('delivery.see_other_carriers', { count: hiddenCount })}
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
            {threshold !== null && (
                <p className={`text-xs leading-5 ${s.muted}`} role="status">
                    {freeReached
                        ? sf('delivery.free_delivery_reached', { amount: format(threshold) })
                        : sf('delivery.free_delivery_from', { amount: format(threshold) })}
                </p>
            )}
            {selected && (
                <div className="space-y-3">
                    <p className={s.title}>{sf('checkout.delivery_address')}</p>
                    <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                        {field(sf('delivery.number'), 'number', { autoComplete: 'address-line1' })}
                        {field(sf('delivery.street'), 'street', { autoComplete: 'street-address' })}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        {field(sf('common.postal_code'), 'postal_code', { autoComplete: 'postal-code' })}
                        {field(sf('common.city'), 'city', { autoComplete: 'address-level2' })}
                    </div>
                    {field(sf('common.country'), 'country', { autoComplete: 'country', placeholder: 'FR' })}
                    {selected.mode === 'relay' && (
                        <div className="space-y-2">
                            <button type="button" className={s.button} disabled={delivery.searching} onClick={() => void delivery.searchPoints()}>
                                {delivery.searching ? sf('delivery.searching') : sf('delivery.search_pickup_points')}
                            </button>
                            {delivery.points && delivery.points.length > 0 && (
                                <div className="space-y-2" role="radiogroup" aria-label={sf('delivery.pickup_point_short')}>
                                    {delivery.points.map((point) => {
                                        const active = delivery.parcelPoint?.code === point.code;
                                        return (
                                            <button
                                                key={point.code}
                                                type="button"
                                                role="radio"
                                                aria-checked={active}
                                                className={`${s.card} ${active ? s.cardActive : ''}`}
                                                onClick={() => delivery.setParcelPoint(point)}
                                            >
                                                <span className="font-semibold">{point.name}</span>
                                                <span className={s.muted}>{[point.street, [point.postal_code, point.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            {delivery.parcelPoint && (
                                <p className={`text-sm ${s.muted}`} role="status">{sf('delivery.pickup_chosen')} {delivery.parcelPoint.name}.</p>
                            )}
                        </div>
                    )}
                </div>
            )}
            {delivery.error && <p role="alert" className={s.error}>{delivery.error}</p>}
        </div>
    );
}
