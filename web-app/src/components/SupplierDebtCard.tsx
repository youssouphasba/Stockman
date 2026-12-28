'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supplier_orders, supplierOrders, SupplierDebt, OrderItem } from '../services/api';
import { useFeedback } from './ui/Feedback';
import { trWeb, getWebLocale } from '../lib/webText';

/**
 * Dette partagée commerçant ↔ fournisseur (bloc 3).
 * Même facture, même échéance, même payé et même reste des deux côtés.
 * Aucun montant pré-rempli : le paiement exige un montant saisi, et
 * « Marquer payée » confirme le reste exact affiché. Wave et Orange
 * Money n'apparaissent que si le serveur les propose (Sénégal, compte
 * configuré par le propriétaire du compte fournisseur).
 */
type Props = {
    orderId: string;
    role: 'merchant' | 'supplier';
    initialDebt?: SupplierDebt | null;
    items?: OrderItem[];
    orderStatus?: string;
    onChanged?: () => void;
};

const METHOD_LABELS: Record<string, string> = {
    get cash() { return trWeb('web_text.especes_b7679d', 'Espèces'); },
    get wave() { return trWeb('web_text.wave_a24d60', 'Wave'); },
    get orange_money() { return trWeb('web_text.orange_money_578246', 'Orange Money'); },
    get bank_transfer() { return trWeb('web_text.virement_afbaf9', 'Virement'); },
    other: 'Autre moyen',
    get credit_note() { return trWeb('web_text.avoir_8ee247', 'Avoir'); },
};

const fmt = (n?: number) => `${new Intl.NumberFormat(getWebLocale()).format(n || 0)} FCFA`;
const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString(getWebLocale()) : '');

