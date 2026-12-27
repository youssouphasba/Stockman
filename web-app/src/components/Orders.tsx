'use client';

import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import { Loader2, RefreshCw, Zap } from 'lucide-react';
import { accounting as accountingApi, ecommerce as ecommerceApi, type CustomerInvoice, type StripeRefundReason } from '../services/api';
import InvoiceModal from './InvoiceModal';
import Modal from './Modal';
import DenkmaShipDialog from './DenkmaShipDialog';
import BoxtalOrderCard from './BoxtalOrderCard';
import { boxtalDelivery } from '../lib/boxtalShipping';
import { amountDue, canShipWithDenkma, collectionCode, denkmaCustomerWhatsappUrl, denkmaDelivery, denkmaDestination, denkmaState } from '../lib/denkmaShipping';
import {
    canRefundStripe,
    canUndoPayment,
    deliveryPaymentQuestion,
    formatMinorAmount,
    hasActiveDispute,
    isFullyRefunded,
    isStripePayment,
    minorToEuroInput,
    nextStep,
    orderStatusLabel,
    parseEuroToMinor,
    paymentState,
    reservationState,
    stripeCancelBlocked,
    stripePaidMinor,
    stripeRefundRemainingMinor,
    stripeRefundedMinor,
    unpaidReadyWarning,
} from '../lib/orderPayment';
import { inputClass, selectClass } from './ui/Field';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb } from '../lib/webText';

const PAYMENT_TONES: Record<string, string> = {
    success: 'bg-emerald-500/15 text-emerald-300',
    warning: 'bg-amber-500/15 text-amber-300',
    progress: 'bg-blue-500/15 text-blue-300',
    neutral: 'bg-white/10 text-slate-300',
    danger: 'bg-rose-500/15 text-rose-300',
};

// Litiges Stripe terminés ou en examen : libellés lisibles, le détail vit dans l'espace Stripe.
const DISPUTE_LABELS: Record<string, string> = {
    get needs_response() { return trWeb('web_text.reponse_attendue_a3364a', 'Réponse attendue'); },
    get warning_needs_response() { return trWeb('web_text.reponse_attendue_a3364a', 'Réponse attendue'); },
    get under_review() { return trWeb('web_text.en_examen_chez_stripe_bac8d7', 'En examen chez Stripe'); },
    get warning_under_review() { return trWeb('web_text.en_examen_chez_stripe_bac8d7', 'En examen chez Stripe'); },
    get won() { return trWeb('web_text.litige_gagne_3058aa', 'Litige gagné'); },
    lost: 'Litige perdu',
    get charge_refunded() { return trWeb('web_text.paiement_rembourse_6c1aeb', 'Paiement remboursé'); },
    warning_closed: 'Litige clos',
};

