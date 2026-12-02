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

function fmt(n: number): string {
    if (!Number.isFinite(n)) return '0';
    return Math.round(n).toLocaleString('fr-FR');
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix d&apos;achat (FCFA)</label>
                        <input type="number" min={0} value={buyPrice} onChange={(e) => setBuyPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Transport / unité (FCFA)</label>
                        <input type="number" min={0} value={transportPerUnit} onChange={(e) => setTransportPerUnit(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix de vente (FCFA)</label>
                        <input type="number" min={0} value={sellPrice} onChange={(e) => setSellPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Remise accordée (FCFA)</label>
                        <input type="number" min={0} value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Vrai coût</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(realCost)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Gain sans remise</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--success)]">{fmt(normalGain)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{pctOfPrice}% du prix</div>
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
                        <div className="text-[11px] text-[var(--text-muted)]">Gain après remise</div>
                        <div className={`mt-1 text-base font-extrabold ${loss ? 'text-[var(--danger)]' : zeroGain ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
                            {fmt(finalGain)} FCFA
                        </div>
                    </div>
                </div>
                {loss ? (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-[var(--danger)]">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        <span>Attention : à {fmt(finalPrice)} FCFA, vous vendez à perte ! Vous perdez {fmt(Math.abs(finalGain))} FCFA sur chaque article vendu.</span>
                    </div>
                ) : discount > 0 && normalGain > 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                        Cette remise de <strong>{fmt(discount)} FCFA</strong> vous enlève{' '}
                        <strong>{Math.min(100, Math.round((discount / normalGain) * 100))}%</strong> de votre gain sur cet article.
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes / jour</label>
                        <input type="number" min={0} value={dailySales} onChange={(e) => setDailySales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Jours livraison</label>
                        <input type="number" min={0} value={deliveryDays} onChange={(e) => setDeliveryDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Sécurité (+)</label>
                        <input type="number" min={0} value={safetyStock} onChange={(e) => setSafetyStock(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                    <div className="text-xs text-[var(--text-secondary)]">
                        Besoin pendant la livraison : {dailySales} × {deliveryDays} = <strong>{fmt(duringDelivery)}</strong> + sécurité ({fmt(safetyStock)})
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--success)]">
                        Stock minimum à saisir : {fmt(minStock)} unités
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Fond de caisse matin</label>
                        <input type="number" min={0} value={openingFloat} onChange={(e) => setOpeningFloat(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes espèces du jour</label>
                        <input type="number" min={0} value={cashSales} onChange={(e) => setCashSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Sorties payées du tiroir</label>
                        <input type="number" min={0} value={cashExpenses} onChange={(e) => setCashExpenses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Argent compté le soir</label>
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
                        Attendu dans le tiroir : {fmt(openingFloat)} + {fmt(cashSales)} − {fmt(cashExpenses)} = <strong>{fmt(expected)} FCFA</strong>
                    </div>
                    <div className={`mt-1 text-lg font-extrabold ${diff === 0 ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`}>
                        {diff === 0
                            ? 'Caisse parfaitement juste (0 FCFA d’écart) !'
                            : diff < 0
                            ? `Il manque ${fmt(Math.abs(diff))} FCFA dans le tiroir : vérifiez les dépenses non notées ou une vente Wave saisie en Espèces.`
                            : `Il y a ${fmt(diff)} FCFA en trop : vérifiez si une petite vente n'a pas été enregistrée.`}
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ancien stock restant</label>
                        <input type="number" min={0} value={oldQty} onChange={(e) => setOldQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ancien prix d&apos;achat</label>
                        <input type="number" min={0} value={oldCost} onChange={(e) => setOldCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Nouvelle livraison (qté)</label>
                        <input type="number" min={0} value={newQty} onChange={(e) => setNewQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Nouveau prix d&apos;achat</label>
                        <input type="number" min={0} value={newCost} onChange={(e) => setNewCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                    <div className="text-xs text-[var(--text-secondary)]">
                        Valeur totale : ({fmt(oldQty)} × {fmt(oldCost)}) + ({fmt(newQty)} × {fmt(newCost)}) = <strong>{fmt(totalVal)} FCFA</strong> pour <strong>{fmt(totalQty)}</strong> unités
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--success)]">
                        Nouveau prix d&apos;achat moyen : {fmt(cmp)} FCFA / unité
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Nombre de clients à crédit</label>
                        <input type="number" min={0} value={creditClients} onChange={(e) => setCreditClients(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Dette moyenne par client (FCFA)</label>
                        <input type="number" min={0} value={avgDebt} onChange={(e) => setAvgDebt(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                    <div className="text-xs text-[var(--text-secondary)]">Argent sorti de votre stock mais absent de votre caisse :</div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--warning)]">{fmt(totalLocked)} FCFA bloqués dehors</div>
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Quantité en stock</label>
                        <input type="number" min={0} value={rotStockQty} onChange={(e) => setRotStockQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix d&apos;achat (FCFA)</label>
                        <input type="number" min={0} value={rotUnitCost} onChange={(e) => setRotUnitCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes / jour</label>
                        <input type="number" min={0} step="0.5" value={rotDailySales} onChange={(e) => setRotDailySales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-[11px] text-[var(--text-muted)]">Argent posé en rayon</div>
                        <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(capitalLocked)} FCFA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3.5 ${
                            slow ? 'border-amber-500/45 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">Durée d&apos;écoulement estimée</div>
                        <div className={`mt-1 text-lg font-extrabold ${slow ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}>
                            {rotDailySales > 0 ? `${fmt(daysOfStock)} jours` : 'Stock dormant'}
                        </div>
                    </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    {slow
                        ? 'Ce stock tourne lentement : évitez d’en recommander et mettez-le en avant pour libérer votre trésorerie.'
                        : 'Bonne rotation : votre argent revient régulièrement en caisse.'}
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes du mois (CA)</label>
                        <input type="number" min={0} value={pnlSales} onChange={(e) => setPnlSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Coût produits vendus (COGS)</label>
                        <input type="number" min={0} value={pnlCogs} onChange={(e) => setPnlCogs(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Pertes de stock (casse, péremption…)</label>
                        <input type="number" min={0} value={pnlLosses} onChange={(e) => setPnlLosses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Charges fixes (loyer, salaires…)</label>
                        <input type="number" min={0} value={pnlCharges} onChange={(e) => setPnlCharges(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Marge brute</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(grossMargin)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{Math.round(marginRate * 100)}% du CA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            netResult >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">Bénéfice net</div>
                        <div className={`mt-1 text-sm font-extrabold ${netResult >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(netResult)} FCFA
                        </div>
                    </div>
                    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Objectif mini / jour</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--primary)]">{fmt(breakEvenDay)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(breakEvenMonth)} / mois</div>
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes / jour</label>
                        <input type="number" min={0} value={roDaily} onChange={(e) => setRoDaily(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Délai livraison (j)</label>
                        <input type="number" min={0} value={roLeadDays} onChange={(e) => setRoLeadDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Commande tous les (j)</label>
                        <input type="number" min={0} value={roCycleDays} onChange={(e) => setRoCycleDays(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Sécurité (+)</label>
                        <input type="number" min={0} value={roSafety} onChange={(e) => setRoSafety(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Stock actuel</label>
                        <input type="number" min={0} value={roCurrent} onChange={(e) => setRoCurrent(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix d&apos;achat (FCFA)</label>
                        <input type="number" min={0} value={roUnitCost} onChange={(e) => setRoUnitCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
                        <div className="text-[11px] text-[var(--text-muted)]">Quantité à commander ({coverDays} j couverts)</div>
                        <div className="mt-1 text-xl font-extrabold text-[var(--success)]">{fmt(qtyToOrder)} unités</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-[11px] text-[var(--text-muted)]">Budget fournisseur à prévoir</div>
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Articles qui expirent</label>
                        <input type="number" min={0} value={expQty} onChange={(e) => setExpQty(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix d&apos;achat</label>
                        <input type="number" min={0} value={expCost} onChange={(e) => setExpCost(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix normal</label>
                        <input type="number" min={0} value={expPrice} onChange={(e) => setExpPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Vendus sans promo</label>
                        <input type="number" min={0} max={qty} value={expNormalSold} onChange={(e) => setExpNormalSold(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Prix promo proposé</label>
                        <input type="number" min={0} value={expPromoPrice} onChange={(e) => setExpPromoPrice(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Sans promo ({thrownAway} jetés)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--danger)]">{fmt(cashNoPromo)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Avec promo ({qty} vendus)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{fmt(cashPromo)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Cash sauvé en plus</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--primary)]">
                            {savedCash >= 0 ? `+${fmt(savedCash)}` : fmt(savedCash)} FCFA
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">Coût du lot : {fmt(lotCost)}</div>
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
        const winner = netA > netB ? 'Boutique A' : netB > netA ? 'Boutique B' : 'Égalité';
        return (
            <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">Boutique A (ex. Centre-ville)</div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">CA mensuel</label>
                                <input type="number" min={0} value={aSales} onChange={(e) => setASales(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Coût achats</label>
                                <input type="number" min={0} value={aCogs} onChange={(e) => setACogs(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Pertes stock</label>
                                <input type="number" min={0} value={aLosses} onChange={(e) => setALosses(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Loyer & charges</label>
                                <input type="number" min={0} value={aCharges} onChange={(e) => setACharges(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                        </div>
                        <div className={`pt-1 text-sm font-extrabold ${netA >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            Bénéfice net : {fmt(netA)} FCFA ({pctA}% du CA)
                        </div>
                    </div>
                    <div className="space-y-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">Boutique B (ex. Quartier)</div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">CA mensuel</label>
                                <input type="number" min={0} value={bSales} onChange={(e) => setBSales(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Coût achats</label>
                                <input type="number" min={0} value={bCogs} onChange={(e) => setBCogs(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Pertes stock</label>
                                <input type="number" min={0} value={bLosses} onChange={(e) => setBLosses(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                            <div>
                                <label className="text-[11px] text-[var(--text-muted)]">Loyer & charges</label>
                                <input type="number" min={0} value={bCharges} onChange={(e) => setBCharges(Number(e.target.value) || 0)} className={inputClass} />
                            </div>
                        </div>
                        <div className={`pt-1 text-sm font-extrabold ${netB >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            Bénéfice net : {fmt(netB)} FCFA ({pctB}% du CA)
                        </div>
                    </div>
                </div>
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs font-semibold text-[var(--foreground)]">
                    La plus rentable ce mois-ci : <strong className="text-[var(--success)]">{winner}</strong>{' '}
                    ({fmt(Math.abs(netA - netB))} FCFA d&apos;écart de bénéfice net).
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">CA mensuel (FCFA)</label>
                        <input type="number" min={0} value={mlSales} onChange={(e) => setMlSales(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Marge brute moyenne (%)</label>
                        <input type="number" min={0} max={100} value={mlMarginPct} onChange={(e) => setMlMarginPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Remises moyennes (% CA)</label>
                        <input type="number" min={0} max={100} value={mlDiscountPct} onChange={(e) => setMlDiscountPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Pertes de stock / mois</label>
                        <input type="number" min={0} value={mlLosses} onChange={(e) => setMlLosses(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Charges fixes / mois</label>
                        <input type="number" min={0} value={mlCharges} onChange={(e) => setMlCharges(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Marge théorique</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(theoreticalMargin)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Fuites (remises + pertes)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(totalLeaksMonth)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(totalLeaksYear)} / an</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            remainingNet >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">Bénéfice net restant</div>
                        <div className={`mt-1 text-sm font-extrabold ${remainingNet >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(remainingNet)} FCFA
                        </div>
                    </div>
                </div>
                {totalLeaksMonth > 0 && mlMarginPct > 0 && (
                    <p className="text-xs text-[var(--text-secondary)]">
                        Pour compenser ces {fmt(totalLeaksMonth)} FCFA de remises et pertes par mois, il faut réaliser{' '}
                        <strong>{fmt(extraSalesNeeded)} FCFA</strong> de ventes supplémentaires !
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Visiteurs / mois</label>
                        <input type="number" min={0} value={ecVisitors} onChange={(e) => setEcVisitors(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Ajout panier (%)</label>
                        <input type="number" min={0} max={100} value={ecCartPct} onChange={(e) => setEcCartPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Commandes / panier (%)</label>
                        <input type="number" min={0} max={100} value={ecCheckoutPct} onChange={(e) => setEcCheckoutPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Panier moyen (FCFA)</label>
                        <input type="number" min={0} value={ecAvgOrder} onChange={(e) => setEcAvgOrder(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Paniers créés</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(carts)}</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Commandes ({convRate}%)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(orders)} / mois</div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">CA E-com mensuel</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{fmt(monthlyRev)} FCFA</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{fmt(monthlyRev * 12)} / an</div>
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Clients fidèles actifs</label>
                        <input type="number" min={0} value={lyClients} onChange={(e) => setLyClients(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Visites en plus / mois</label>
                        <input type="number" min={0} step="0.5" value={lyExtraVisits} onChange={(e) => setLyExtraVisits(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Panier moyen (FCFA)</label>
                        <input type="number" min={0} value={lyBasket} onChange={(e) => setLyBasket(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Marge brute (%)</label>
                        <input type="number" min={0} max={100} value={lyMarginPct} onChange={(e) => setLyMarginPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Coût récompense (% CA)</label>
                        <input type="number" min={0} max={100} value={lyRewardPct} onChange={(e) => setLyRewardPct(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Marge générée</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(extraMargin)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Coût récompenses</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(rewardCost)} FCFA</div>
                    </div>
                    <div
                        className={`rounded-xl border p-3 ${
                            netLoyaltyGain >= 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                        }`}
                    >
                        <div className="text-[11px] text-[var(--text-muted)]">Gain net fidélité</div>
                        <div className={`mt-1 text-sm font-extrabold ${netLoyaltyGain >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                            {fmt(netLoyaltyGain)} FCFA / mois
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Montant Hors Taxes (HT)</label>
                        <input type="number" min={0} value={vatHt} onChange={(e) => setVatHt(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Taux de TVA (%)</label>
                        <input type="number" min={0} max={50} value={vatRate} onChange={(e) => setVatRate(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Votre vrai CA (HT)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--success)]">{fmt(ht)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">TVA collectée (État)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--warning)]">{fmt(vatAmount)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Total facturé (TTC)</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(ttc)} FCFA</div>
                    </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    Mettez ces <strong>{fmt(vatAmount)} FCFA</strong> de TVA de côté : seul le montant HT ({fmt(ht)} FCFA) finance votre boutique.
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
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Montant du prêt</label>
                        <input type="number" min={0} value={lnAmount} onChange={(e) => setLnAmount(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Durée (mois)</label>
                        <input type="number" min={1} max={120} value={lnMonths} onChange={(e) => setLnMonths(Number(e.target.value) || 1)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Taux annuel (%)</label>
                        <input type="number" min={0} max={100} value={lnRateYear} onChange={(e) => setLnRateYear(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-[var(--text-muted)]">Bénéfice net / mois</label>
                        <input type="number" min={0} value={lnNetProfit} onChange={(e) => setLnNetProfit(Number(e.target.value) || 0)} className={inputClass} />
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Mensualité estimée</div>
                        <div className="mt-1 text-sm font-extrabold text-[var(--foreground)]">{fmt(monthlyPayment)} FCFA</div>
                    </div>
                    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3">
                        <div className="text-[11px] text-[var(--text-muted)]">Coût intérêts total</div>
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
                        <div className="text-[11px] text-[var(--text-muted)]">Part du bénéfice net</div>
                        <div
                            className={`mt-1 text-sm font-extrabold ${
                                healthy ? 'text-[var(--success)]' : warning ? 'text-[var(--warning)]' : 'text-[var(--danger)]'
                            }`}
                        >
                            {lnNetProfit > 0 ? `${ratio}%` : 'Insuffisant'}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                            {healthy ? 'Sain (≤ 30 %)' : warning ? 'Vigilance (31–45 %)' : 'Trop lourd (> 45 %)'}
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
                    <label className="text-xs font-semibold text-[var(--text-muted)]">Ventes du mois</label>
                    <input type="number" min={0} value={monthSales} onChange={(e) => setMonthSales(Number(e.target.value) || 0)} className={inputClass} />
                </div>
                <div>
                    <label className="text-xs font-semibold text-[var(--text-muted)]">Coût produits vendus</label>
                    <input type="number" min={0} value={costOfGoods} onChange={(e) => setCostOfGoods(Number(e.target.value) || 0)} className={inputClass} />
                </div>
                <div>
                    <label className="text-xs font-semibold text-[var(--text-muted)]">Charges (loyer, salaires…)</label>
                    <input type="number" min={0} value={monthExpenses} onChange={(e) => setMonthExpenses(Number(e.target.value) || 0)} className={inputClass} />
                </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">À garder pour racheter le stock</div>
                    <div className="mt-1 text-base font-extrabold text-[var(--foreground)]">{fmt(costOfGoods)} FCFA</div>
                </div>
                <div
                    className={`rounded-xl border p-3.5 ${
                        netProfit > 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/40 bg-rose-500/10'
                    }`}
                >
                    <div className="text-[11px] text-[var(--text-muted)]">Votre vrai bénéfice du mois</div>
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
                        MODULE {moduleOrder} · LEÇON {lesson.order} · {lesson.duration_minutes} MIN
                    </span>
                    <span className="rounded-full bg-[var(--surface-soft)] px-3 py-1 text-xs font-bold text-[var(--foreground)]">
                        Étape {stepIdx + 1} / {steps.length}
                    </span>
                </div>
                <h2 className="mt-1.5 text-xl font-extrabold text-[var(--foreground)] sm:text-2xl">{lesson.title}</h2>
                <div className="mt-4 flex gap-1.5">
                    {steps.map((s, idx) => (
                        <button
                            key={s.step_id || idx}
                            onClick={() => setStepIdx(idx)}
                            title={`Étape ${idx + 1}`}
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
                    {current.badge || 'Étape'}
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
                            Les 3 points à retenir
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
                    Précédent
                </button>

                {!isLast ? (
                    <button
                        disabled={isCheckStep && !hasAnsweredCheck}
                        onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-45"
                    >
                        {isCheckStep && !hasAnsweredCheck ? 'Choisissez une réponse' : 'Étape suivante'}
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
                            ? 'Enregistrement…'
                            : lesson.completed
                            ? 'Leçon validée — Suivante'
                            : 'Terminer cette leçon'}
                    </button>
                )}
            </div>
        </div>
    );
}
