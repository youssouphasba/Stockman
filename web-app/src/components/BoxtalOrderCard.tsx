'use client';

// Carte livraison Boxtal d'une commande : offre choisie par le client, destination, frais,
// état, suivi et étiquette. Les gestes créent l'étiquette (ou le retour) sur le compte
// Boxtal du commerçant, actualisent le suivi ou annulent l'expédition avant le départ.
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { ecommerce as ecommerceApi } from '../services/api';
import {
    boxtalDelivery,
    boxtalDestination,
    boxtalState,
    canCancelBoxtal,
    canCreateBoxtalReturn,
    canShipWithBoxtal,
    decimalInput,
    parseDecimal,
} from '../lib/boxtalShipping';
import { useFeedback } from './ui/Feedback';
import Field, { inputClass } from './ui/Field';
import Modal from './Modal';

export default function BoxtalOrderCard({ order, formatAmount, onUpdated }: {
    order: any;
    formatAmount: (amount: number) => string;
    onUpdated: (order: any) => void;
}) {
    const { t } = useTranslation();
    const { confirm: confirmDialog, notify } = useFeedback();
    const delivery = boxtalDelivery(order);
    const [modalKind, setModalKind] = useState<'ship' | 'return' | null>(null);
    const [dims, setDims] = useState({ weight_kg: '', length_cm: '', width_cm: '', height_cm: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (!delivery) return null;
    const state = boxtalState(delivery);
    const fee = order.delivery_fee ?? delivery.fee ?? 0;
    const lastEvent = (delivery.events || []).filter((event) => event.label || event.message).slice(-1)[0];
    const buttonClass = 'rounded-xl border border-white/25 bg-white/5 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:border-primary/60 hover:bg-primary/10 disabled:opacity-50';

    // Les actions renvoient la commande mise à jour, parfois enveloppée ; sinon elle est relue.
    async function applyResult(result: any) {
        const updated = result?.order?.order_id ? result.order : result?.order_id ? result : await ecommerceApi.getOrder(order.order_id);
        onUpdated(updated);
        return updated;
    }

    async function openLabel() {
        try {
            const url = delivery?.label_url || (await ecommerceApi.getBoxtalLabel(order.order_id)).label_url;
            if (!url) throw new Error(t('boxtal_ship.label_error'));
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch (err: any) {
            notify(err?.message || t('boxtal_ship.label_error'), 'error');
        }
    }

    async function refresh() {
        try {
            await applyResult(await ecommerceApi.refreshBoxtal(order.order_id));
        } catch (err: any) {
            notify(err?.message || t('boxtal_ship.refresh_error'), 'error');
        }
    }

    async function cancelShipment() {
        if (!(await confirmDialog(`${t('boxtal_ship.cancel_title')} ${t('boxtal_ship.cancel_desc')}`))) return;
        try {
            await applyResult(await ecommerceApi.cancelBoxtal(order.order_id));
            notify(t('boxtal_ship.cancelled'), 'success');
        } catch (err: any) {
            notify(err?.message || t('boxtal_ship.cancel_error'), 'error');
        }
    }

    function openModal(kind: 'ship' | 'return') {
        setDims({
            weight_kg: decimalInput(delivery?.parcel?.weight_kg),
            length_cm: decimalInput(delivery?.parcel?.length_cm),
            width_cm: decimalInput(delivery?.parcel?.width_cm),
            height_cm: decimalInput(delivery?.parcel?.height_cm),
        });
        setError(null);
        setModalKind(kind);
    }

    async function submitModal(event: React.FormEvent) {
        event.preventDefault();
        if (!modalKind || busy) return;
        const payload = {
            weight_kg: parseDecimal(dims.weight_kg),
            length_cm: parseDecimal(dims.length_cm),
            width_cm: parseDecimal(dims.width_cm),
            height_cm: parseDecimal(dims.height_cm),
        };
        if (Object.values(payload).some((value) => value === null || value <= 0)) {
            setError(t('boxtal_ship.invalid_dimensions'));
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const data = payload as { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };
            const result = modalKind === 'ship'
                ? await ecommerceApi.shipWithBoxtal(order.order_id, data)
                : await ecommerceApi.returnWithBoxtal(order.order_id, data);
            await applyResult(result);
            setModalKind(null);
            notify(t(modalKind === 'ship' ? 'boxtal_ship.label_created' : 'boxtal_ship.return_created'), 'success');
        } catch (err: any) {
            setError(err?.message || t(modalKind === 'ship' ? 'boxtal_ship.ship_error' : 'boxtal_ship.return_error'));
        } finally {
            setBusy(false);
        }
    }

    const dimField = (label: string, field: keyof typeof dims) => (
        <Field label={label}>
            <input
                value={dims[field]}
                onChange={(event) => setDims((current) => ({ ...current, [field]: event.target.value }))}
                inputMode="decimal"
                className={inputClass}
            />
        </Field>
    );

    return (
        <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/10 p-4 text-sm">
            <p className="font-bold text-white">{t('boxtal_ship.title')}</p>
            <div className="mt-1 space-y-1 text-slate-200">
                {delivery.offer_label && <p>{t('boxtal_ship.offer', { offer: delivery.offer_label })}</p>}
                <p>{boxtalDestination(delivery)}</p>
                <p>{fee > 0 ? t('boxtal_ship.fee', { amount: formatAmount(fee) }) : t('boxtal_ship.fee_free')}</p>
                <p className={`font-bold ${state.tone === 'success' ? 'text-emerald-300' : state.tone === 'warning' ? 'text-amber-200' : 'text-white'}`}>{state.label}</p>
                {delivery.tracking_code && <p>{t('boxtal_ship.tracking', { code: delivery.tracking_code })}</p>}
                {(delivery.tracking_code || delivery.tracking_url) && <p>{t('boxtal_ship.customer_tracking_email')}</p>}
                {lastEvent && <p>{lastEvent.label || lastEvent.message}</p>}
                {delivery.return?.tracking_code && <p>{t('boxtal_ship.return_tracking', { code: delivery.return.tracking_code })}</p>}
                {delivery.error && <p className="text-rose-300">{delivery.error}</p>}
                {delivery.return?.error && <p className="text-rose-300">{delivery.return.error}</p>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                {canShipWithBoxtal(order) && (
                    <button type="button" onClick={() => openModal('ship')} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:opacity-90">
                        {t('boxtal_ship.create_label')}
                    </button>
                )}
                {delivery.status !== 'cancelled' && (delivery.label_url || delivery.status === 'label_created' || delivery.boxtal_order_id) && (
                    <button type="button" onClick={() => void openLabel()} className={buttonClass}>{t('boxtal_ship.open_label')}</button>
                )}
                {delivery.status !== 'cancelled' && delivery.tracking_url && (
                    <a href={delivery.tracking_url} target="_blank" rel="noopener noreferrer" className={buttonClass}>{t('boxtal_ship.tracking_link')}</a>
                )}
                {delivery.status !== 'cancelled' && (
                    <button type="button" onClick={() => void refresh()} className={buttonClass}>{t('boxtal_ship.refresh')}</button>
                )}
                {canCreateBoxtalReturn(order) && (
                    <button type="button" onClick={() => openModal('return')} className={buttonClass}>{t('boxtal_ship.create_return')}</button>
                )}
                {delivery.return?.tracking_url && (
                    <a href={delivery.return.tracking_url} target="_blank" rel="noopener noreferrer" className={buttonClass}>{t('boxtal_ship.tracking_link')}</a>
                )}
                {delivery.return?.label_url && (
                    <a href={delivery.return.label_url} target="_blank" rel="noopener noreferrer" className={buttonClass}>{t('boxtal_ship.open_return')}</a>
                )}
                {canCancelBoxtal(order) && (
                    <button type="button" onClick={() => void cancelShipment()} className="rounded-xl border border-rose-400/50 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/20">
                        {t('boxtal_ship.cancel_shipment')}
                    </button>
                )}
            </div>

            {modalKind && (
                <Modal isOpen onClose={() => { if (!busy) setModalKind(null); }} title={t(modalKind === 'ship' ? 'boxtal_ship.ship_title' : 'boxtal_ship.return_title')} maxWidth="md">
                    <form onSubmit={(event) => void submitModal(event)} className="space-y-5">
                        <p className="text-sm leading-6 text-slate-300">{t(modalKind === 'ship' ? 'boxtal_ship.ship_desc' : 'boxtal_ship.return_desc')}</p>
                        <div className="grid gap-4 sm:grid-cols-2">
                            {dimField(t('boxtal_ship.weight_kg'), 'weight_kg')}
                            {dimField(t('boxtal_ship.length_cm'), 'length_cm')}
                            {dimField(t('boxtal_ship.width_cm'), 'width_cm')}
                            {dimField(t('boxtal_ship.height_cm'), 'height_cm')}
                        </div>
                        {error && <p role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm font-semibold leading-6 text-rose-100">{error}</p>}
                        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                            <button type="button" disabled={busy} onClick={() => setModalKind(null)} className="rounded-xl border border-white/10 px-4 py-3 text-sm font-bold text-slate-300 hover:bg-white/10 disabled:opacity-50">{t('boxtal_ship.cancel')}</button>
                            <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                {t(modalKind === 'ship' ? 'boxtal_ship.confirm_ship' : 'boxtal_ship.confirm_return')}
                            </button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}
