'use client';

// Services commerciaux des modèles à sections : mêmes routes publiques, mêmes données et mêmes
// règles que Stockman Basic (quantités bornées par le stock, incréments inchangés).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StorefrontPayload, StorefrontProduct, StorefrontVariant } from './types';
import { cartKey, hasVariants, withVariant } from './variantSelection';
import { usePlacedOrder } from './OrderPayment';
import type { BoxtalDeliveryChoice } from './BoxtalDelivery';
import type { MerchantDestination } from './MerchantDelivery';
import { boxtalOrderSuccessMessage, validateBoxtalAddress } from '../lib/boxtalShipping';
import { usePersistentCart } from './productLinks';
import { checkoutFingerprint, checkoutKeyFor, type CheckoutKeyState } from './checkout';
import { orderAttribution, trackCommerce } from './marketing';
import { customerToken } from './CustomerAccount';

export type CartLine = { key: string; product: StorefrontProduct; quantity: number };
export type OrderForm = { name: string; phone: string; email: string; address: string; notes: string; termsAccepted?: boolean; whatsappTrackingConsent?: boolean };
export type ContactForm = { name: string; phone: string; email: string; company: string; subject: string; message: string };
type SubmitState = { submitting: boolean; error: string | null; success: string | null };

export type BillingOrderForm = OrderForm & { company: string; billingAddress: string; legalId: string };

export const PREVIEW_ORDER_DISABLED = 'Aperçu privé : les commandes sont désactivées.';
export const PREVIEW_CONTACT_DISABLED = "Aperçu privé : l'envoi de messages est désactivé.";
const IDLE: SubmitState = { submitting: false, error: null, success: null };

export function formatAmount(value: number, currency: string, locale?: string) {
    const activeLocale = locale || (typeof navigator !== 'undefined' ? navigator.language : undefined);
    try {
        return new Intl.NumberFormat(activeLocale, {
            style: 'currency',
            currency: currency || 'XOF',
            maximumFractionDigits: currency === 'XOF' || currency === 'XAF' ? 0 : 2,
        }).format(value || 0);
    } catch {
        return `${new Intl.NumberFormat(activeLocale).format(value || 0)} ${currency || ''}`.trim();
    }
}

function postJson(url: string, body: unknown, headers?: Record<string, string>) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

async function readError(response: Response, fallback: string) {
    const data = await response.json().catch(() => null);
    return typeof data?.detail === 'string' ? data.detail : fallback;
}

