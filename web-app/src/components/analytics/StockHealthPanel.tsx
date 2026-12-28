'use client';

import { moneyFractionDigits } from '../../lib/moneyFormat';
import React, { useState } from 'react';
import { AlertTriangle, Boxes, Clock3, PackageCheck, Repeat, ShieldAlert } from 'lucide-react';
import { analytics, AnalyticsKpiDetail, AnalyticsStockHealth } from '../../services/api';
import KpiCard from './KpiCard';
import { useAnalyticsFilters } from '../../contexts/AnalyticsFiltersContext';
import AnalyticsKpiDetailsModal from './AnalyticsKpiDetailsModal';
import { trWeb, getWebLocale } from '../../lib/webText';
import { useTranslation } from 'react-i18next';

function formatCurrency(amount: number, currency = 'XOF') {
    try {
        return new Intl.NumberFormat(getWebLocale(), { style: 'currency', currency, minimumFractionDigits: moneyFractionDigits(amount || 0, currency), maximumFractionDigits: moneyFractionDigits(amount || 0, currency) }).format(amount || 0);
    } catch {
        return `${(amount || 0).toLocaleString(getWebLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
    }
}

type RiskColumnProps = {
    title: string;
    accent: string;
    items: { product_id: string; name: string; quantity: number; stock_value?: number; shortage?: number; overstock_units?: number; suggested_order?: number; expiry_date?: string }[];
    renderMeta: (item: any) => string;
    emptyLabel: string;
};

function RiskColumn({ title, accent, items, renderMeta, emptyLabel }: RiskColumnProps) {
    return (
        <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
            <p className={`text-xs font-black uppercase tracking-[0.22em] ${accent}`}>{title}</p>
            <div className="mt-4 space-y-3">
                {items.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/10 px-4 py-6 text-sm text-slate-500">
                        {emptyLabel}
                    </div>
                ) : (
                    items.map((item) => (
                        <div key={item.product_id} className="rounded-2xl border border-white/10 bg-surface px-4 py-3">
                            <div className="flex items-center justify-between gap-3">
                                <p className="font-bold text-white truncate">{item.name}</p>
                                <p className="text-xs font-black text-slate-400">{item.quantity}</p>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">{renderMeta(item)}</p>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}

export default function StockHealthPanel({
    data,
    loading,
}: {
    data: AnalyticsStockHealth | null;
    loading?: boolean;
}) {
    useTranslation();
    const { filters } = useAnalyticsFilters();
    const [detailLoading, setDetailLoading] = useState(false);
    const [detail, setDetail] = useState<AnalyticsKpiDetail | null>(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const hasCustomRange = filters.useCustomRange && !!filters.startDate && !!filters.endDate;
    const analyticsFilters = {
        ...(hasCustomRange ? { start_date: filters.startDate, end_date: filters.endDate } : { days: filters.days }),
        store_id: filters.storeId || undefined,
        category_id: filters.categoryId || undefined,
        supplier_id: filters.supplierId || undefined,
    };

    if (loading && !data) {
        return (
            <div className="mb-8 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
                <div className="h-24 animate-pulse rounded-2xl bg-white/5" />
            </div>
        );
    }

    if (!data) {
        return null;
    }

    const { kpis } = data;

    const openDetail = async (metric: string) => {
        setDetailOpen(true);
        setDetailLoading(true);
        try {
            const response = await analytics.getKpiDetails('stock_health', metric, analyticsFilters);
            setDetail(response);
        } catch (error) {
            console.error(error);
            setDetail({
                title: 'Detail indisponible',
                description: trWeb('web_text.impossible_de_charger_le_detail_du_1b3d9f', 'Impossible de charger le detail du KPI stock.'),
                export_name: 'detail_indisponible',
                columns: [],
                rows: [],
                total_rows: 0,
            });
        } finally {
            setDetailLoading(false);
        }
    };

    return (
        <>
        <div className="mb-8 space-y-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                <KpiCard
                    icon={Boxes}
                    label="Stock valorise"
                    value={formatCurrency(kpis.stock_value, data.currency)}
                    hint={`${kpis.total_products} produits actifs`}
                    onClick={() => openDetail('stock_value')}
                />
                <KpiCard
                    icon={Repeat}
                    label="Rotation stock"
                    value={`${kpis.stock_turnover_ratio.toFixed(2)}x`}
                    hint="Sorties / stock valorise"
                    onClick={() => openDetail('stock_turnover_ratio')}
                />
                <KpiCard
                    icon={ShieldAlert}
                    label="Reappro prioritaires"
                    value={kpis.replenishment_candidates_count.toLocaleString(getWebLocale())}
                    hint="Produits sous minimum"
                    onClick={() => openDetail('replenishment_candidates_count')}
                />
                <KpiCard
                    icon={AlertTriangle}
                    label="Surstocks"
                    value={kpis.overstock_count.toLocaleString(getWebLocale())}
                    hint="Capital immobilise"
                    onClick={() => openDetail('overstock_count')}
                />
                <KpiCard
                    icon={Clock3}
                    label={trWeb('web_text.dormants_555f61', 'Dormants')}
                    value={kpis.dormant_products_count.toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.sans_sortie_depuis_30_jours_74e6a4', 'Sans sortie depuis 30 jours')}
                    onClick={() => openDetail('dormant_products_count')}
                />
                <KpiCard
                    icon={PackageCheck}
                    label="Peremption proche"
                    value={kpis.expiring_soon_count.toLocaleString(getWebLocale())}
                    hint="Sous 30 jours"
                    onClick={() => openDetail('expiring_soon_count')}
                />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
                <RiskColumn
                    title="Reappro conseille"
                    accent="text-emerald-400"
                    items={data.replenishment_candidates}
                    emptyLabel="Aucun produit en dessous du minimum pour le moment."
                    renderMeta={(item) => `Manque ${item.shortage || 0} unites, commande suggeree ${item.suggested_order || 0}.`}
                />
                <RiskColumn
                    title={trWeb('web_text.surstock_67168c', 'Surstock')}
                    accent="text-amber-400"
                    items={data.overstock_products}
                    emptyLabel="Aucun surstock bloquant detecte."
                    renderMeta={(item) => `${item.overstock_units || 0} unites au-dessus du maximum, valeur ${formatCurrency(item.stock_value || 0, data.currency)}.`}
                />
                <RiskColumn
                    title="Dormants / peremption"
                    accent="text-rose-400"
                    items={(data.expiring_products.length ? data.expiring_products : data.dormant_products).slice(0, 6)}
                    emptyLabel="Aucun produit dormant ou a risque imminent."
                    renderMeta={(item) => item.expiry_date
                        ? `Expire le ${new Date(item.expiry_date).toLocaleDateString(getWebLocale())}.`
                        : `Valeur immobilisee ${formatCurrency(item.stock_value || 0, data.currency)}.`}
                />
            </div>
        </div>
        <AnalyticsKpiDetailsModal
            open={detailOpen}
            detail={detail}
            loading={detailLoading}
            onClose={() => {
                setDetailOpen(false);
                setDetail(null);
            }}
        />
        </>
    );
}
