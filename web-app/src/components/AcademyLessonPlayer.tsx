'use client';

import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    BookOpen,
    Calculator,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    HelpCircle,
    Lightbulb,
    Sparkles,
    XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ac, activeLocale } from '@/lib/i18nText';

function fmt(n: number): string {
    if (!Number.isFinite(n)) return '0';
    return Math.round(n).toLocaleString(activeLocale());
}

function InteractiveCalculator({ type }: { type: string }) {
    // 1. Marge & Remise
    const [buyPrice, setBuyPrice] = useState(1500);
    const [transportPerUnit, setTransportPerUnit] = useState(0);
    const [sellPrice, setSellPrice] = useState(2000);
    const [discount, setDiscount] = useState(300);

    // 2. Stock minimum
    const [dailySales, setDailySales] = useState(5);
    const [deliveryDays, setDeliveryDays] = useState(3);
    const [safetyStock, setSafetyStock] = useState(3);

    // 3. Clôture de caisse
    const [openingFloat, setOpeningFloat] = useState(20000);
    const [cashSales, setCashSales] = useState(85000);
    const [cashExpenses, setCashExpenses] = useState(5000);
    const [countedCash, setCountedCash] = useState(100000);

    // 4. Prix d'achat moyen (CMP)
    const [oldQty, setOldQty] = useState(10);
    const [oldCost, setOldCost] = useState(1000);
    const [newQty, setNewQty] = useState(10);
    const [newCost, setNewCost] = useState(1400);

    // 5. Impact crédits clients
    const [creditClients, setCreditClients] = useState(15);
    const [avgDebt, setAvgDebt] = useState(40000);

    // 6. Vrai bénéfice vs ventes
    const [monthSales, setMonthSales] = useState(1000000);
    const [costOfGoods, setCostOfGoods] = useState(750000);
    const [monthExpenses, setMonthExpenses] = useState(150000);

    // 7. Niveau 2 — Rotation du stock & capital immobilisé
    const [rotStockQty, setRotStockQty] = useState(60);
    const [rotUnitCost, setRotUnitCost] = useState(2500);
    const [rotDailySales, setRotDailySales] = useState(1);

    // 8. Niveau 2 — Compte de résultat complet & seuil de rentabilité
    const [pnlSales, setPnlSales] = useState(2500000);
    const [pnlCogs, setPnlCogs] = useState(1800000);
    const [pnlLosses, setPnlLosses] = useState(40000);
    const [pnlCharges, setPnlCharges] = useState(350000);

    // 9. Niveau 2 — Quantité exacte à commander fournisseur + budget
    const [roDaily, setRoDaily] = useState(6);
    const [roLeadDays, setRoLeadDays] = useState(2);
    const [roCycleDays, setRoCycleDays] = useState(7);
    const [roSafety, setRoSafety] = useState(6);
    const [roCurrent, setRoCurrent] = useState(14);
    const [roUnitCost, setRoUnitCost] = useState(1500);

    // 10. Niveau 2 — Promo anti-gaspillage avant péremption
    const [expQty, setExpQty] = useState(20);
    const [expCost, setExpCost] = useState(800);
    const [expPrice, setExpPrice] = useState(1000);
    const [expNormalSold, setExpNormalSold] = useState(4);
    const [expPromoPrice, setExpPromoPrice] = useState(750);

    // 11. Niveau 2 — Comparateur de rentabilité 2 boutiques (Niveau 3)
    const [aSales, setASales] = useState(3000000);
    const [aCogs, setACogs] = useState(2250000);
    const [aLosses, setALosses] = useState(90000);
    const [aCharges, setACharges] = useState(500000);
    const [bSales, setBSales] = useState(1800000);
    const [bCogs, setBCogs] = useState(1260000);
    const [bLosses, setBLosses] = useState(15000);
    const [bCharges, setBCharges] = useState(250000);

    // 12. Niveau 2 — Fuites de marge (pertes de stock + remises)
    const [mlSales, setMlSales] = useState(2000000);
    const [mlMarginPct, setMlMarginPct] = useState(25);
    const [mlDiscountPct, setMlDiscountPct] = useState(4);
    const [mlLosses, setMlLosses] = useState(60000);
    const [mlCharges, setMlCharges] = useState(250000);

    // 13. Niveau 3 — Entonnoir E-com
    const [ecVisitors, setEcVisitors] = useState(1000);
    const [ecCartPct, setEcCartPct] = useState(12);
    const [ecCheckoutPct, setEcCheckoutPct] = useState(30);
    const [ecAvgOrder, setEcAvgOrder] = useState(12000);

    // 14. Niveau 3 — Retour sur fidélisation CRM
    const [lyClients, setLyClients] = useState(80);
    const [lyExtraVisits, setLyExtraVisits] = useState(1);
    const [lyBasket, setLyBasket] = useState(5000);
    const [lyMarginPct, setLyMarginPct] = useState(25);
    const [lyRewardPct, setLyRewardPct] = useState(4);

    // 15. Niveau 3 — TVA B2B (HT / TVA / TTC)
    const [vatHt, setVatHt] = useState(500000);
    const [vatRate, setVatRate] = useState(18);

    // 16. Niveau 3 — Capacité de remboursement bancaire
    const [lnAmount, setLnAmount] = useState(1500000);
    const [lnMonths, setLnMonths] = useState(18);
    const [lnRateYear, setLnRateYear] = useState(12);
    const [lnNetProfit, setLnNetProfit] = useState(300000);

    const inputClass =
        'mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-sm font-semibold text-[var(--foreground)]';

    if (type === 'margin_discount') {
        const realCost = Math.max(0, buyPrice) + Math.max(0, transportPerUnit);
        const normalGain = sellPrice - realCost;
        const finalPrice = Math.max(0, sellPrice - Math.max(0, discount));
        const finalGain = finalPrice - realCost;
        const pctOfPrice = sellPrice > 0 ? Math.round((normalGain / sellPrice) * 100) : 0;
        const loss = finalGain < 0;
        const zeroGain = finalGain === 0;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.purchase_price_fcfa')}</label>
                        <input type="number" min={0} value={buyPrice} onChange={(e) => setBuyPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.transport_per_unit')}</label>
                        <input type="number" min={0} value={transportPerUnit} onChange={(e) => setTransportPerUnit(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.selling_price_fcfa')}</label>
                        <input type="number" min={0} value={sellPrice} onChange={(e) => setSellPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.discount_given')}</label>
                        <input type="number" min={0} value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.true_cost')}</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(realCost)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.gain_without_discount')}</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--success)]">{fmt(normalGain)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{pctOfPrice}{ac('lesson.percent_of_price')}</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            loss
                                ? 'border-rose-500/45 bg-rose-500/10'
                                : zeroGain
                                ? 'border-amber-500/45 bg-amber-500/10'
                                : 'border-emerald-500/40 bg-emerald-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.gain_after_discount')}</div>
                        <div className={`mt-1 text-base font-extrabold ${loss ? 'text-[var(--danger)]' : zeroGain ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
                            {fmt(finalGain)} FCFA
                        </div>
                    </div>
                </div>
                {loss ? (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-[var(--danger)]">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        <span>{ac('lesson.selling_at_loss', { price: fmt(finalPrice), loss: fmt(Math.abs(finalGain)) })}</span>
                    </div>
                ) : discount > 0 && normalGain > 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                        {ac('lesson.discount_removes_gain', { discount: fmt(discount), percent: Math.min(100, Math.round((discount / normalGain) * 100)) })}
                    </p>
                ) : null}
            </div>
        );
    }

    if (type === 'min_stock') {
        const duringDelivery = Math.max(0, dailySales) * Math.max(0, deliveryDays);
        const minStock = duringDelivery + Math.max(0, safetyStock);
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.sales_per_day')}</label>
                        <input type="number" min={0} value={dailySales} onChange={(e) => setDailySales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.delivery_days')}</label>
                        <input type="number" min={0} value={deliveryDays} onChange={(e) => setDeliveryDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.safety_plus')}</label>
                        <input type="number" min={0} value={safetyStock} onChange={(e) => setSafetyStock(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                    <div className="text-xs text-[var(--text-secondary)]">
                        {ac('lesson.need_during_delivery', { need: fmt(duringDelivery), safety: fmt(safetyStock) })}
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--success)]">
                        {ac('lesson.minimum_stock', { count: fmt(minStock) })}
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'cash_close') {
        const expected = openingFloat + cashSales - cashExpenses;
        const diff = countedCash - expected;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.morning_float')}</label>
                        <input type="number" min={0} value={openingFloat} onChange={(e) => setOpeningFloat(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.cash_sales_day')}</label>
                        <input type="number" min={0} value={cashSales} onChange={(e) => setCashSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.drawer_expenses')}</label>
                        <input type="number" min={0} value={cashExpenses} onChange={(e) => setCashExpenses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.counted_evening')}</label>
                        <input type="number" min={0} value={countedCash} onChange={(e) => setCountedCash(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div
                    className={`rounded-xl border p-4 ${
                        diff === 0
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-amber-500/45 bg-amber-500/10'
                    }`}
                >
                    <div className="text-xs text-[var(--text-secondary)]">
                        {ac('lesson.expected_drawer', { amount: fmt(expected) })}
                    </div>
                    <div className={`mt-1 text-lg font-extrabold ${diff === 0 ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`}>
                        {diff === 0
                            ? ac('lesson.drawer_exact')
                            : diff < 0
                            ? ac('lesson.drawer_missing', { amount: fmt(Math.abs(diff)) })
                            : ac('lesson.drawer_extra', { amount: fmt(diff) })}
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'avg_cost') {
        const totalQty = Math.max(0, oldQty) + Math.max(0, newQty);
        const totalVal = Math.max(0, oldQty) * Math.max(0, oldCost) + Math.max(0, newQty) * Math.max(0, newCost);
        const cmp = totalQty > 0 ? totalVal / totalQty : 0;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.old_stock')}</label>
                        <input type="number" min={0} value={oldQty} onChange={(e) => setOldQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.old_purchase_price')}</label>
                        <input type="number" min={0} value={oldCost} onChange={(e) => setOldCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.new_delivery_qty')}</label>
                        <input type="number" min={0} value={newQty} onChange={(e) => setNewQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.new_purchase_price')}</label>
                        <input type="number" min={0} value={newCost} onChange={(e) => setNewCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                    <div className="text-xs text-[var(--text-secondary)]">
                        {ac('lesson.total_value', { amount: fmt(totalVal), count: fmt(totalQty) })}
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--success)]">
                        {ac('lesson.new_average_purchase_price', { amount: fmt(cmp) })}
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'credit_impact') {
        const totalLocked = Math.max(0, creditClients) * Math.max(0, avgDebt);
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.credit_customers')}</label>
                        <input type="number" min={0} value={creditClients} onChange={(e) => setCreditClients(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.average_debt')}</label>
                        <input type="number" min={0} value={avgDebt} onChange={(e) => setAvgDebt(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                    <div className="mt-1 text-xl font-extrabold text-[var(--warning)]">{ac('lesson.money_outside', { amount: fmt(totalLocked) })}</div>
                </div>
            </div>
        );
    }

    if (type === 'stock_rotation') {
        const capitalLocked = Math.max(0, rotStockQty) * Math.max(0, rotUnitCost);
        const daysOfStock = rotDailySales > 0 ? Math.round(Math.max(0, rotStockQty) / rotDailySales) : 0;
        const slow = daysOfStock >= 45 || rotDailySales <= 0;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.stock_quantity')}</label>
                        <input type="number" min={0} value={rotStockQty} onChange={(e) => setRotStockQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.purchase_price_fcfa')}</label>
                        <input type="number" min={0} value={rotUnitCost} onChange={(e) => setRotUnitCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.sales_per_day')}</label>
                        <input type="number" min={0} step="0.5" value={rotDailySales} onChange={(e) => setRotDailySales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.money_on_shelf')}</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(capitalLocked)} FCFA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3.5 ${
                            slow ? 'border-amber-500/45 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.estimated_sell_duration')}</div>
                        <div className={`mt-1 text-lg font-extrabold ${slow ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
                            {rotDailySales > 0 ? ac('lesson.days_count', { count: fmt(daysOfStock) }) : ac('lesson.dormant_stock')}
                        </div>
                    </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    {slow
                        ? ac('lesson.slow_stock_advice')
                        : ac('lesson.good_rotation')}
                </p>
            </div>
        );
    }

    if (type === 'full_pnl') {
        const grossMargin = pnlSales - pnlCogs;
        const marginRate = pnlSales > 0 ? grossMargin / pnlSales : 0;
        const netResult = grossMargin - Math.max(0, pnlLosses) - Math.max(0, pnlCharges);
        const breakEvenMonth = marginRate > 0 ? (Math.max(0, pnlCharges) + Math.max(0, pnlLosses)) / marginRate : 0;
        const breakEvenDay = breakEvenMonth / 26;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.month_sales')}</label>
                        <input type="number" min={0} value={pnlSales} onChange={(e) => setPnlSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.cogs')}</label>
                        <input type="number" min={0} value={pnlCogs} onChange={(e) => setPnlCogs(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.stock_losses')}</label>
                        <input type="number" min={0} value={pnlLosses} onChange={(e) => setPnlLosses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.fixed_charges')}</label>
                        <input type="number" min={0} value={pnlCharges} onChange={(e) => setPnlCharges(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.gross_margin')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(grossMargin)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{Math.round(marginRate * 100)}{ac('lesson.percent_revenue')}</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            netResult >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.net_profit')}</div>
                        <div className={`mt-1 text-sm font-extrabold ${netResult >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(netResult)} FCFA
                        </div>
                    </div>
                    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.minimum_daily_goal')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--primary)]">{fmt(breakEvenDay)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(breakEvenMonth)} {ac('lesson.per_month')}</div>
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'reorder_qty') {
        const coverDays = Math.max(0, roLeadDays) + Math.max(0, roCycleDays);
        const targetStock = Math.max(0, roDaily) * coverDays + Math.max(0, roSafety);
        const qtyToOrder = Math.max(0, Math.ceil(targetStock - Math.max(0, roCurrent)));
        const budget = qtyToOrder * Math.max(0, roUnitCost);
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.sales_per_day')}</label>
                        <input type="number" min={0} value={roDaily} onChange={(e) => setRoDaily(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.delivery_delay_days')}</label>
                        <input type="number" min={0} value={roLeadDays} onChange={(e) => setRoLeadDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.order_every_days')}</label>
                        <input type="number" min={0} value={roCycleDays} onChange={(e) => setRoCycleDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.safety_plus')}</label>
                        <input type="number" min={0} value={roSafety} onChange={(e) => setRoSafety(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.current_stock')}</label>
                        <input type="number" min={0} value={roCurrent} onChange={(e) => setRoCurrent(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.purchase_price_fcfa')}</label>
                        <input type="number" min={0} value={roUnitCost} onChange={(e) => setRoUnitCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
                        <div className="mt-1 text-xl font-extrabold text-[var(--success)]">{ac('lesson.quantity_to_order', { days: coverDays, count: fmt(qtyToOrder) })}</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.supplier_budget')}</div>
                        <div className="mt-1 text-xl font-extrabold text-[var(--foreground)]">{fmt(budget)} FCFA</div>
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'expiry_promo') {
        const qty = Math.max(0, expQty);
        const normalSold = Math.min(qty, Math.max(0, expNormalSold));
        const thrownAway = Math.max(0, qty - normalSold);
        const cashNoPromo = normalSold * Math.max(0, expPrice);
        const cashPromo = qty * Math.max(0, expPromoPrice);
        const savedCash = cashPromo - cashNoPromo;
        const lotCost = qty * Math.max(0, expCost);
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.expiring_items')}</label>
                        <input type="number" min={0} value={expQty} onChange={(e) => setExpQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.purchase_price')}</label>
                        <input type="number" min={0} value={expCost} onChange={(e) => setExpCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.normal_price')}</label>
                        <input type="number" min={0} value={expPrice} onChange={(e) => setExpPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.sold_without_promo')}</label>
                        <input type="number" min={0} max={qty} value={expNormalSold} onChange={(e) => setExpNormalSold(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.proposed_promo_price')}</label>
                        <input type="number" min={0} value={expPromoPrice} onChange={(e) => setExpPromoPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
                        <div className="mt-1 text-sm font-extrabold text-[var(--danger)]">{ac('lesson.without_promo_thrown', { count: thrownAway, amount: fmt(cashNoPromo) })}</div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{ac('lesson.with_promo_sold', { count: qty, amount: fmt(cashPromo) })}</div>
                    </div>
                    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.extra_cash_saved')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--primary)]">
                            {savedCash >= 0 ? `+${fmt(savedCash)}` : fmt(savedCash)} FCFA
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">{ac('lesson.batch_cost', { amount: fmt(lotCost) })}</div>
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'store_compare') {
        const netA = aSales - aCogs - aLosses - aCharges;
        const netB = bSales - bCogs - bLosses - bCharges;
        const pctA = aSales > 0 ? Math.round((netA / aSales) * 100) : 0;
        const pctB = bSales > 0 ? Math.round((netB / bSales) * 100) : 0;
        const winner = netA > netB ? ac('lesson.shop_a') : netB > netA ? ac('lesson.shop_b') : ac('lesson.tie');
        return (
            <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">{ac('lesson.shop_a_example')}</div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.monthly_revenue')}</label>
                                <input type="number" min={0} value={aSales} onChange={(e) => setASales(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.purchase_cost')}</label>
                                <input type="number" min={0} value={aCogs} onChange={(e) => setACogs(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.stock_losses_short')}</label>
                                <input type="number" min={0} value={aLosses} onChange={(e) => setALosses(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.rent_charges')}</label>
                                <input type="number" min={0} value={aCharges} onChange={(e) => setACharges(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                        </div>
                        <div className={`pt-1 text-sm font-extrabold ${netA >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {ac('lesson.net_profit_summary', { amount: fmt(netA), percent: pctA })}
                        </div>
                    </div>
                    <div className="space-y-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">{ac('lesson.shop_b_example')}</div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.monthly_revenue')}</label>
                                <input type="number" min={0} value={bSales} onChange={(e) => setBSales(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.purchase_cost')}</label>
                                <input type="number" min={0} value={bCogs} onChange={(e) => setBCogs(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.stock_losses_short')}</label>
                                <input type="number" min={0} value={bLosses} onChange={(e) => setBLosses(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">{ac('lesson.rent_charges')}</label>
                                <input type="number" min={0} value={bCharges} onChange={(e) => setBCharges(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                        </div>
                        <div className={`pt-1 text-sm font-extrabold ${netB >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {ac('lesson.net_profit_summary', { amount: fmt(netB), percent: pctB })}
                        </div>
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs font-semibold text-[var(--foreground)]">
                    {ac('lesson.most_profitable', { winner, amount: fmt(Math.abs(netA - netB)) })}
                </div>
            </div>
        );
    }

    if (type === 'margin_leaks') {
        const sales = Math.max(0, mlSales);
        const theoreticalMargin = sales * (Math.max(0, mlMarginPct) / 100);
        const discountsLost = sales * (Math.max(0, mlDiscountPct) / 100);
        const stockLosses = Math.max(0, mlLosses);
        const totalLeaksMonth = discountsLost + stockLosses;
        const totalLeaksYear = totalLeaksMonth * 12;
        const remainingNet = theoreticalMargin - totalLeaksMonth - Math.max(0, mlCharges);
        const extraSalesNeeded = mlMarginPct > 0 ? totalLeaksMonth / (mlMarginPct / 100) : 0;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.monthly_revenue_fcfa')}</label>
                        <input type="number" min={0} value={mlSales} onChange={(e) => setMlSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.average_gross_margin')}</label>
                        <input type="number" min={0} max={100} value={mlMarginPct} onChange={(e) => setMlMarginPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.average_discounts')}</label>
                        <input type="number" min={0} max={100} value={mlDiscountPct} onChange={(e) => setMlDiscountPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.monthly_stock_losses')}</label>
                        <input type="number" min={0} value={mlLosses} onChange={(e) => setMlLosses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.monthly_fixed_charges')}</label>
                        <input type="number" min={0} value={mlCharges} onChange={(e) => setMlCharges(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.theoretical_margin')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(theoreticalMargin)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.leaks')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(totalLeaksMonth)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(totalLeaksYear)} {ac('lesson.per_year')}</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            remainingNet >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.remaining_net_profit')}</div>
                        <div className={`mt-1 text-sm font-extrabold ${remainingNet >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(remainingNet)} FCFA
                        </div>
                    </div>
                </div>
                {totalLeaksMonth > 0 && mlMarginPct > 0 && (
                    <p className="text-xs text-[var(--text-secondary)]">
                        {ac('lesson.compensate_leaks', { amount: fmt(totalLeaksMonth), sales: fmt(extraSalesNeeded) })}
                    </p>
                )}
            </div>
        );
    }

    if (type === 'ecom_funnel') {
        const visitors = Math.max(0, ecVisitors);
        const carts = Math.round(visitors * (Math.max(0, ecCartPct) / 100));
        const orders = Math.round(carts * (Math.max(0, ecCheckoutPct) / 100));
        const monthlyRev = orders * Math.max(0, ecAvgOrder);
        const convRate = visitors > 0 ? ((orders / visitors) * 100).toFixed(1) : '0.0';
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.visitors_month')}</label>
                        <input type="number" min={0} value={ecVisitors} onChange={(e) => setEcVisitors(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.add_to_cart_percent')}</label>
                        <input type="number" min={0} max={100} value={ecCartPct} onChange={(e) => setEcCartPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.orders_per_cart')}</label>
                        <input type="number" min={0} max={100} value={ecCheckoutPct} onChange={(e) => setEcCheckoutPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.average_cart')}</label>
                        <input type="number" min={0} value={ecAvgOrder} onChange={(e) => setEcAvgOrder(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.carts_created')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(carts)}</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{ac('lesson.orders_month', { count: fmt(orders) })}</div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.ecom_monthly_revenue')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{fmt(monthlyRev)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(monthlyRev * 12)} {ac('lesson.per_year')}</div>
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'loyalty_roi') {
        const extraSales = Math.max(0, lyClients) * Math.max(0, lyExtraVisits) * Math.max(0, lyBasket);
        const extraMargin = extraSales * (Math.max(0, lyMarginPct) / 100);
        const rewardCost = extraSales * (Math.max(0, lyRewardPct) / 100);
        const netLoyaltyGain = extraMargin - rewardCost;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.active_loyal_customers')}</label>
                        <input type="number" min={0} value={lyClients} onChange={(e) => setLyClients(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.extra_visits_month')}</label>
                        <input type="number" min={0} step="0.5" value={lyExtraVisits} onChange={(e) => setLyExtraVisits(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.average_cart')}</label>
                        <input type="number" min={0} value={lyBasket} onChange={(e) => setLyBasket(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.gross_margin_percent')}</label>
                        <input type="number" min={0} max={100} value={lyMarginPct} onChange={(e) => setLyMarginPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.reward_cost')}</label>
                        <input type="number" min={0} max={100} value={lyRewardPct} onChange={(e) => setLyRewardPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.generated_margin')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(extraMargin)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.reward_costs')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(rewardCost)} FCFA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            netLoyaltyGain >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.net_loyalty_gain')}</div>
                        <div className={`mt-1 text-sm font-extrabold ${netLoyaltyGain >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(netLoyaltyGain)} FCFA {ac('lesson.per_month')}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (type === 'vat_b2b') {
        const ht = Math.max(0, vatHt);
        const vatAmount = ht * (Math.max(0, vatRate) / 100);
        const ttc = ht + vatAmount;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.amount_excl_tax')}</label>
                        <input type="number" min={0} value={vatHt} onChange={(e) => setVatHt(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.vat_rate')}</label>
                        <input type="number" min={0} max={50} value={vatRate} onChange={(e) => setVatRate(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.true_revenue_excl_tax')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{fmt(ht)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.vat_collected')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(vatAmount)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.total_invoiced_incl_tax')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(ttc)} FCFA</div>
                    </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    {ac('lesson.set_vat_aside', { vat: fmt(vatAmount), amount: fmt(ht) })}
                </p>
            </div>
        );
    }

    if (type === 'loan_capacity') {
        const principal = Math.max(0, lnAmount);
        const months = Math.max(1, lnMonths);
        const monthlyRate = Math.max(0, lnRateYear) / 100 / 12;
        const monthlyPayment =
            monthlyRate > 0
                ? (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months))
                : principal / months;
        const totalInterest = Math.max(0, monthlyPayment * months - principal);
        const ratio = lnNetProfit > 0 ? Math.round((monthlyPayment / lnNetProfit) * 100) : 999;
        const healthy = ratio <= 30;
        const warning = ratio > 30 && ratio <= 45;
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.loan_amount')}</label>
                        <input type="number" min={0} value={lnAmount} onChange={(e) => setLnAmount(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.duration_months')}</label>
                        <input type="number" min={1} max={120} value={lnMonths} onChange={(e) => setLnMonths(Number(e.target.value) || 1)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.annual_rate')}</label>
                        <input type="number" min={0} max={100} value={lnRateYear} onChange={(e) => setLnRateYear(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.net_profit_month')}</label>
                        <input type="number" min={0} value={lnNetProfit} onChange={(e) => setLnNetProfit(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.estimated_payment')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(monthlyPayment)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.total_interest_cost')}</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(totalInterest)} FCFA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            healthy
                                ? 'border-emerald-500/40 bg-emerald-500/10'
                                : warning
                                ? 'border-amber-500/45 bg-amber-500/10'
                                : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.share_net_profit')}</div>
                        <div
                            className={`mt-1 text-sm font-extrabold ${
                                healthy ? 'text-[var(--success)]' : warning ? 'text-[var(--warning)]' : 'text-[var(--danger)]'
                            }`}
                        >
                            {lnNetProfit > 0 ? `${ratio}%` : ac('lesson.insufficient')}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                            {healthy ? ac('lesson.healthy_ratio') : warning ? ac('lesson.warning_ratio') : ac('lesson.heavy_ratio')}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // profit_cash
    const margin = monthSales - costOfGoods;
    const netProfit = margin - monthExpenses;
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
                <div>
                    <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.month_sales_short')}</label>
                    <input type="number" min={0} value={monthSales} onChange={(e) => setMonthSales(Number(e.target.value) || 0)} className={inputClass} />
                </div>
                <div>
                    <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.goods_cost')}</label>
                    <input type="number" min={0} value={costOfGoods} onChange={(e) => setCostOfGoods(Number(e.target.value) || 0)} className={inputClass} />
                </div>
                <div>
                    <label className="text-xs font-semibold text-[var(--text-muted)]">{ac('lesson.charges_short')}</label>
                    <input type="number" min={0} value={monthExpenses} onChange={(e) => setMonthExpenses(Number(e.target.value) || 0)} className={inputClass} />
                </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.keep_to_restock')}</div>
                    <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(costOfGoods)} FCFA</div>
                </div>
                <div
                    className={`rounded-xl border p-3.5 ${
                        netProfit > 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/40 bg-rose-500/10'
                    }`}
                >
                    <div className="text-[11px] text-[var(--text-muted)]">{ac('lesson.true_month_profit')}</div>
                    <div className={`mt-1 text-lg font-extrabold ${netProfit > 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                        {fmt(netProfit)} FCFA
                    </div>
                </div>
            </div>
        </div>
    );
}

type Props = {
    moduleOrder: number;
    lesson: any;
    submitting: boolean;
    onComplete: () => void;
};

export default function AcademyLessonPlayer({ moduleOrder, lesson, submitting, onComplete }: Props) {
    useTranslation();
    const steps: any[] = Array.isArray(lesson.steps) && lesson.steps.length > 0 ? lesson.steps : [];
    const [stepIdx, setStepIdx] = useState(0);
    const [checkChoices, setCheckChoices] = useState<Record<string, number>>({});

    useEffect(() => {
        setStepIdx(0);
        setCheckChoices({});
    }, [lesson.lesson_id]);

    const current = steps[stepIdx];
    const isLast = stepIdx >= steps.length - 1;

    if (!current) {
        return null;
    }

    const isCheckStep = current.kind === 'check';
    const chosen = checkChoices[current.step_id];
    const hasAnsweredCheck = chosen !== undefined;
    const isCheckCorrect = hasAnsweredCheck && chosen === current.correct_index;

    const BadgeIcon =
        current.kind === 'story'
            ? BookOpen
            : current.kind === 'calculator'
            ? Calculator
            : current.kind === 'check'
            ? HelpCircle
            : current.kind === 'practice'
            ? Sparkles
            : Lightbulb;

    return (
        <div className="space-y-5">
            {/* En-tête + barre de progression par étapes */}
            <div className="glass-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--success)]">
                        {ac('lesson.module_lesson_minutes', { module: moduleOrder, lesson: lesson.order, minutes: lesson.duration_minutes })}
                    </span>
                    <span className="rounded-full bg-[var(--surface-soft)] px-3 py-1 text-xs font-bold text-[var(--foreground)]">
                        {ac('lesson.step_progress', { step: stepIdx + 1, total: steps.length })}
                    </span>
                </div>
                <h2 className="mt-1.5 text-xl font-extrabold text-[var(--foreground)] sm:text-2xl">{lesson.title}</h2>
                <div className="mt-4 flex gap-1.5">
                    {steps.map((s, idx) => (
                        <button
                            key={s.step_id || idx}
                            onClick={() => setStepIdx(idx)}
                            title={ac('lesson.step', { step: idx + 1 })}
                            className={`h-2 flex-1 rounded-full transition-all ${
                                idx < stepIdx
                                    ? 'bg-emerald-500'
                                    : idx === stepIdx
                                    ? 'bg-emerald-600'
                                    : 'bg-[var(--surface-soft)]'
                            }`}
                        />
                    ))}
                </div>
            </div>

            {/* Carte active (1 seule idée claire à l'écran) */}
            <div className="glass-card space-y-4 p-6 sm:p-8">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-[var(--success)]">
                    <BadgeIcon size={14} />
                    {current.badge || ac('lesson.step_word')}
                </div>

                <h3 className="text-xl font-extrabold text-[var(--foreground)]">{current.title}</h3>

                {current.paragraphs?.map((p: string, i: number) => (
                    <p key={i} className="text-base leading-relaxed text-[var(--text-secondary)]">
                        {p}
                    </p>
                ))}

                {current.bullets?.length > 0 && (
                    <ul className="space-y-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                        {current.bullets.map((b: string, i: number) => (
                            <li key={i} className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--foreground)]">
                                <CheckCircle2 size={16} className="mt-1 shrink-0 text-[var(--success)]" />
                                <span>{b}</span>
                            </li>
                        ))}
                    </ul>
                )}

                {current.comparison && (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--danger)]">
                                <XCircle size={15} />
                                {current.comparison.bad_label}
                            </div>
                            <ul className="mt-2 space-y-1.5 text-sm text-[var(--foreground)]">
                                {current.comparison.bad_items.map((item: string, i: number) => (
                                    <li key={i}>• {item}</li>
                                ))}
                            </ul>
                        </div>
                        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--success)]">
                                <CheckCircle2 size={15} />
                                {current.comparison.good_label}
                            </div>
                            <ul className="mt-2 space-y-1.5 text-sm text-[var(--foreground)]">
                                {current.comparison.good_items.map((item: string, i: number) => (
                                    <li key={i}>• {item}</li>
                                ))}
                            </ul>
                        </div>
                    </div>
                )}

                {current.highlight && (
                    <div className="rounded-xl border border-sky-500/35 border-l-4 border-l-sky-500 bg-sky-500/10 p-4 text-sm font-semibold text-[var(--foreground)]">
                        {current.highlight}
                    </div>
                )}

                {/* Calculateur interactif intégré */}
                {current.kind === 'calculator' && (
                    <div className="space-y-3 pt-1">
                        {current.intro && <p className="text-sm text-[var(--text-secondary)]">{current.intro}</p>}
                        <InteractiveCalculator type={current.calculator_type} />
                    </div>
                )}

                {/* Mini-exercice interactif intégré */}
                {isCheckStep && (
                    <div className="space-y-3 pt-1">
                        <p className="text-base font-semibold text-[var(--foreground)]">{current.prompt}</p>
                        <div className="space-y-2.5">
                            {current.options.map((opt: string, idx: number) => {
                                const selected = chosen === idx;
                                const right = hasAnsweredCheck && idx === current.correct_index;
                                const wrong = selected && idx !== current.correct_index;
                                return (
                                    <button
                                        key={idx}
                                        onClick={() => setCheckChoices((prev) => ({ ...prev, [current.step_id]: idx }))}
                                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-semibold transition ${
                                            right
                                                ? 'border-emerald-500 bg-emerald-500/15 text-[var(--foreground)]'
                                                : wrong
                                                ? 'border-rose-500 bg-rose-500/15 text-[var(--foreground)]'
                                                : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)] hover:border-emerald-500/50'
                                        }`}
                                    >
                                        <span>{opt}</span>
                                        {right && <CheckCircle2 size={18} className="shrink-0 text-[var(--success)]" />}
                                        {wrong && <XCircle size={18} className="shrink-0 text-[var(--danger)]" />}
                                    </button>
                                );
                            })}
                        </div>
                        {hasAnsweredCheck && (
                            <div
                                className={`rounded-xl border p-4 text-sm font-medium ${
                                    isCheckCorrect
                                        ? 'border-emerald-500/40 bg-emerald-500/10 text-[var(--foreground)]'
                                        : 'border-amber-500/45 bg-amber-500/10 text-[var(--foreground)]'
                                }`}
                            >
                                {isCheckCorrect ? current.feedback_correct : current.feedback_wrong}
                            </div>
                        )}
                    </div>
                )}

                {/* Mémo à retenir */}
                {current.memo?.length > 0 && (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--warning)]">
                            {ac('lesson.three_points')}
                        </div>
                        <ul className="mt-2 space-y-1.5 text-sm font-medium text-[var(--foreground)]">
                            {current.memo.map((m: string, i: number) => (
                                <li key={i}>✓ {m}</li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            {/* Navigation entre les étapes */}
            <div className="flex items-center justify-between gap-3">
                <button
                    disabled={stepIdx === 0}
                    onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-3 text-sm font-semibold text-[var(--foreground)] disabled:opacity-40"
                >
                    <ChevronLeft size={16} />
                    {ac('lesson.previous')}
                </button>

                {!isLast ? (
                    <button
                        disabled={isCheckStep && !hasAnsweredCheck}
                        onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-45"
                    >
                        {isCheckStep && !hasAnsweredCheck ? ac('lesson.choose_answer') : ac('lesson.next_step')}
                        <ChevronRight size={16} />
                    </button>
                ) : (
                    <button
                        disabled={submitting}
                        onClick={onComplete}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                        <CheckCircle2 size={18} />
                        {submitting
                            ? ac('lesson.saving')
                            : lesson.completed
                            ? ac('lesson.lesson_validated_next')
                            : ac('lesson.finish_lesson')}
                    </button>
                )}
            </div>
        </div>
    );
}