export default function SupplierDebtCard({ orderId, role, initialDebt, items, orderStatus, onChanged }: Props) {
    const { t } = useTranslation();
    const { confirm: confirmDialog, notify } = useFeedback();
    const api = role === 'merchant' ? supplier_orders : supplierOrders;
    const [debt, setDebt] = useState<SupplierDebt | null>(initialDebt || null);
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState('cash');
    const [busy, setBusy] = useState(false);
    const [creditNotes, setCreditNotes] = useState<any[]>([]);
    const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
    const [priceItemId, setPriceItemId] = useState('');
    const [newPrice, setNewPrice] = useState('');

    const reload = useCallback(async () => {
        try {
            setDebt(await api.getDebt(orderId));
            if (role === 'merchant') {
                const notes = await supplier_orders.getCreditNotes(orderId).catch(() => ({ items: [] }));
                setCreditNotes(notes.items || []);
            }
        } catch {
            // La dette reste affichée depuis la commande si le réseau échoue.
        }
    }, [api, orderId, role]);

    useEffect(() => { void reload(); }, [reload]);
    useEffect(() => { if (initialDebt) setDebt(initialDebt); }, [initialDebt]);

    if (!debt) return null;

    const remaining = debt.remaining_amount;
    const canPay = remaining > 0 && debt.payment_status !== 'cancelled';
    const statusLabel = debt.payment_status === 'paid'
        ? t('supplier_debt.paid', 'Payée')
        : debt.payment_status === 'partial'
            ? t('supplier_debt.partial', 'Partiellement payée')
            : debt.payment_status === 'cancelled'
                ? t('supplier_debt.cancelled', 'Annulée')
                : t('supplier_debt.unpaid', 'Impayée');

    async function run(action: () => Promise<any>, success: string) {
        setBusy(true);
        try {
            const result = await action();
            if (result?.debt) setDebt(result.debt);
            setAmount('');
            setNewPrice('');
            await reload();
            onChanged?.();
            notify(success, 'success');
        } catch (err: any) {
            notify(err?.message || t('supplier_debt.error', 'Action impossible pour le moment.'), 'error');
        } finally {
            setBusy(false);
        }
    }

    const parse = (value: string) => {
        const parsed = parseFloat(value.replace(/\s/g, '').replace(',', '.'));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    };

    const pendingChanges = (debt.price_changes || []).filter((c) => c.status === 'pending');
    const canProposePrice = (orderStatus === 'pending' || orderStatus === 'confirmed')
        && !debt.invoice_id && debt.settled_amount === 0 && (items?.length || 0) > 0;

    return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-black text-white">{t('supplier_debt.title', 'Dette partagée')}</h3>
                <span className={`text-sm font-bold ${debt.payment_status === 'paid' ? 'text-emerald-300' : debt.payment_status === 'partial' ? 'text-amber-300' : 'text-slate-300'}`}>
                    {statusLabel}
                </span>
            </div>
            <p className="text-sm text-slate-400">
                {debt.invoice_number
                    ? `${t('supplier_debt.invoice', 'Facture')} ${debt.invoice_number}`
                    : t('supplier_debt.no_invoice', 'Pas encore de facture')}
                {debt.due_date ? ` · ${t('supplier_debt.due', 'Échéance')} ${fmtDate(debt.due_date)}` : ''}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                    [t('supplier_debt.total', 'Total dû'), fmt(debt.total_amount)],
                    [t('supplier_debt.paid_amount', 'Payé'), fmt(debt.paid_amount)],
                    ...(debt.credit_applied_amount > 0
                        ? [[t('supplier_debt.credit_applied', 'Avoirs utilisés'), fmt(debt.credit_applied_amount)]]
                        : []),
                    [t('supplier_debt.remaining', 'Reste à payer'), fmt(remaining)],
                ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-white/10 bg-surface-sunken px-4 py-3">
                        <div className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">{label}</div>
                        <div className="mt-1 font-black text-white">{value}</div>
                    </div>
                ))}
            </div>

            {(debt.payments || []).length > 0 && (
                <div className="space-y-1 text-sm text-slate-400">
                    {debt.payments.map((payment) => (
                        <div key={payment.payment_id}>
                            {fmtDate(payment.paid_at)} · {METHOD_LABELS[payment.method] || payment.method} · {fmt(payment.amount)}
                            {payment.recorded_by_name ? ` · ${payment.recorded_by_name}` : ''}
                        </div>
                    ))}
                </div>
            )}

            {canPay && (
                <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                        {(debt.payment_options || []).map((option) => (
                            <button
                                key={option.method}
                                type="button"
                                onClick={() => setMethod(option.method)}
                                className={`rounded-full border px-4 py-2 text-sm font-bold ${method === option.method ? 'border-primary bg-primary text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                    {(debt.payment_options || [])
                        .filter((option) => option.method === method && (option.phone || option.link || option.merchant_code))
                        .map((option) => (
                            <p key={option.method} className="text-sm text-slate-300">
                                {option.label}{option.name ? ` · ${option.name}` : ''}
                                {option.phone ? ` · ${option.phone}` : ''}
                                {option.merchant_code ? ` · ${t('supplier_debt.merchant_code', 'Code marchand')} ${option.merchant_code}` : ''}
                                {option.link ? (
                                    <> · <a className="font-bold text-primary underline" href={option.link} target="_blank" rel="noreferrer">
                                        {t('supplier_debt.pay_link', 'Lien de paiement')}
                                    </a></>
                                ) : null}
                            </p>
                        ))}
                    <input
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        inputMode="numeric"
                        placeholder={t('supplier_debt.amount_placeholder', 'Montant réellement payé (FCFA)')}
                        className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50"
                    />
                    <div className="flex flex-wrap gap-3">
                        <button
                            type="button" disabled={busy}
                            onClick={() => {
                                const value = parse(amount);
                                if (value === null) {
                                    notify(t('supplier_debt.amount_required', 'Indiquez le montant réellement payé.'), 'error');
                                    return;
                                }
                                void run(() => api.recordPayment(orderId, { amount: value, method }),
                                    t('supplier_debt.payment_recorded', 'Paiement enregistré. Le reste dû est le même des deux côtés.'));
                            }}
                            className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
                        >
                            {t('supplier_debt.record_payment', 'Enregistrer le paiement')}
                        </button>
                        <button
                            type="button" disabled={busy}
                            onClick={async () => {
                                const ok = await confirmDialog(
                                    t('supplier_debt.mark_paid_confirm',
                                        'Confirmer le paiement du reste exact : {{amount}} par {{method}} ?',
                                        { amount: fmt(remaining), method: METHOD_LABELS[method] || method }));
                                if (!ok) return;
                                void run(() => api.markPaid(orderId, { amount: remaining, method }),
                                    t('supplier_debt.marked_paid', 'Commande marquée payée.'));
                            }}
                            className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
                        >
                            {t('supplier_debt.mark_paid', 'Marquer payée')}
                        </button>
                    </div>
                </div>
            )}

            {role === 'merchant' && canPay && creditNotes.length > 0 && (
                <div className="space-y-2">
                    <div className="text-sm font-bold text-white">{t('supplier_debt.credit_notes', 'Avoirs utilisables')}</div>
                    {creditNotes.map((note) => (
                        <div key={note.credit_note_id} className="flex flex-wrap items-center gap-2">
                            <span className="flex-1 text-sm text-slate-300">
                                {t('supplier_debt.credit_available', 'Avoir disponible')} : {fmt(note.available_amount)}
                            </span>
                            <input
                                value={creditAmounts[note.credit_note_id] || ''}
                                onChange={(e) => setCreditAmounts((prev) => ({ ...prev, [note.credit_note_id]: e.target.value }))}
                                inputMode="numeric"
                                placeholder={t('supplier_debt.amount', 'Montant')}
                                className="w-32 rounded-xl border border-white/10 bg-surface-sunken px-3 py-2 text-white outline-none focus:border-primary/50"
                            />
                            <button
                                type="button" disabled={busy}
                                onClick={() => {
                                    const value = parse(creditAmounts[note.credit_note_id] || '');
                                    if (value === null) {
                                        notify(t('supplier_debt.amount_required', 'Indiquez le montant à utiliser.'), 'error');
                                        return;
                                    }
                                    void run(() => supplier_orders.applyCreditNote(orderId, note.credit_note_id, value),
                                        t('supplier_debt.credit_applied_done', 'Avoir utilisé sur cette commande.'));
                                }}
                                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
                            >
                                {t('supplier_debt.use_credit', 'Utiliser')}
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {pendingChanges.map((change) => (
                <div key={change.change_id} className="space-y-2">
                    <p className="text-sm text-slate-300">
                        {t('supplier_debt.price_proposal', 'Prix proposé')} : {change.product_name || ''}{' '}
                        {fmt(change.old_unit_price)} → {fmt(change.new_unit_price)}
                        {change.proposed_by_name ? ` · ${change.proposed_by_name}` : ''}
                    </p>
                    {change.proposed_by_role !== role ? (
                        <div className="flex gap-3">
                            <button type="button" disabled={busy}
                                onClick={() => void run(() => api.decidePrice(orderId, change.change_id, true),
                                    t('supplier_debt.price_accepted', 'Nouveau prix accepté et tracé.'))}
                                className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
                                {t('supplier_debt.accept_price', 'Accepter le prix')}
                            </button>
                            <button type="button" disabled={busy}
                                onClick={() => void run(() => api.decidePrice(orderId, change.change_id, false),
                                    t('supplier_debt.price_rejected', 'Proposition de prix refusée.'))}
                                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
                                {t('supplier_debt.reject_price', 'Refuser')}
                            </button>
                        </div>
                    ) : (
                        <p className="text-sm text-slate-400">
                            {t('supplier_debt.waiting_agreement', "En attente de l'accord de l'autre côté.")}
                        </p>
                    )}
                </div>
            ))}

            {(debt.price_changes || []).filter((c) => c.status !== 'pending').map((change) => (
                <p key={change.change_id} className="text-sm text-slate-400">
                    {change.product_name || ''} : {fmt(change.old_unit_price)} → {fmt(change.new_unit_price)} ·{' '}
                    {change.status === 'accepted'
                        ? t('supplier_debt.price_agreed', 'accord tracé')
                        : t('supplier_debt.price_refused', 'refusé')}
                    {change.decided_by_name ? ` · ${change.decided_by_name}` : ''}
                </p>
            ))}

            {canProposePrice && pendingChanges.length === 0 && (
                <div className="space-y-3">
                    <div className="text-sm font-bold text-white">
                        {t('supplier_debt.change_price', "Modifier un prix unitaire (accord de l'autre côté)")}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {(items || []).map((item) => (
                            <button key={item.item_id} type="button" onClick={() => setPriceItemId(item.item_id)}
                                className={`rounded-full border px-4 py-2 text-sm font-bold ${priceItemId === item.item_id ? 'border-primary bg-primary text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}>
                                {item.product_name || item.product_id} · {fmt(item.unit_price)}
                            </button>
                        ))}
                    </div>
                    <input
                        value={newPrice}
                        onChange={(e) => setNewPrice(e.target.value)}
                        inputMode="numeric"
                        placeholder={t('supplier_debt.new_unit_price', 'Nouveau prix unitaire convenu (FCFA)')}
                        className="w-full rounded-xl border border-white/10 bg-surface-sunken px-4 py-3 text-white outline-none focus:border-primary/50"
                    />
                    <button type="button" disabled={busy}
                        onClick={() => {
                            const value = parseFloat(newPrice.replace(/\s/g, '').replace(',', '.'));
                            if (!priceItemId || !Number.isFinite(value) || value < 0) {
                                notify(t('supplier_debt.price_required', 'Choisissez la ligne et indiquez le nouveau prix unitaire.'), 'error');
                                return;
                            }
                            void run(() => api.proposePrice(orderId, priceItemId, value),
                                t('supplier_debt.price_proposed', "Proposition envoyée : l'autre côté doit l'accepter."));
                        }}
                        className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
                        {t('supplier_debt.propose_price', 'Proposer ce prix')}
                    </button>
                </div>
            )}
        </div>
    );
}