// Commandes des clients passées en ligne. Les commandes et retours fournisseurs sont dans l'écran Fournisseurs.
export default function Orders({ ecommerceSetup = null }: { ecommerceSetup?: React.ReactNode } = {}) {
    const { confirm: confirmDialog, notify } = useFeedback();
    const { t } = useTranslation();
    const { formatDate, formatCurrency } = useDateFormatter();
    // Commande en cours d'expédition avec Denkma (fenêtre « Livrer avec Denkma »).
    const [denkmaShipOrder, setDenkmaShipOrder] = useState<any | null>(null);
    // Commande à livrer dont le paiement n'est pas confirmé : le commerçant dit si le client a payé.
    const [deliverWebOrder, setDeliverWebOrder] = useState<any | null>(null);
    const [webOrders, setWebOrders] = useState<any[]>([]);
    const [webOrdersLoading, setWebOrdersLoading] = useState(false);
    // Remboursement Stripe en cours de saisie : commande, montant en euros tapé, motif.
    const [refundOrder, setRefundOrder] = useState<any | null>(null);
    const [refundAmount, setRefundAmount] = useState('');
    const [refundReason, setRefundReason] = useState<StripeRefundReason>('requested_by_customer');
    const [refundBusy, setRefundBusy] = useState(false);
    const [refundError, setRefundError] = useState<string | null>(null);
    // Une clé d'idempotence par geste exact (commande + montant + motif) : réessayer le même
    // remboursement après une coupure réseau ne rembourse jamais deux fois.
    const refundKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
    const [orderInvoice, setOrderInvoice] = useState<CustomerInvoice | null>(null);
    const [invoiceBusyOrderId, setInvoiceBusyOrderId] = useState<string | null>(null);

    // Facture de la commande : montant payé, livraison comprise. Réappuyer rouvre la même.
    const openOrderInvoice = async (order: any) => {
        setInvoiceBusyOrderId(order.order_id);
        try {
            const invoice = await accountingApi.createInvoiceFromOrder(order.order_id);
            setOrderInvoice(invoice);
            setWebOrders((current) => current.map((item) => (item.order_id === order.order_id
                ? { ...item, invoice_id: invoice.invoice_id, invoice_number: invoice.invoice_number } : item)));
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_d_emettre_la_facture_de_743e04', 'Impossible d\'émettre la facture de cette commande.'), 'error');
        } finally {
            setInvoiceBusyOrderId(null);
        }
    };

    useEffect(() => {
        window.sessionStorage.removeItem('stockman_orders_open_tab');
        window.sessionStorage.removeItem('stockman_orders_open_ecom');
        void loadWebOrders();
    }, []);

    const loadWebOrders = async () => {
        setWebOrdersLoading(true);
        try {
            const res = await ecommerceApi.listOrders();
            setWebOrders(res.items || []);
            // La pastille du menu se recalcule après chaque chargement de la liste.
            window.dispatchEvent(new Event('ecommerce:orders-changed'));
        } catch (err) {
            console.error('E-com orders load error', err);
        } finally {
            setWebOrdersLoading(false);
        }
    };

    const updateWebOrderStatus = async (orderId: string, status: string, paid?: boolean) => {
        try {
            await ecommerceApi.updateOrderStatus(orderId, status, paid);
            await loadWebOrders();
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_la_ec1bd6', 'Impossible de mettre à jour la commande E-com.'), 'error');
        }
    };

    // « Paiement reçu » : le client a payé le commerçant ; une commande nouvelle est confirmée du même geste.
    const updateWebOrderPayment = async (orderId: string, paid: boolean) => {
        try {
            const { order: updated } = await ecommerceApi.updateOrderPayment(orderId, paid);
            setWebOrders((current) => current.map((item) => (item.order_id === updated.order_id ? updated : item)));
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_le_082aa5', 'Impossible de mettre à jour le paiement de la commande.'), 'error');
        }
    };

    const openRefund = (order: any) => {
        const remaining = stripeRefundRemainingMinor(order);
        setRefundOrder(order);
        setRefundAmount(remaining !== null ? minorToEuroInput(remaining) : '');
        setRefundReason('requested_by_customer');
        setRefundError(null);
    };

    // Remboursement par Stripe, total ou partiel. Le montant tapé en euros est converti en
    // centimes exacts, sans nombre décimal : « 12,34 » vaut 1234, jamais 1233 ou 1235.
    const submitRefund = async () => {
        const order = refundOrder;
        if (!order || refundBusy) return;
        const remaining = stripeRefundRemainingMinor(order);
        const amountMinor = refundAmount.trim() ? parseEuroToMinor(refundAmount) : null;
        if (refundAmount.trim() && amountMinor === null) {
            setRefundError(t('orders.stripe_refund_amount_invalid', 'Saisissez un montant en euros, avec deux décimales au maximum, par exemple 12,34.'));
            return;
        }
        if (amountMinor !== null && remaining !== null && amountMinor > remaining) {
            setRefundError(t('orders.stripe_refund_amount_too_high', 'Ce montant dépasse le reste remboursable ({{remaining}}).', { remaining: formatMinorAmount(remaining) }));
            return;
        }
        const fingerprint = `${order.order_id}|${amountMinor ?? 'total'}|${refundReason}`;
        if (refundKeyRef.current?.fingerprint !== fingerprint) {
            refundKeyRef.current = {
                fingerprint,
                key: typeof crypto !== 'undefined' && 'randomUUID' in crypto
                    ? crypto.randomUUID()
                    : `refund-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            };
        }
        setRefundBusy(true);
        setRefundError(null);
        try {
            const result = await ecommerceApi.refundOrderWithStripe(
                order.order_id,
                { ...(amountMinor === null ? {} : { amountMinor }), reason: refundReason },
                refundKeyRef.current.key,
            );
            if (result.order) {
                setWebOrders((current) => current.map((item) => (item.order_id === result.order.order_id ? result.order : item)));
            } else {
                await loadWebOrders();
            }
            refundKeyRef.current = null;
            setRefundOrder(null);
            notify(result.refund?.status === 'pending'
                ? t('orders.stripe_refund_pending', 'Remboursement de {{amount}} en cours chez Stripe. Le client le verra sur son moyen de paiement selon les délais de sa banque.', { amount: formatMinorAmount(result.refund.amount_minor) })
                : t('orders.stripe_refund_done', 'Remboursement de {{amount}} envoyé par Stripe sur le moyen de paiement du client.', { amount: formatMinorAmount(result.refund?.amount_minor) }), 'success');
        } catch (err: any) {
            setRefundError(err?.message || t('orders.stripe_refund_error', 'Stripe n’a pas pu effectuer ce remboursement. Vérifiez la commande, puis réessayez.'));
        } finally {
            setRefundBusy(false);
        }
    };

    // « Prête » fait venir le livreur : le commerçant est prévenu si le client devait payer avant et ne l'a pas fait.
    const markWebOrderReady = async (order: any) => {
        const warning = unpaidReadyWarning(order);
        if (warning && !(await confirmDialog(warning))) return;
        await updateWebOrderStatus(order.order_id, 'ready');
    };

    // « Livrer » : sans paiement confirmé, la vente est enregistrée à crédit, sauf si le client a payé à la réception.
    const deliverWebOrderNow = (order: any) => {
        if (deliveryPaymentQuestion(order)) {
            setDeliverWebOrder(order);
            return;
        }
        void updateWebOrderStatus(order.order_id, 'delivered');
    };

    const confirmWebDelivery = (paid: boolean) => {
        const order = deliverWebOrder;
        setDeliverWebOrder(null);
        if (order) void updateWebOrderStatus(order.order_id, 'delivered', paid);
    };

    const runWebOrderStep = (order: any, action: string | null) => {
        if (action === 'payment') return updateWebOrderPayment(order.order_id, true);
        if (action === 'confirm') return updateWebOrderStatus(order.order_id, 'confirmed');
        if (action === 'prepare') return updateWebOrderStatus(order.order_id, 'preparing');
        if (action === 'ready') return markWebOrderReady(order);
        if (action === 'deliver') return deliverWebOrderNow(order);
    };


    const ordersSteps: GuideStep[] = [
        {
            title: t('guide.orders.online_role_title', "Commandes de vos clients"),
            content: t('guide.orders.online_role_content', "Cet écran regroupe les commandes passées par vos clients sur votre boutique en ligne. Les commandes et les retours fournisseurs se trouvent dans l'écran Fournisseurs, onglet Bons de commande."),
        },
        {
            title: t('guide.orders.online_steps_title', "Traiter une commande"),
            content: t('guide.orders.online_steps_content', "Chaque carte met en avant une seule prochaine étape, dans l'ordre : confirmer le paiement, confirmer la commande, mettre en préparation, marquer prête, puis livrer."),
            details: [
                { label: t('guide.orders.online_payment', "Paiement reçu"), description: t('guide.orders.online_payment_desc', "À utiliser quand le client vous a payé. Le stock, réservé dès la commande, reste alors mis de côté sans échéance."), type: 'button' },
                { label: t('guide.orders.online_deliver', "Livrer et créer la vente"), description: t('guide.orders.online_deliver_desc', "Enregistre la vente. Si le paiement n'est pas confirmé, vous indiquez si le client a payé à la réception ; sinon, la vente est enregistrée à crédit."), type: 'button' },
                { label: t('guide.orders.online_cancel', "Annuler la commande"), description: t('guide.orders.online_cancel_desc', "Libère le stock réservé pour cette commande. Une commande payée en ligne ne s'annule qu'après remboursement intégral par Stripe."), type: 'button' },
                { label: t('guide.orders.online_refund', "Rembourser par Stripe"), description: t('guide.orders.online_refund_desc', "Pour une commande payée en ligne, remboursez tout ou partie du montant : l'argent repart sur le moyen de paiement du client. La confirmation d'un paiement en ligne vient de Stripe, jamais d'un geste manuel."), type: 'button' },
            ],
        },
    ];

    return (
        <div className="flex-1 overflow-y-auto bg-background p-8 custom-scrollbar">
            <ScreenGuide steps={ordersSteps} guideKey="orders_tour" />
            <header className="mb-10 flex items-center justify-between gap-4">
                <div>
                    <h1 className="mb-2 text-3xl font-bold text-white">{t('orders.online_title', 'Commandes clients')}</h1>
                    <p className="text-slate-400">{t('orders.online_subtitle', 'Les commandes passées sur votre boutique en ligne. Les commandes fournisseurs sont dans l\'écran Fournisseurs.')}</p>
                </div>
                <button
                    onClick={() => void loadWebOrders()}
                    disabled={webOrdersLoading}
                    className="glass-card flex items-center gap-2 px-4 py-3 text-sm font-medium text-white transition-colors disabled:opacity-50 hover:bg-white/10"
                >
                    <RefreshCw size={16} className={webOrdersLoading ? 'animate-spin' : ''} />
                    {t('common.refresh', 'Actualiser')}
                </button>
            </header>

            <div className="space-y-4">
                {ecommerceSetup}
                {webOrdersLoading ? (
                    <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" /></div>
                ) : webOrders.length === 0 ? (
                    <div className="glass-card p-12 text-center text-slate-400">{trWeb('web_text.aucune_commande_e_com_pour_le_da3fb9', 'Aucune commande E-com pour le moment.')}</div>
                ) : webOrders.map((order) => {
                    // Une commande qui attend un geste du commerçant est entourée d'un halo et porte « À faire ».
                    const pendingStep = nextStep(order);
                    const actionNeeded = Boolean(pendingStep?.action);
                    return (
                    <div key={order.order_id} className={`glass-card relative p-5 ${actionNeeded ? 'border-amber-400/60' : ''}`}>
                        {actionNeeded && <>
                            <div aria-hidden className="pointer-events-none absolute -inset-px rounded-[inherit] ring-2 ring-amber-400/70 shadow-[0_0_24px_rgba(251,191,36,0.35)] motion-safe:animate-pulse" />
                            <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-xs font-black text-white shadow"><Zap size={12} aria-hidden /> {trWeb('web_text.a_faire_e47807', 'À faire :')} {pendingStep?.label}</span>
                        </>}
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <h3 className="text-lg font-black text-white">{order.order_number}</h3>
                                    <span className="rounded-full border border-white/10 bg-white/10 px-3 py-1 text-xs font-bold text-slate-300">{orderStatusLabel(order.status)}</span>
                                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${PAYMENT_TONES[paymentState(order).tone]}`}>{paymentState(order).label}</span>
                                    {reservationState(order) && <span className={`rounded-full px-3 py-1 text-xs font-bold ${PAYMENT_TONES[reservationState(order)!.tone]}`}>{reservationState(order)!.label}</span>}
                                </div>
                                <p className="mt-2 text-sm text-slate-400">{order.customer_name} · {order.customer_phone || order.customer_email || trWeb('web_text.contact_non_renseigne_527702', 'Contact non renseigné')}</p>
                                {order.customer_address && <p className="mt-1 text-sm text-slate-500">{order.customer_address}</p>}
                            </div>
                            <div className="text-right">
                                <p className="text-xl font-black text-primary">{formatCurrency(amountDue(order))}</p>
                                {(denkmaDelivery(order) || boxtalDelivery(order) || order.delivery?.provider === 'merchant') && <p className="text-xs text-slate-400">{order.delivery?.provider === 'merchant' ? `${order.delivery.name || trWeb('web_text.livraison_5755a8', 'Livraison')} : ` : 'dont livraison '}{formatCurrency(order.delivery_fee ?? denkmaDelivery(order)?.fee ?? boxtalDelivery(order)?.fee ?? 0)}</p>}
                                {(order.discounts || []).map((discount: any, index: number) => (
                                    <p key={index} className="text-xs text-emerald-400">{discount.title}{discount.code ? ` (${discount.code})` : ''} : -{formatCurrency(discount.amount || 0)}</p>
                                ))}
                                <p className="text-xs text-slate-500">{formatDate(order.created_at)}</p>
                            </div>
                        </div>
                        <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                            {(order.items || []).map((item: any) => (
                                <div key={item.product_id} className="flex justify-between gap-4 text-sm">
                                    <span className="text-slate-300">{item.product_name}{item.variant_name ? ` — ${item.variant_name}` : ''} x {item.quantity}</span>
                                    <span className="font-bold text-white">{formatCurrency(item.total || 0)}</span>
                                </div>
                            ))}
                        </div>
                        {isStripePayment(order) && (() => {
                            const paidMinor = stripePaidMinor(order);
                            const refundedMinor = stripeRefundedMinor(order);
                            const remainingMinor = stripeRefundRemainingMinor(order);
                            const disputeStatus = order.payment?.dispute_status as string | null | undefined;
                            return (
                                <div className={`mt-4 rounded-2xl border p-4 text-sm ${hasActiveDispute(order) ? 'border-rose-400/40 bg-rose-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="space-y-1">
                                            <p className="font-bold text-white">{t('orders.stripe_card_title', 'Paiement en ligne (Stripe)')}</p>
                                            {paidMinor !== null && (
                                                <p className="text-slate-300">
                                                    {t('orders.stripe_paid_amount', 'Payé par le client : {{amount}}', { amount: formatMinorAmount(paidMinor) })}
                                                    {refundedMinor > 0 && <> · {t('orders.stripe_refunded_amount', 'déjà remboursé : {{amount}}', { amount: formatMinorAmount(refundedMinor) })}</>}
                                                    {remainingMinor !== null && refundedMinor > 0 && remainingMinor > 0 && <> · {t('orders.stripe_refund_remaining', 'reste remboursable : {{amount}}', { amount: formatMinorAmount(remainingMinor) })}</>}
                                                </p>
                                            )}
                                            {isFullyRefunded(order) && <p className="text-slate-300">{t('orders.stripe_refunded_full_note', 'Cette commande a été remboursée intégralement sur le moyen de paiement du client.')}</p>}
                                            {disputeStatus && (
                                                <p className={hasActiveDispute(order) ? 'font-bold text-rose-200' : 'text-slate-300'}>
                                                    {t('orders.stripe_dispute_label', 'Litige Stripe : {{status}}', { status: DISPUTE_LABELS[disputeStatus] || disputeStatus })}
                                                    {hasActiveDispute(order) && <> — {t('orders.stripe_dispute_action', 'répondez dans votre espace Stripe avec vos justificatifs avant la date limite indiquée.')}</>}
                                                </p>
                                            )}
                                            {stripeCancelBlocked(order) && (
                                                <p className="text-amber-200">{t('orders.stripe_cancel_blocked_note', 'Annulation impossible tant que le client n’a pas été remboursé intégralement par Stripe.')}</p>
                                            )}
                                        </div>
                                        {canRefundStripe(order) && (
                                            <button
                                                type="button"
                                                onClick={() => openRefund(order)}
                                                className="shrink-0 self-start rounded-xl border border-white/25 bg-white/5 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:border-primary/60 hover:bg-primary/10 sm:self-center"
                                            >
                                                {t('orders.stripe_refund_button', 'Rembourser par Stripe')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                        {denkmaDelivery(order) && (
                            <div className="mt-4 flex flex-col gap-1 rounded-2xl border border-blue-400/20 bg-blue-500/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="font-bold text-white">Livraison Denkma · {denkmaDestination(denkmaDelivery(order)!)}</p>
                                    <p className="text-blue-200">{denkmaState(denkmaDelivery(order)!).label}{order.delivery.tracking_code ? ` · Suivi ${order.delivery.tracking_code}` : ''}</p>
                                    {order.delivery.error && <p className="text-rose-300">{order.delivery.error}</p>}
                                    {collectionCode(order.delivery) && (
                                        <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-white">
                                            <span className="text-xs font-bold uppercase tracking-wide text-blue-200">{trWeb('web_text.code_a_donner_au_livreur_6f8ab2', 'Code à donner au livreur')}</span>
                                            <span className="text-xl font-black tracking-widest">{collectionCode(order.delivery)}</span>
                                        </p>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2 self-start sm:self-center">
                                {order.delivery.tracking_url && (
                                    <a href={order.delivery.tracking_url} target="_blank" rel="noopener noreferrer"
                                        className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/10">
                                        Suivi client Denkma
                                    </a>
                                )}
                                {denkmaCustomerWhatsappUrl(order) && (
                                    <a href={denkmaCustomerWhatsappUrl(order)!} target="_blank" rel="noopener noreferrer"
                                        className="rounded-xl border border-emerald-300/30 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-400/10">
                                        {trWeb('web_text.prevenir_le_client_sur_whatsapp_0dc86e', 'Prévenir le client sur WhatsApp')} </a>
                                )}
                                <button
                                    type="button"
                                    className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
                                    onClick={async () => {
                                        try {
                                            const updated = await ecommerceApi.refreshDenkma(order.order_id);
                                            setWebOrders((current) => current.map((item) => (item.order_id === updated.order_id ? updated : item)));
                                        } catch (err: any) {
                                            notify(err?.message || trWeb('web_text.le_suivi_denkma_est_indisponible_pour_0cbeb8', 'Le suivi Denkma est indisponible pour le moment.'), 'error');
                                        }
                                    }}
                                >
                                    {trWeb('web_text.actualiser_le_suivi_4bd364', 'Actualiser le suivi')} </button>
                                </div>
                            </div>
                        )}
                        {boxtalDelivery(order) && (
                            <BoxtalOrderCard
                                order={order}
                                formatAmount={(amount) => formatCurrency(amount)}
                                onUpdated={(updated) => setWebOrders((current) => current.map((item) => (item.order_id === updated.order_id ? updated : item)))}
                            />
                        )}
                        {(() => {
                            // Une seule étape mise en avant ; les autres gestes restent disponibles, en retrait.
                            const step = nextStep(order);
                            const payment = paymentState(order);
                            const secondary = 'rounded-xl border border-white/25 bg-white/5 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:border-primary/60 hover:bg-primary/10';
                            return (
                                <div className="mt-4 space-y-3">
                                    {step && (
                                        <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                                            <div>
                                                <p className="text-xs font-bold uppercase tracking-wide text-primary">{trWeb('web_text.prochaine_etape_fb888f', 'Prochaine étape')}</p>
                                                <p className="mt-1 text-sm leading-6 text-slate-200">{step.hint}</p>
                                            </div>
                                            {step.action && <Button variant="primary" size="md" onClick={() => void runWebOrderStep(order, step.action)} className="shrink-0 text-sm">{step.label}</Button>}
                                        </div>
                                    )}
                                    <p className="text-xs leading-5 text-slate-500">Paiement : {payment.hint}</p>
                                    {reservationState(order) && <p className="text-xs leading-5 text-slate-500">{reservationState(order)!.label} — {reservationState(order)!.hint}</p>}
                                    {/* Une seule action d'avancement à la fois (l'étape ci-dessus). Restent les corrections et l'annulation. */}
                                    <div className="flex flex-wrap gap-2">
                                        {!['cancelled', 'rejected', 'awaiting_payment'].includes(order.status) && (
                                            <button onClick={() => void openOrderInvoice(order)} disabled={invoiceBusyOrderId === order.order_id} className={secondary}>
                                                {invoiceBusyOrderId === order.order_id ? 'Facture…' : order.invoice_number ? `Facture ${order.invoice_number}` : trWeb('web_text.facture_3953b9', 'Facture')}
                                            </button>
                                        )}
                                        {!step?.action && canShipWithDenkma(order) && <button onClick={() => setDenkmaShipOrder(order)} className={secondary}>{trWeb('web_text.livrer_avec_denkma_en_joignant_une_39a935', 'Livrer avec Denkma en joignant une photo')}</button>}
                                        {step?.action === 'payment' && order.status === 'pending' && <button onClick={() => updateWebOrderStatus(order.order_id, 'confirmed')} className={secondary}>{trWeb('web_text.confirmer_sans_attendre_le_paiement_f9e333', 'Confirmer sans attendre le paiement')}</button>}
                                        {canUndoPayment(order) && <button onClick={async () => { if ((await confirmDialog('Annuler la confirmation du paiement de cette commande ?'))) void updateWebOrderPayment(order.order_id, false); }} className={secondary}>{trWeb('web_text.paiement_confirme_par_erreur_4d6a78', 'Paiement confirmé par erreur')}</button>}
                                        {['pending', 'confirmed'].includes(order.status) && (stripeCancelBlocked(order)
                                            ? <button type="button" disabled title={t('orders.stripe_cancel_blocked_note', 'Annulation impossible tant que le client n’a pas été remboursé intégralement par Stripe.')} className="cursor-not-allowed rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-bold text-slate-500">{t('orders.cancel_order', 'Annuler la commande')}</button>
                                            : <button onClick={async () => { if ((await confirmDialog(t('orders.cancel_order_confirm', 'Annuler cette commande ?')))) void updateWebOrderStatus(order.order_id, 'cancelled'); }} className="rounded-xl border border-rose-400/50 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/20">{t('orders.cancel_order', 'Annuler la commande')}</button>)}
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                    );
                })}
            </div>

            <InvoiceModal isOpen={!!orderInvoice} onClose={() => setOrderInvoice(null)} invoice={orderInvoice} />
            {deliverWebOrder && (
                <Modal isOpen onClose={() => setDeliverWebOrder(null)} title={trWeb('web_text.livrer_la_commande_0b2ecd', 'Livrer la commande')} maxWidth="md">
                    <div className="space-y-5">
                        <p className="text-sm leading-6 text-slate-300">{deliveryPaymentQuestion(deliverWebOrder)}</p>
                        <p className="text-sm font-bold text-white">{trWeb('web_text.montant_du_par_le_client_5e1fc7', 'Montant dû par le client :')} {formatCurrency(amountDue(deliverWebOrder))}</p>
                        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                            <button onClick={() => setDeliverWebOrder(null)} className="rounded-xl border border-white/10 px-4 py-3 text-sm font-bold text-slate-300 hover:bg-white/10">{trWeb('web_text.retour_e5befb', 'Retour')}</button>
                            <button onClick={() => confirmWebDelivery(false)} className="rounded-xl border border-amber-400/30 px-4 py-3 text-sm font-bold text-amber-200 hover:bg-amber-500/10">{trWeb('web_text.pas_encore_paye_vente_a_credit_6dbd9e', 'Pas encore payé : vente à crédit')}</button>
                            <Button variant="primary" size="md" onClick={() => confirmWebDelivery(true)} className="text-sm">{trWeb('web_text.le_client_a_paye_674eae', 'Le client a payé')}</Button>
                        </div>
                    </div>
                </Modal>
            )}
            {refundOrder && (() => {
                const paidMinor = stripePaidMinor(refundOrder);
                const refundedMinor = stripeRefundedMinor(refundOrder);
                const remainingMinor = stripeRefundRemainingMinor(refundOrder);
                const parsedMinor = refundAmount.trim() ? parseEuroToMinor(refundAmount) : null;
                const isTotal = remainingMinor !== null && parsedMinor === remainingMinor;
                return (
                    <Modal isOpen onClose={() => { if (!refundBusy) setRefundOrder(null); }} title={t('orders.stripe_refund_title', 'Rembourser par Stripe')} maxWidth="md">
                        <div className="space-y-5">
                            <p className="text-sm leading-6 text-slate-300">
                                {t('orders.stripe_refund_intro', 'L’argent repart directement sur le moyen de paiement du client, via Stripe. Un remboursement envoyé ne peut pas être annulé.')}
                            </p>
                            <dl className="space-y-1 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                                {paidMinor !== null && <div className="flex justify-between gap-4"><dt className="text-slate-400">{t('orders.stripe_paid_label', 'Payé en ligne')}</dt><dd className="font-bold text-white">{formatMinorAmount(paidMinor)}</dd></div>}
                                {refundedMinor > 0 && <div className="flex justify-between gap-4"><dt className="text-slate-400">{t('orders.stripe_already_refunded_label', 'Déjà remboursé')}</dt><dd className="font-bold text-white">{formatMinorAmount(refundedMinor)}</dd></div>}
                                {remainingMinor !== null && <div className="flex justify-between gap-4"><dt className="text-slate-400">{t('orders.stripe_remaining_label', 'Reste remboursable')}</dt><dd className="font-bold text-white">{formatMinorAmount(remainingMinor)}</dd></div>}
                            </dl>
                            <label className="flex flex-col gap-1.5">
                                <span className="text-sm font-semibold text-white">{t('orders.stripe_refund_amount_label', 'Montant à rembourser (en euros)')}</span>
                                <span className="flex gap-2">
                                    <input
                                        value={refundAmount}
                                        onChange={(event) => setRefundAmount(event.target.value)}
                                        inputMode="decimal"
                                        autoComplete="off"
                                        placeholder={remainingMinor !== null ? minorToEuroInput(remainingMinor) : '12,34'}
                                        disabled={refundBusy}
                                        className={inputClass}
                                        aria-describedby="stripe-refund-amount-hint"
                                    />
                                    {remainingMinor !== null && (
                                        <button type="button" disabled={refundBusy} onClick={() => setRefundAmount(minorToEuroInput(remainingMinor))} className="shrink-0 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50">
                                            {t('orders.stripe_refund_all', 'Tout rembourser')}
                                        </button>
                                    )}
                                </span>
                                <span id="stripe-refund-amount-hint" className="text-xs leading-5 text-slate-500">
                                    {remainingMinor === null
                                        ? t('orders.stripe_refund_amount_hint_total', 'Laissez vide pour rembourser la totalité du paiement.')
                                        : t('orders.stripe_refund_amount_hint', 'Modifiez le montant pour un remboursement partiel, par exemple pour un article retourné.')}
                                </span>
                            </label>
                            <label className="flex flex-col gap-1.5">
                                <span className="text-sm font-semibold text-white">{t('orders.stripe_refund_reason_label', 'Motif')}</span>
                                <select value={refundReason} onChange={(event) => setRefundReason(event.target.value as StripeRefundReason)} disabled={refundBusy} className={selectClass}>
                                    <option value="requested_by_customer">{t('orders.stripe_refund_reason_customer', 'Demandé par le client')}</option>
                                    <option value="duplicate">{t('orders.stripe_refund_reason_duplicate', 'Paiement en double')}</option>
                                    <option value="fraudulent">{t('orders.stripe_refund_reason_fraudulent', 'Paiement frauduleux')}</option>
                                </select>
                            </label>
                            {refundError && <p role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm font-semibold leading-6 text-rose-100">{refundError}</p>}
                            <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                                <button type="button" onClick={() => setRefundOrder(null)} disabled={refundBusy} className="rounded-xl border border-white/10 px-4 py-3 text-sm font-bold text-slate-300 hover:bg-white/10 disabled:opacity-50">{t('common.cancel', 'Annuler')}</button>
                                <Button variant="primary" size="md" loading={refundBusy} disabled={refundBusy} onClick={() => void submitRefund()} className="text-sm">
                                    {parsedMinor !== null
                                        ? t(isTotal ? 'orders.stripe_refund_submit_total' : 'orders.stripe_refund_submit', isTotal ? 'Rembourser la totalité ({{amount}})' : 'Rembourser {{amount}}', { amount: formatMinorAmount(parsedMinor) })
                                        : t('orders.stripe_refund_submit_total_plain', 'Rembourser la totalité')}
                                </Button>
                            </div>
                        </div>
                    </Modal>
                );
            })()}
            {denkmaShipOrder && (
                <DenkmaShipDialog
                    order={denkmaShipOrder}
                    formatAmount={(amount) => formatCurrency(amount)}
                    onClose={() => setDenkmaShipOrder(null)}
                    onShipped={(updated) => {
                        setDenkmaShipOrder(null);
                        setWebOrders((current) => current.map((item) => (item.order_id === updated.order_id ? updated : item)));
                    }}
                />
            )}
        </div>
    );
}