export function useStorefrontCommerce(payload: StorefrontPayload | null, preview: boolean) {
    const slug = payload?.site.slug || '';
    const [cart, setCart] = useState<Record<string, CartLine>>({});
    const [order, setOrder] = useState<SubmitState>(IDLE);
    const [contact, setContact] = useState<SubmitState>(IDLE);
    const tracked = useRef(false);
    // Clé d'idempotence de la commande en cours : gardée pour réessayer le même envoi exact,
    // renouvelée dès que le contenu change et après chaque commande réussie.
    const checkoutKey = useRef<CheckoutKeyState>(null);
    // Dernière commande passée sur cet appareil : sa page de paiement reste accessible dans le panier.
    const placedOrder = usePlacedOrder(slug, !preview);
    const placeOrder = placedOrder.place;
    const startStripeCheckout = placedOrder.startStripeCheckout;
    // Le panier du site public est gardé sur l'appareil ; celui de l'aperçu privé reste en mémoire.
    usePersistentCart(slug, payload?.products, !preview, cart, setCart);

    // La visite est comptée par StorefrontMarketing (consentement et UTM).
    void tracked;

    // La quantité ajoutée ne dépasse jamais le stock disponible publié.
    // Un produit à variantes n'entre au panier qu'avec sa variante choisie :
    // sans choix, l'appelant ouvre la fiche produit.
    const addToCart = useCallback((product: StorefrontProduct, quantity = 1, variant?: StorefrontVariant | null) => {
        const wanted = Math.max(1, Math.floor(quantity));
        const lineProduct = variant ? withVariant(product, variant) : product;
        if (hasVariants(product) && !lineProduct.variant_id) return false;
        if (!lineProduct.available || lineProduct.quantity <= 0) return false;
        const key = cartKey(lineProduct);
        setCart((current) => {
            const previous = current[key]?.quantity || 0;
            return { ...current, [key]: { key, product: lineProduct, quantity: Math.min(previous + wanted, Math.max(0, lineProduct.quantity)) } };
        });
        setOrder((state) => (state.success ? IDLE : state));
        if (!preview && slug) {
            trackCommerce(slug, { type: 'add_to_cart', productId: product.product_id,
                variantId: lineProduct.variant_id || null, quantity: wanted,
                value: lineProduct.selling_price * wanted });
        }
        return true;
    }, [preview, slug]);

    const updateQuantity = useCallback((key: string, quantity: number) => {
        setCart((current) => {
            const line = current[key];
            if (!line) return current;
            if (quantity <= 0) {
                const next = { ...current };
                delete next[key];
                return next;
            }
            return { ...current, [key]: { ...line, quantity: Math.min(quantity, Math.max(0, line.product.quantity)) } };
        });
    }, []);

    const clearCart = useCallback(() => setCart({}), []);
    const restoreCart = useCallback((items: { key: string; product: unknown; quantity: number }[]) => {
        setCart((current) => {
            const next = { ...current };
            for (const item of items) {
                const product = item.product as StorefrontProduct;
                if (!product?.product_id) continue;
                const previous = next[item.key]?.quantity || 0;
                const quantity = Math.min(previous + item.quantity, Math.max(0, product.quantity));
                if (quantity > 0) next[item.key] = { key: item.key, product, quantity };
            }
            return next;
        });
        setOrder(IDLE);
    }, []);

    const lines = useMemo(() => Object.values(cart), [cart]);
    // Poids réel du panier : null si un produit n'est pas pesé (aucun poids inventé).
    const cartWeightKg = useMemo(() => {
        if (lines.length === 0) return null;
        let totalWeight = 0;
        for (const line of lines) {
            const weight = line.product.weight_kg;
            if (weight == null || !(weight > 0)) return null;
            totalWeight += weight * line.quantity;
        }
        return Math.round(totalWeight * 1000) / 1000;
    }, [lines]);
    const total = useMemo(() => lines.reduce((sum, line) => sum + line.product.selling_price * line.quantity, 0), [lines]);
    const count = useMemo(() => lines.reduce((sum, line) => sum + line.quantity, 0), [lines]);

    const submitOrder = useCallback(async (form: BillingOrderForm, delivery?: { destination_session_id: string } | { boxtal: BoxtalDeliveryChoice } | { merchant: { option_id: string; destination: MerchantDestination } } | null, paymentMethod?: string | null, promoCode?: string | null) => {
        if (preview) {
            setOrder({ ...IDLE, error: PREVIEW_ORDER_DISABLED });
            return false;
        }
        // Validation avant envoi, jamais après création : panier, nom et, avec
        // Boxtal, adresse structurée complète et point relais choisi.
        if (lines.length === 0) {
            setOrder({ ...IDLE, error: "Ajoutez au moins un produit au panier avant d'envoyer la commande." });
            return false;
        }
        if (!form.name.trim()) {
            setOrder({ ...IDLE, error: "Indiquez votre nom complet avant d'envoyer la commande." });
            return false;
        }
        if (!form.phone.trim() && !form.email.trim()
            && !(delivery && 'boxtal' in delivery && (delivery.boxtal.address.phone || delivery.boxtal.address.email))) {
            setOrder({ ...IDLE, error: "Indiquez votre numéro de téléphone ou votre e-mail : la boutique en a besoin pour confirmer votre commande." });
            return false;
        }
        if (payload?.site.terms_published && !form.termsAccepted) {
            setOrder({ ...IDLE, error: "Lisez et acceptez les conditions de vente de la boutique avant d'envoyer la commande." });
            return false;
        }
        if (delivery && 'boxtal' in delivery) {
            if (validateBoxtalAddress(delivery.boxtal.address).length > 0) {
                setOrder({ ...IDLE, error: 'Complétez vos coordonnées et votre adresse de livraison Boxtal : prénom et nom, téléphone, e-mail, numéro, rue, code postal, ville et pays.' });
                return false;
            }
            if (delivery.boxtal.mode === 'relay' && !delivery.boxtal.parcel_point) {
                setOrder({ ...IDLE, error: 'Choisissez votre point relais Boxtal dans la liste.' });
                return false;
            }
        }
        setOrder({ ...IDLE, submitting: true });
        trackCommerce(slug, { type: 'checkout_started', quantity: count, value: total });
        try {
            const body = {
                ...orderAttribution(slug),
                customer_name: form.name.trim(),
                customer_phone: form.phone.trim() || null,
                customer_email: form.email.trim() || null,
                customer_address: form.address.trim() || (delivery && 'boxtal' in delivery
                    ? [delivery.boxtal.address.number, delivery.boxtal.address.street, delivery.boxtal.address.postal_code, delivery.boxtal.address.city, delivery.boxtal.address.country].filter(Boolean).join(' ')
                    : null),
                billing_name: form.company.trim() || null,
                customer_company: form.company.trim() || null,
                billing_address: form.billingAddress.trim() || null,
                customer_legal_id: form.legalId.trim() || null,
                notes: form.notes.trim() || null,
                terms_accepted: Boolean(form.termsAccepted),
                whatsapp_tracking_consent: Boolean(form.whatsappTrackingConsent) && Boolean(delivery && !('boxtal' in delivery) && !('merchant' in delivery)),
                items: lines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity })),
                ...(delivery ? { delivery: 'boxtal' in delivery ? delivery.boxtal : 'merchant' in delivery ? { provider: 'merchant', option_id: delivery.merchant.option_id, destination: delivery.merchant.destination } : { provider: 'denkma', destination_session_id: delivery.destination_session_id } } : {}),
                ...(promoCode ? { promo_code: promoCode } : {}),
                ...(paymentMethod ? { payment_method: paymentMethod } : {}),
            };
            const attempt = checkoutKeyFor(checkoutKey.current, checkoutFingerprint(body));
            checkoutKey.current = attempt.state;
            const accountToken = customerToken(slug);
            const response = await postJson(`/api/public/ecommerce/${slug}/orders`, body, {
                'X-Idempotency-Key': attempt.key,
                // Commande rattachée au compte client connecté (historique, achat vérifié).
                ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}),
            });
            if (!response.ok) throw new Error(await readError(response, "Impossible d'envoyer la commande."));
            const data = await response.json();
            checkoutKey.current = null;
            trackCommerce(slug, { type: 'purchase', orderId: data.order_id, quantity: count,
                value: typeof data.amount_due === 'number' ? data.amount_due : data.total_amount });
            setCart({});
            if (payload?.site.payment && data.payment_token) {
                // La boutique propose un paiement structuré (carte Stripe, Wave, Orange Money ou
                // à la livraison) : le panier montre la page de paiement de la commande. Une
                // boutique carte seule a wallets vide mais card.available, donc ce chemin aussi.
                placeOrder({
                    orderId: data.order_id,
                    orderNumber: data.order_number,
                    token: data.payment_token,
                    amountDue: typeof data.amount_due === 'number' ? data.amount_due : data.total_amount,
                    currency: payload.site.currency || 'XOF',
                    method: data.payment?.method || 'other',
                    status: 'awaiting',
                    orderStatus: data.status || 'pending',
                    cartItems: lines.map((line) => ({ key: line.key, product: line.product, quantity: line.quantity })),
                    stockReserved: true,
                    reservationExpiresAt: data.reservation_expires_at || null,
                });
                setOrder(IDLE);
                if ((data.payment?.method || paymentMethod) === 'stripe') {
                    void startStripeCheckout({ orderId: data.order_id, token: data.payment_token });
                }
                return true;
            }
            if (delivery && 'boxtal' in delivery) {
                const amountDue = typeof data.amount_due === 'number' ? data.amount_due : data.total_amount;
                setOrder({ ...IDLE, success: boxtalOrderSuccessMessage(data.order_number, paymentMethod, typeof amountDue === 'number' ? formatAmount(amountDue, payload?.site.currency || 'XOF') : null) });
                return true;
            }
            const due = (delivery || promoCode) && typeof data.amount_due === 'number' ? ` Montant à régler : ${formatAmount(data.amount_due, payload?.site.currency || 'XOF')}.` : '';
            setOrder({ ...IDLE, success: `Commande envoyée : ${data.order_number}.${due} La boutique vous recontactera pour confirmer.` });
            return true;
        } catch (error) {
            setOrder({ ...IDLE, error: error instanceof Error && error.message ? error.message : "Impossible d'envoyer la commande." });
            return false;
        }
    }, [count, lines, payload?.site.currency, payload?.site.payment, payload?.site.terms_published, placeOrder, preview, slug, startStripeCheckout, total]);

    const submitContact = useCallback(async (form: ContactForm) => {
        if (preview) {
            setContact({ ...IDLE, error: PREVIEW_CONTACT_DISABLED });
            return false;
        }
        if (!form.name.trim() || !form.email.trim() || !form.subject.trim() || !form.message.trim()) return false;
        setContact({ ...IDLE, submitting: true });
        try {
            const response = await postJson(`/api/public/ecommerce/${slug}/contact`, {
                customer_name: form.name.trim(),
                customer_phone: form.phone.trim() || null,
                customer_email: form.email.trim() || null,
                company_name: form.company.trim() || null,
                subject: form.subject.trim(),
                message: form.message.trim(),
            });
            if (!response.ok) throw new Error(await readError(response, "Impossible d'envoyer votre demande."));
            setContact({ ...IDLE, success: 'Votre message a bien été envoyé. La boutique vous répondra rapidement.' });
            return true;
        } catch (error) {
            setContact({ ...IDLE, error: error instanceof Error && error.message ? error.message : "Impossible d'envoyer votre demande." });
            return false;
        }
    }, [preview, slug]);

    return { cart, lines, total, count, cartWeightKg, addToCart, updateQuantity, clearCart, restoreCart, order, submitOrder, contact, submitContact, placedOrder };
}

export type StorefrontCommerce = ReturnType<typeof useStorefrontCommerce>;
