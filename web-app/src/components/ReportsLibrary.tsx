'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Download,
    FileSpreadsheet,
    FileText,
    Layers3,
    Package,
    Receipt,
    RefreshCcw,
    Store,
    TrendingUp,
    Truck,
    Users,
} from 'lucide-react';
import { useAnalyticsFilters } from '../contexts/AnalyticsFiltersContext';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import { getAccessContext } from '../utils/access';
import { isRestaurantSector } from '../../../shared/restaurant';
import {
    accounting,
    analytics,
    crmAnalytics,
    procurementAnalytics,
    type AccountingSaleHistoryItem,
    type AccountingStats,
    type AnalyticsExecutiveOverview,
    type AnalyticsFilters,
    type AnalyticsStockHealth,
    type AnalyticsStoreComparison,
    type CrmAnalyticsOverview,
    type CustomerInvoice,
    type ProcurementOverview,
} from '../services/api';
import { exportToExcel, exportToPDF, type ExcelConfig, type PDFConfig } from '../utils/ExportService';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb } from '../lib/webText';

type ReportsLibraryProps = {
    user?: any;
    features?: {
        has_production?: boolean;
        is_restaurant?: boolean;
        sector?: string;
    } | null;
};

type ReportCard = {
    id: string;
    title: string;
    description: string;
    icon: React.ComponentType<any>;
    accent: string;
    available: boolean;
    highlights: string[];
    excelLabel?: string;
    pdfLabel?: string;
};

export default function ReportsLibrary({ user, features }: ReportsLibraryProps) {
    const { filters } = useAnalyticsFilters();
    const { t } = useTranslation();
    const { formatCurrency, formatDate } = useDateFormatter();
    const access = useMemo(() => getAccessContext(user), [user]);
    const isOrgAdmin = access.isOrgAdmin;
    const isRestaurantBusiness = features?.is_restaurant ?? isRestaurantSector(features?.sector || '');

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [exporting, setExporting] = useState<string | null>(null);
    const [executiveOverview, setExecutiveOverview] = useState<AnalyticsExecutiveOverview | null>(null);
    const [stockHealth, setStockHealth] = useState<AnalyticsStockHealth | null>(null);
    const [storeComparison, setStoreComparison] = useState<AnalyticsStoreComparison | null>(null);
    const [accountingStats, setAccountingStats] = useState<AccountingStats | null>(null);
    const [salesHistory, setSalesHistory] = useState<AccountingSaleHistoryItem[]>([]);
    const [invoiceHistory, setInvoiceHistory] = useState<CustomerInvoice[]>([]);
    const [crmOverview, setCrmOverview] = useState<CrmAnalyticsOverview | null>(null);
    const [procurementOverview, setProcurementOverview] = useState<ProcurementOverview | null>(null);
    const procurementFailureAtRef = useRef<number>(0);

    const derivedDays = useMemo(() => {
        if (filters.useCustomRange && filters.startDate && filters.endDate) {
            const start = new Date(filters.startDate);
            const end = new Date(filters.endDate);
            const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
            return Math.max(diff + 1, 1);
        }
        return filters.days;
    }, [filters.days, filters.endDate, filters.startDate, filters.useCustomRange]);

    const analyticsFilters = useMemo<AnalyticsFilters>(() => ({
        days: filters.useCustomRange ? undefined : filters.days,
        start_date: filters.useCustomRange && filters.startDate ? filters.startDate : undefined,
        end_date: filters.useCustomRange && filters.endDate ? filters.endDate : undefined,
        store_id: filters.storeId || undefined,
        category_id: filters.categoryId || undefined,
        supplier_id: filters.supplierId || undefined,
    }), [
        filters.useCustomRange,
        filters.days,
        filters.startDate,
        filters.endDate,
        filters.storeId,
        filters.categoryId,
        filters.supplierId,
    ]);

    const periodLabel = useMemo(() => {
        if (filters.useCustomRange && filters.startDate && filters.endDate) {
            return `${formatDate(filters.startDate)} -> ${formatDate(filters.endDate)}`;
        }
        return `${derivedDays} jours`;
    }, [derivedDays, filters.endDate, filters.startDate, filters.useCustomRange, formatDate]);

    const scopeLabel = executiveOverview?.scope_label
        || accountingStats?.scope_label
        || procurementOverview?.scope_label
        || (filters.storeId ? trWeb('web_text.boutique_active_e513a5', 'Boutique active') : 'Perimetre autorise');

    useEffect(() => {
        let cancelled = false;

        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                const shouldCallProcurement = Date.now() - procurementFailureAtRef.current > 20000;

                const results = await Promise.allSettled([
                    analytics.getExecutiveOverview(analyticsFilters),
                    analytics.getStockHealth(analyticsFilters),
                    accounting.getStats(
                        filters.useCustomRange ? undefined : filters.days,
                        filters.useCustomRange ? filters.startDate : undefined,
                        filters.useCustomRange ? filters.endDate : undefined,
                    ),
                    accounting.getSalesHistory(
                        filters.useCustomRange ? undefined : filters.days,
                        filters.useCustomRange ? filters.startDate : undefined,
                        filters.useCustomRange ? filters.endDate : undefined,
                        0,
                        200,
                        filters.storeId || undefined,
                    ),
                    accounting.getInvoices(
                        filters.useCustomRange ? undefined : filters.days,
                        filters.useCustomRange ? filters.startDate : undefined,
                        filters.useCustomRange ? filters.endDate : undefined,
                        0,
                        200,
                        filters.storeId || undefined,
                    ),
                    crmAnalytics.getOverview(
                        filters.useCustomRange ? undefined : filters.days,
                        filters.useCustomRange ? filters.startDate : undefined,
                        filters.useCustomRange ? filters.endDate : undefined,
                    ),
                    shouldCallProcurement ? procurementAnalytics.getOverview({
                        days: filters.useCustomRange ? undefined : derivedDays,
                        start_date: filters.useCustomRange ? filters.startDate : undefined,
                        end_date: filters.useCustomRange ? filters.endDate : undefined,
                        store_id: filters.storeId || undefined,
                        supplier_id: filters.supplierId || undefined,
                    }) : Promise.resolve(null),
                    isOrgAdmin ? analytics.getStoreComparison(analyticsFilters) : Promise.resolve(null),
                ]);

                if (cancelled) return;
                const [
                    executiveResult,
                    stockResult,
                    financeResult,
                    salesResult,
                    invoicesResult,
                    crmResult,
                    procurementResult,
                    storesResult,
                ] = results;

                const hasRejectedSection = results.some((result) => result.status === 'rejected');
                const allRejected = results.every((result) => result.status === 'rejected');

                if (executiveResult.status === 'fulfilled') setExecutiveOverview(executiveResult.value);
                else {
                    console.error('Reports executive load error', executiveResult.reason);
                    setExecutiveOverview(null);
                }

                if (stockResult.status === 'fulfilled') setStockHealth(stockResult.value);
                else {
                    console.error('Reports stock load error', stockResult.reason);
                    setStockHealth(null);
                }

                if (financeResult.status === 'fulfilled') setAccountingStats(financeResult.value);
                else {
                    console.error('Reports finance load error', financeResult.reason);
                    setAccountingStats(null);
                }

                if (salesResult.status === 'fulfilled') setSalesHistory(salesResult.value.items || []);
                else {
                    console.error('Reports sales history load error', salesResult.reason);
                    setSalesHistory([]);
                }

                if (invoicesResult.status === 'fulfilled') setInvoiceHistory(invoicesResult.value.items || []);
                else {
                    console.error('Reports invoices load error', invoicesResult.reason);
                    setInvoiceHistory([]);
                }

                if (crmResult.status === 'fulfilled') setCrmOverview(crmResult.value);
                else {
                    console.error('Reports CRM load error', crmResult.reason);
                    setCrmOverview(null);
                }

                if (procurementResult.status === 'fulfilled') setProcurementOverview(procurementResult.value);
                else {
                    console.error('Reports procurement load error', procurementResult.reason);
                    procurementFailureAtRef.current = Date.now();
                    setProcurementOverview(null);
                }

                if (storesResult.status === 'fulfilled') setStoreComparison(storesResult.value);
                else {
                    console.error('Reports multi-store load error', storesResult.reason);
                    setStoreComparison(null);
                }

                if (allRejected) {
                    setError(trWeb('web_text.impossible_de_charger_la_bibliotheque_de_cde9e4', 'Impossible de charger la bibliotheque de rapports.'));
                } else if (hasRejectedSection) {
                    setError(trWeb('web_text.certaines_sections_n_ont_pas_pu_61077f', 'Certaines sections n\'ont pas pu etre chargees.'));
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        load();
        return () => {
            cancelled = true;
        };
    }, [
        analyticsFilters,
        derivedDays,
        filters.days,
        filters.endDate,
        filters.startDate,
        filters.storeId,
        filters.useCustomRange,
        isOrgAdmin,
        isRestaurantBusiness,
    ]);

    const buildExecutiveExcel = (): ExcelConfig | null => {
        if (!executiveOverview) return null;
        return {
            title: t('reports_text.executive'),
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_executif_stockman',
            sheets: [
                {
                    name: 'Synthese',
                    columns: [
                        { key: 'kpi', label: 'Indicateur', width: 30 },
                        { key: 'value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 18 },
                    ],
                    data: [
                        { kpi: 'Chiffre d affaires', value: executiveOverview.kpis.revenue },
                        { kpi: 'Marge brute', value: executiveOverview.kpis.gross_profit },
                        { kpi: 'Tickets', value: executiveOverview.kpis.sales_count },
                        { kpi: 'Panier moyen', value: executiveOverview.kpis.average_ticket },
                        { kpi: 'Rotation stock', value: executiveOverview.kpis.stock_turnover_ratio },
                        { kpi: 'Ruptures', value: executiveOverview.kpis.out_of_stock_count },
                        { kpi: 'Stock faible', value: executiveOverview.kpis.low_stock_count },
                    ],
                },
                {
                    name: 'Top produits',
                    columns: [
                        { key: 'name', label: trWeb('web_text.produit_ff673d', 'Produit'), width: 28 },
                        { key: 'quantity', label: t('stock_history_text.quantity'), width: 12 },
                        { key: 'revenue', label: trWeb('web_text.ca_09acbb', 'CA'), width: 16 },
                        { key: 'gross_profit', label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), width: 16 },
                    ],
                    data: executiveOverview.top_products || [],
                },
                {
                    name: 'Top categories',
                    columns: [
                        { key: 'name', label: 'Categorie', width: 24 },
                        { key: 'quantity', label: t('stock_history_text.quantity'), width: 12 },
                        { key: 'revenue', label: trWeb('web_text.ca_09acbb', 'CA'), width: 16 },
                        { key: 'gross_profit', label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), width: 16 },
                    ],
                    data: executiveOverview.top_categories || [],
                },
            ],
        };
    };

    const buildExecutivePdf = (): PDFConfig | null => {
        if (!executiveOverview) return null;
        return {
            title: t('reports_text.executive'),
            subtitle: executiveOverview.summary,
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_executif_stockman',
            sections: [
                {
                    title: 'KPIs cles',
                    kpiCards: [
                        { label: trWeb('web_text.ca_09acbb', 'CA'), value: formatCurrency(executiveOverview.kpis.revenue) },
                        { label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), value: formatCurrency(executiveOverview.kpis.gross_profit) },
                        { label: trWeb('web_text.tickets_5c622a', 'Tickets'), value: String(executiveOverview.kpis.sales_count) },
                        { label: trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen'), value: formatCurrency(executiveOverview.kpis.average_ticket) },
                    ],
                    columns: [],
                    data: [],
                },
                {
                    title: 'Top produits',
                    columns: [
                        { key: 'name', label: trWeb('web_text.produit_ff673d', 'Produit') },
                        { key: 'quantity', label: t('stock_history_text.quantity') },
                        { key: 'revenue', label: trWeb('web_text.ca_09acbb', 'CA') },
                        { key: 'gross_profit', label: trWeb('web_text.marge_brute_72223e', 'Marge brute') },
                    ],
                    data: executiveOverview.top_products.slice(0, 12),
                },
                {
                    title: 'Top categories',
                    columns: [
                        { key: 'name', label: 'Categorie' },
                        { key: 'quantity', label: t('stock_history_text.quantity') },
                        { key: 'revenue', label: trWeb('web_text.ca_09acbb', 'CA') },
                        { key: 'gross_profit', label: trWeb('web_text.marge_brute_72223e', 'Marge brute') },
                    ],
                    data: executiveOverview.top_categories.slice(0, 12),
                },
            ],
        };
    };

    const buildStockExcel = (): ExcelConfig | null => {
        if (!stockHealth) return null;
        return {
            title: 'Rapport stock',
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_stock_stockman',
            sheets: [
                {
                    name: 'Synthese',
                    columns: [
                        { key: 'kpi', label: 'Indicateur', width: 28 },
                        { key: 'value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 18 },
                    ],
                    data: [
                        { kpi: 'Valeur du stock', value: stockHealth.kpis.stock_value },
                        { kpi: 'Rotation stock', value: stockHealth.kpis.stock_turnover_ratio },
                        { kpi: 'Stock faible', value: stockHealth.kpis.low_stock_count },
                        { kpi: 'Ruptures', value: stockHealth.kpis.out_of_stock_count },
                        { kpi: 'Surstock', value: stockHealth.kpis.overstock_count },
                        { kpi: 'Dormants', value: stockHealth.kpis.dormant_products_count },
                        { kpi: 'Peremption proche', value: stockHealth.kpis.expiring_soon_count },
                    ],
                },
                {
                    name: 'Critiques',
                    columns: [
                        { key: 'name', label: trWeb('web_text.produit_ff673d', 'Produit'), width: 28 },
                        { key: 'quantity', label: trWeb('web_text.stock_bcecf4', 'Stock'), width: 12 },
                        { key: 'min_stock', label: trWeb('web_text.min_7eb0ce', 'Min'), width: 10 },
                        { key: 'shortage', label: 'Manque', width: 12 },
                        { key: 'stock_value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 14 },
                    ],
                    data: stockHealth.critical_products || [],
                },
                {
                    name: 'Reappro',
                    columns: [
                        { key: 'name', label: trWeb('web_text.produit_ff673d', 'Produit'), width: 28 },
                        { key: 'quantity', label: trWeb('web_text.stock_bcecf4', 'Stock'), width: 12 },
                        { key: 'suggested_order', label: 'Suggestion', width: 14 },
                        { key: 'stock_value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 14 },
                    ],
                    data: stockHealth.replenishment_candidates || [],
                },
            ],
        };
    };

    const buildFinanceExcel = (): ExcelConfig | null => {
        if (!accountingStats) return null;
        return {
            title: 'Rapport finance',
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_finance_stockman',
            sheets: [
                {
                    name: 'Synthese',
                    columns: [
                        { key: 'kpi', label: 'Indicateur', width: 28 },
                        { key: 'value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 18 },
                    ],
                    data: [
                        { kpi: 'Revenus', value: accountingStats.revenue },
                        { kpi: 'COGS', value: accountingStats.cogs },
                        { kpi: 'Marge brute', value: accountingStats.gross_profit },
                        { kpi: 'Resultat net', value: accountingStats.net_profit },
                        { kpi: 'Charges', value: accountingStats.expenses },
                        { kpi: 'TVA collectee', value: accountingStats.tax_collected },
                        { kpi: 'Panier moyen', value: accountingStats.avg_sale },
                    ],
                },
                {
                    name: trWeb('web_text.ventes_9087fc', 'Ventes'),
                    columns: [
                        { key: 'created_at', label: trWeb('web_text.date_eb9a4b', 'Date'), width: 16 },
                        { key: 'customer_name', label: trWeb('web_text.client_1bdd79', 'Client'), width: 24 },
                        { key: 'payment_method', label: trWeb('web_text.paiement_0564e9', 'Paiement'), width: 14 },
                        { key: 'item_count', label: trWeb('web_text.articles_7c4228', 'Articles'), width: 10 },
                        { key: 'total_amount', label: trWeb('web_text.montant_4adcd9', 'Montant'), width: 14 },
                    ],
                    data: salesHistory,
                },
                {
                    name: trWeb('web_text.factures_da35e4', 'Factures'),
                    columns: [
                        { key: 'invoice_number', label: trWeb('web_text.facture_3953b9', 'Facture'), width: 18 },
                        { key: 'customer_name', label: trWeb('web_text.client_1bdd79', 'Client'), width: 24 },
                        { key: 'status', label: trWeb('web_text.statut_659499', 'Statut'), width: 12 },
                        { key: 'issued_at', label: trWeb('web_text.date_eb9a4b', 'Date'), width: 16 },
                        { key: 'total_amount', label: trWeb('web_text.montant_4adcd9', 'Montant'), width: 14 },
                    ],
                    data: invoiceHistory,
                },
            ],
        };
    };

    const buildFinancePdf = (): PDFConfig | null => {
        if (!accountingStats) return null;
        return {
            title: 'Rapport finance',
            subtitle: accountingStats.summary || t('reports_text.financial_summary'),
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_finance_stockman',
            sections: [
                {
                    title: 'KPIs financiers',
                    kpiCards: [
                        { label: trWeb('web_text.revenus_a08a09', 'Revenus'), value: formatCurrency(accountingStats.revenue) },
                        { label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), value: formatCurrency(accountingStats.gross_profit) },
                        { label: trWeb('web_text.net_9bb81c', 'Net'), value: formatCurrency(accountingStats.net_profit) },
                        { label: trWeb('web_text.tva_fb62cb', 'TVA'), value: formatCurrency(accountingStats.tax_collected) },
                    ],
                    columns: [],
                    data: [],
                },
                {
                    title: 'Dernieres ventes',
                    columns: [
                        { key: 'created_at', label: trWeb('web_text.date_eb9a4b', 'Date'), type: 'date' },
                        { key: 'customer_name', label: trWeb('web_text.client_1bdd79', 'Client') },
                        { key: 'payment_method', label: trWeb('web_text.paiement_0564e9', 'Paiement') },
                        { key: 'total_amount', label: trWeb('web_text.montant_4adcd9', 'Montant') },
                    ],
                    data: salesHistory.slice(0, 12),
                },
                {
                    title: 'Dernieres factures',
                    columns: [
                        { key: 'invoice_number', label: trWeb('web_text.facture_3953b9', 'Facture') },
                        { key: 'customer_name', label: trWeb('web_text.client_1bdd79', 'Client') },
                        { key: 'status', label: trWeb('web_text.statut_659499', 'Statut') },
                        { key: 'total_amount', label: trWeb('web_text.montant_4adcd9', 'Montant') },
                    ],
                    data: invoiceHistory.slice(0, 12),
                },
            ],
        };
    };

    const buildCrmExcel = (): ExcelConfig | null => {
        if (!crmOverview) return null;
        return {
            title: 'Rapport CRM',
            period: periodLabel,
            storeName: scopeLabel,
            filename: 'rapport_crm_stockman',
            sheets: [
                {
                    name: 'Synthese',
                    columns: [
                        { key: 'kpi', label: 'Indicateur', width: 28 },
                        { key: 'value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 18 },
                    ],
                    data: [
                        { kpi: 'Clients total', value: crmOverview.kpis.total_customers },
                        { kpi: 'Clients actifs', value: crmOverview.kpis.active_customers },
                        { kpi: 'Nouveaux clients', value: crmOverview.kpis.new_customers },
                        { kpi: 'Clients a risque', value: crmOverview.kpis.at_risk_customers },
                        { kpi: 'VIP', value: crmOverview.kpis.vip_customers },
                        { kpi: 'Panier moyen', value: crmOverview.kpis.average_basket },
                        { kpi: 'Dette clients', value: crmOverview.kpis.debt_balance },
                    ],
                },
                {
                    name: 'Segments',
                    columns: [
                        { key: 'label', label: 'Segment', width: 24 },
                        { key: 'description', label: trWeb('web_text.description_55f8eb', 'Description'), width: 38 },
                        { key: 'count', label: trWeb('web_text.clients_28e22f', 'Clients'), width: 12 },
                        { key: 'examples', label: 'Exemples', width: 40, format: (_value, row) => (row.examples || []).join(', ') },
                    ],
                    data: crmOverview.segments,
                },
            ],
        };
    };

    const buildProcurementExcel = (): ExcelConfig | null => {
        if (!procurementOverview) return null;
        return {
            title: 'Rapport procurement',
            period: periodLabel,
            storeName: procurementOverview.scope_label,
            filename: 'rapport_procurement_stockman',
            sheets: [
                {
                    name: 'Synthese',
                    columns: [
                        { key: 'kpi', label: 'Indicateur', width: 28 },
                        { key: 'value', label: trWeb('web_text.valeur_68f92b', 'Valeur'), width: 18 },
                    ],
                    data: [
                        { kpi: 'Depense livree', value: procurementOverview.kpis.total_spend },
                        { kpi: 'Fournisseurs', value: procurementOverview.kpis.suppliers_count },
                        { kpi: 'Commandes ouvertes', value: procurementOverview.kpis.open_orders },
                        { kpi: 'Score moyen', value: procurementOverview.kpis.average_supplier_score },
                        { kpi: 'Opportunites groupees', value: procurementOverview.kpis.group_opportunities },
                        { kpi: 'Besoins locaux', value: procurementOverview.kpis.local_replenishment_items },
                    ],
                },
                {
                    name: 'Classement',
                    columns: [
                        { key: 'supplier_name', label: trWeb('web_text.fournisseur_97d91d', 'Fournisseur'), width: 26 },
                        { key: 'kind', label: trWeb('web_text.type_3deb74', 'Type'), width: 12 },
                        { key: 'score', label: 'Score', width: 10 },
                        { key: 'score_label', label: trWeb('web_text.statut_659499', 'Statut'), width: 14 },
                        { key: 'total_spend', label: 'Depense', width: 14 },
                        { key: 'orders_count', label: trWeb('web_text.commandes_172759', 'Commandes'), width: 12 },
                        { key: 'avg_lead_time_days', label: t('reports_text.lead_time'), width: 10 },
                    ],
                    data: procurementOverview.supplier_ranking,
                },
                {
                    name: 'Suggestions locales',
                    columns: [
                        { key: 'store_name', label: trWeb('web_text.boutique_05236d', 'Boutique'), width: 20 },
                        { key: 'product_name', label: trWeb('web_text.produit_ff673d', 'Produit'), width: 28 },
                        { key: 'supplier_name', label: trWeb('web_text.fournisseur_97d91d', 'Fournisseur'), width: 24 },
                        { key: 'suggested_quantity', label: 'Suggestion', width: 12 },
                        { key: 'estimated_total', label: 'Budget estime', width: 16 },
                    ],
                    data: procurementOverview.local_suggestions,
                },
            ],
        };
    };

    const buildMultiStoreExcel = (): ExcelConfig | null => {
        if (!storeComparison) return null;
        return {
            title: 'Rapport multi-boutiques',
            period: periodLabel,
            storeName: t('reports_text.consolidated'),
            filename: 'rapport_multi_boutiques_stockman',
            sheets: [
                {
                    name: trWeb('web_text.boutiques_74c4f1', 'Boutiques'),
                    columns: [
                        { key: 'store_name', label: trWeb('web_text.boutique_05236d', 'Boutique'), width: 24 },
                        { key: 'revenue', label: trWeb('web_text.ca_09acbb', 'CA'), width: 14 },
                        { key: 'gross_profit', label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), width: 14 },
                        { key: 'sales_count', label: trWeb('web_text.tickets_5c622a', 'Tickets'), width: 10 },
                        { key: 'average_ticket', label: trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen'), width: 14 },
                        { key: 'stock_turnover_ratio', label: trWeb('web_text.rotation_906fe5', 'Rotation'), width: 10 },
                        { key: 'out_of_stock_count', label: trWeb('web_text.ruptures_d11d4f', 'Ruptures'), width: 10 },
                    ],
                    data: storeComparison.stores,
                },
            ],
        };
    };

    const handleExport = async (reportId: string, format: 'excel' | 'pdf') => {
        setExporting(`${reportId}-${format}`);
        try {
            let excelConfig: ExcelConfig | null = null;
            let pdfConfig: PDFConfig | null = null;

            switch (reportId) {
                case 'executive':
                    excelConfig = buildExecutiveExcel();
                    pdfConfig = buildExecutivePdf();
                    break;
                case 'stock':
                    excelConfig = buildStockExcel();
                    break;
                case 'finance':
                    excelConfig = buildFinanceExcel();
                    pdfConfig = buildFinancePdf();
                    break;
                case 'crm':
                    excelConfig = buildCrmExcel();
                    break;
                case 'procurement':
                    excelConfig = buildProcurementExcel();
                    break;
                case 'multi_store':
                    excelConfig = buildMultiStoreExcel();
                    break;
                default:
                    break;
            }

            if (format === 'excel' && excelConfig) {
                exportToExcel(excelConfig);
            } else if (format === 'pdf' && pdfConfig) {
                exportToPDF(pdfConfig);
            }
        } catch (err) {
            console.error(`Failed to export ${reportId}`, err);
        } finally {
            setExporting(null);
        }
    };

    const reportCards: ReportCard[] = [
        {
            id: 'executive',
            title: isRestaurantBusiness ? trWeb('web_text.synthese_etablissement_993968', 'Synthèse établissement') : t('reports_text.dashboard'),
            description: isRestaurantBusiness
                ? trWeb('web_text.synthese_direction_ca_marge_brute_additions_591dd6', 'Synthèse direction : CA, marge brute, additions, top plats et performance globale.')
                : trWeb('web_text.synthese_direction_ca_marge_tickets_rotation_9712f6', 'Synthèse direction : CA, marge, tickets, rotation et top produits.'),
            icon: TrendingUp,
            accent: 'from-sky-500/15 to-sky-500/5 border-sky-500/20',
            available: Boolean(executiveOverview),
            highlights: executiveOverview ? [
                trWeb('web_text.de_ca_5fe187', '{{v0}} de CA', { v0: (formatCurrency(executiveOverview.kpis.revenue)) }),
                trWeb('web_text.de_marge_brute_726939', '{{v0}} de marge brute', { v0: (formatCurrency(executiveOverview.kpis.gross_profit)) }),
                `${executiveOverview.kpis.sales_count} ticket(s)`,
            ] : [],
            excelLabel: 'Excel',
            pdfLabel: 'PDF',
        },
        {
            id: 'stock',
            title: isRestaurantBusiness ? trWeb('web_text.ingredients_ruptures_3c2275', 'Ingrédients & ruptures') : trWeb('web_text.stock_sante_0303cb', 'Stock & santé'),
            description: isRestaurantBusiness
                ? trWeb('web_text.ruptures_d_ingredients_seuils_bas_peremption_eb63a7', 'Ruptures d’ingrédients, seuils bas, péremption DLC et besoins de réapprovisionnement.')
                : trWeb('web_text.ruptures_surstocks_dormants_peremption_et_reappr_f8db24', 'Ruptures, surstocks, dormants, péremption et réapprovisionnement.'),
            icon: Package,
            accent: 'from-emerald-500/15 to-emerald-500/5 border-emerald-500/20',
            available: Boolean(stockHealth),
            highlights: stockHealth ? [
                `${stockHealth.kpis.out_of_stock_count} rupture(s)`,
                `${stockHealth.kpis.low_stock_count} stock(s) faible(s)`,
                `Rotation ${stockHealth.kpis.stock_turnover_ratio}`,
            ] : [],
            excelLabel: 'Excel',
        },
        {
            id: 'finance',
            title: 'Finance & ventes',
            description: trWeb('web_text.resultats_ventes_tva_factures_et_performance_79a0fc', 'Resultats, ventes, TVA, factures et performance financiere.'),
            icon: Receipt,
            accent: 'from-violet-500/15 to-violet-500/5 border-violet-500/20',
            available: Boolean(accountingStats),
            highlights: accountingStats ? [
                trWeb('web_text.de_revenus_df290d', '{{v0}} de revenus', { v0: (formatCurrency(accountingStats.revenue)) }),
                trWeb('web_text.de_resultat_net_618a1a', '{{v0}} de resultat net', { v0: (formatCurrency(accountingStats.net_profit)) }),
                t('reports_text.invoice_count', { count: invoiceHistory.length }),
            ] : [],
            excelLabel: 'Excel',
            pdfLabel: 'PDF',
        },
        {
            id: 'crm',
            title: isRestaurantBusiness ? 'Clients & ardoises' : trWeb('web_text.crm_fidelisation_1f87ba', 'CRM & fidélisation'),
            description: isRestaurantBusiness
                ? trWeb('web_text.habitues_ardoises_en_cours_fidelite_et_fba585', 'Habitués, ardoises en cours, fidélité et clients à relancer sur WhatsApp.')
                : trWeb('web_text.segments_clients_retention_dette_vip_et_5c270c', 'Segments clients, rétention, dette, VIP et priorités de relance.'),
            icon: Users,
            accent: 'from-rose-500/15 to-rose-500/5 border-rose-500/20',
            available: Boolean(crmOverview),
            highlights: crmOverview ? [
                `${crmOverview.kpis.active_customers} client(s) actif(s)`,
                `${crmOverview.kpis.at_risk_customers} a risque`,
                trWeb('web_text.de_dette_ed2ae7', '{{v0}} de dette', { v0: (formatCurrency(crmOverview.kpis.debt_balance)) }),
            ] : [],
            excelLabel: 'Excel',
        },
        {
            id: 'procurement',
            title: isRestaurantBusiness ? 'Achats & fournisseurs' : trWeb('web_text.approvisionnement_213d08', 'Approvisionnement'),
            description: isRestaurantBusiness
                ? trWeb('web_text.suivi_des_fournisseurs_d_ingredients_achats_031a49', 'Suivi des fournisseurs d’ingrédients, achats marché et besoins à commander.')
                : trWeb('web_text.classement_fournisseurs_besoins_locaux_et_opport_6233e2', 'Classement fournisseurs, besoins locaux et opportunités groupées.'),
            icon: Truck,
            accent: 'from-amber-500/15 to-amber-500/5 border-amber-500/20',
            available: Boolean(procurementOverview),
            highlights: procurementOverview ? [
                `${procurementOverview.kpis.suppliers_count} fournisseur(s)`,
                `${procurementOverview.kpis.group_opportunities} opportunite(s) groupee(s)`,
                trWeb('web_text.besoin_s_local_aux_b689bd', '{{v0}} besoin(s) local(aux)', { v0: (procurementOverview.kpis.local_replenishment_items) }),
            ] : [],
            excelLabel: 'Excel',
        },
        {
            id: 'multi_store',
            title: isRestaurantBusiness ? trWeb('web_text.benchmark_multi_etablissements_a565bf', 'Benchmark multi-établissements') : 'Benchmark multi-boutiques',
            description: t('reports_text.multi_store_description'),
            icon: Store,
            accent: 'from-primary/15 to-primary/5 border-primary/20',
            available: isOrgAdmin && Boolean(storeComparison),
            highlights: storeComparison ? [
                `${storeComparison.totals.store_count} boutique(s)`,
                t('reports_text.revenue', { revenue: formatCurrency(storeComparison.totals.revenue) }),
                `Rotation ${storeComparison.totals.stock_turnover_ratio}`,
            ] : [],
            excelLabel: 'Excel',
        },
    ];

    const reportsSteps: GuideStep[] = [
        {
            title: trWeb('web_text.role_de_la_bibliotheque_de_rapports_f0953a', 'Rôle de la bibliothèque de rapports'),
            content: trWeb('web_text.la_bibliotheque_de_rapports_centralise_tous_6d4884', 'La bibliothèque de rapports centralise tous les exports métier de votre activité. Chaque rapport est exportable en Excel ou PDF. Utilisez-les pour le pilotage mensuel, les réunions d\'équipe ou les déclarations fiscales.'),
        },
        {
            title: "Filtres globaux",
            content: trWeb('web_text.tous_les_rapports_s_adaptent_aux_755eff', 'Tous les rapports s\'adaptent aux filtres sélectionnés en haut de l\'écran.'),
            details: [
                { label: trWeb('web_text.periode_de2110', 'Période'), description: trWeb('web_text.boutons_rapides_7j_30j_90j_1an_2a6f37', 'Boutons rapides (7j, 30j, 90j, 1an) ou plage de dates personnalisée.'), type: 'filter' as const },
                { label: trWeb('web_text.boutique_05236d', 'Boutique'), description: trWeb('web_text.filtrez_les_donnees_par_boutique_active_79e75e', 'Filtrez les données par boutique active ou toutes boutiques confondues.'), type: 'filter' as const },
                { label: trWeb('web_text.categorie_fournisseur_5ad1e2', 'Catégorie / Fournisseur'), description: trWeb('web_text.affinez_certains_rapports_par_categorie_de_97cdc8', 'Affinez certains rapports par catégorie de produits ou fournisseur.'), type: 'filter' as const },
            ],
        },
        {
            title: trWeb('web_text.rapports_de_direction_78b8fa', 'Rapports de direction'),
            content: trWeb('web_text.vue_d_ensemble_pour_le_pilotage_349fe0', 'Vue d\'ensemble pour le pilotage stratégique de votre activité.'),
            details: [
                { label: trWeb('web_text.rapport_executif_4efba1', 'Rapport exécutif'), description: trWeb('web_text.synthese_ca_marge_depenses_resultat_net_17d132', 'Synthèse : CA, marge, dépenses, résultat net, tendance. Idéal pour la réunion mensuelle.'), type: 'card' as const },
                { label: trWeb('web_text.analyse_de_rentabilite_eceeea', 'Analyse de rentabilité'), description: trWeb('web_text.detail_des_marges_par_produit_categorie_25a892', 'Détail des marges par produit, catégorie et période.'), type: 'card' as const },
            ],
        },
        {
            title: trWeb('web_text.rapports_de_stock_780636', 'Rapports de stock'),
            content: trWeb('web_text.analyse_complete_de_votre_inventaire_et_6c734f', 'Analyse complète de votre inventaire et de ses mouvements.'),
            details: [
                { label: trWeb('web_text.etat_du_stock_62ac65', 'État du stock'), description: trWeb('web_text.valorisation_de_l_inventaire_actuel_par_161658', 'Valorisation de l\'inventaire actuel par produit et catégorie.'), type: 'card' as const },
                { label: trWeb('web_text.mouvements_de_stock_b5ee40', 'Mouvements de stock'), description: trWeb('web_text.historique_des_entrees_sorties_et_ajustements_1ca0dd', 'Historique des entrées, sorties et ajustements sur la période.'), type: 'card' as const },
                { label: trWeb('web_text.analyse_abc_c9d424', 'Analyse ABC'), description: trWeb('web_text.classement_des_produits_par_contribution_au_f2a833', 'Classement des produits par contribution au CA (A/B/C).'), type: 'card' as const },
            ],
        },
        {
            title: "Rapports financiers",
            content: trWeb('web_text.documents_comptables_et_analyses_financieres_0877ca', 'Documents comptables et analyses financières.'),
            details: [
                { label: trWeb('web_text.compte_de_resultat_a29252', 'Compte de résultat'), description: trWeb('web_text.ca_cout_des_ventes_marge_brute_e31322', 'CA, coût des ventes, marge brute, dépenses, résultat net.'), type: 'card' as const },
                { label: trWeb('web_text.rapport_de_caisse_c5abd3', 'Rapport de caisse'), description: trWeb('web_text.detail_des_encaissements_par_mode_de_b46090', 'Détail des encaissements par mode de paiement.'), type: 'card' as const },
                { label: trWeb('web_text.rapport_de_tva_48d3c8', 'Rapport de TVA'), description: trWeb('web_text.recapitulatif_de_la_tva_collectee_sur_09a0e5', 'Récapitulatif de la TVA collectée sur la période.'), type: 'card' as const },
            ],
        },
        {
            title: trWeb('web_text.rapports_crm_et_achats_97c4c1', 'Rapports CRM et achats'),
            content: trWeb('web_text.analyse_de_la_clientele_et_des_35c137', 'Analyse de la clientèle et des approvisionnements.'),
            details: [
                { label: "Rapport clients", description: trWeb('web_text.top_clients_fidelite_dettes_en_cours_2d3db3', 'Top clients, fidélité, dettes en cours, nouveaux clients.'), type: 'card' as const },
                { label: "Rapport fournisseurs", description: trWeb('web_text.depenses_par_fournisseur_delais_moyens_performan_615234', 'Dépenses par fournisseur, délais moyens, performance.'), type: 'card' as const },
            ],
        },
        {
            title: trWeb('web_text.exporter_un_rapport_39bb10', 'Exporter un rapport'),
            content: trWeb('web_text.chaque_carte_de_rapport_dispose_de_490826', 'Chaque carte de rapport dispose de boutons d\'export.'),
            details: [
                { label: "Bouton Excel", description: trWeb('web_text.telecharge_les_donnees_brutes_en_tableur_c25110', 'Télécharge les données brutes en tableur (.xlsx). Idéal pour retravailler les données ou les importer dans votre logiciel comptable.'), type: 'button' as const },
                { label: trWeb('web_text.bouton_pdf_3b3f17', 'Bouton PDF'), description: trWeb('web_text.genere_un_rapport_mis_en_page_da652d', 'Génère un rapport mis en page, prêt à imprimer ou partager.'), type: 'button' as const },
            ],
        },
    ];

    return (
        <div className="flex-1 overflow-y-auto bg-background custom-scrollbar p-8">
            <ScreenGuide steps={reportsSteps} guideKey="reports_tour" />
            <div className="max-w-7xl mx-auto space-y-8">
                <div className="glass-card p-6">
                    <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.28em] text-slate-500">Reports center</p>
                            <h1 className="text-3xl font-black text-white mt-2">{trWeb('web_text.bibliotheque_de_rapports_1c91df', 'Bibliotheque de rapports')}</h1>
                            <p className="text-slate-400 mt-3 max-w-3xl">
                                {trWeb('web_text.retrouvez_vos_exports_metier_au_meme_dbe0d4', 'Retrouvez vos exports metier au meme endroit: direction, stock, finance, CRM, achats et multi-boutiques.')} </p>
                        </div>
                        <div className="flex flex-wrap gap-3 text-xs">
                            <span className="px-3 py-2 rounded-2xl bg-white/5 border border-white/10 text-slate-300">
                                {t('reports_text.period', { period: periodLabel })}
                            </span>
                            <span className="px-3 py-2 rounded-2xl bg-white/5 border border-white/10 text-slate-300">
                                Portee : {scopeLabel}
                            </span>
                            <button
                                onClick={() => window.location.reload()}
                                className="px-3 py-2 rounded-2xl bg-white/5 border border-white/10 text-slate-300 hover:text-white hover:bg-white/10 transition-all inline-flex items-center gap-2"
                            >
                                <RefreshCcw size={14} />
                                Recharger
                            </button>
                        </div>
                    </div>
                </div>

                {error && (
                    <div className="glass-card p-5 border border-rose-500/20 bg-rose-500/5 text-rose-300">
                        {error}
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="glass-card p-5">
                        <p className="text-[10px] font-black uppercase text-slate-500">Rapports disponibles</p>
                        <p className="text-2xl font-black text-white mt-2">{reportCards.filter((card) => card.available).length}</p>
                        <p className="text-xs text-slate-400 mt-2">{trWeb('web_text.prets_a_exporter_sur_votre_perimetre_07f5b7', 'Prets a exporter sur votre perimetre.')}</p>
                    </div>
                    <div className="glass-card p-5">
                        <p className="text-[10px] font-black uppercase text-slate-500">Ventes chargees</p>
                        <p className="text-2xl font-black text-white mt-2">{salesHistory.length}</p>
                        <p className="text-xs text-slate-400 mt-2">{trWeb('web_text.historique_comptable_utilise_pour_les_exports_ae2093', 'Historique comptable utilise pour les exports finance.')}</p>
                    </div>
                    <div className="glass-card p-5">
                        <p className="text-[10px] font-black uppercase text-slate-500">Factures chargees</p>
                        <p className="text-2xl font-black text-white mt-2">{invoiceHistory.length}</p>
                        <p className="text-xs text-slate-400 mt-2">{t('reports_text.current_invoices')}</p>
                    </div>
                    <div className="glass-card p-5">
                        <p className="text-[10px] font-black uppercase text-slate-500">Mode d export</p>
                        <p className="text-2xl font-black text-white mt-2">Excel + PDF</p>
                        <p className="text-xs text-slate-400 mt-2">{trWeb('web_text.selon_le_type_de_rapport_et_2ecf3b', 'Selon le type de rapport et les donnees disponibles.')}</p>
                    </div>
                </div>

                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {[1, 2, 3, 4, 5, 6].map((index) => (
                            <div key={index} className="h-72 glass-card animate-pulse" />
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {reportCards.filter((card) => card.available).map((card) => {
                            const Icon = card.icon;
                            return (
                                <div key={card.id} className={`glass-card p-6 bg-gradient-to-br ${card.accent} space-y-5`}>
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center text-white">
                                            <Icon size={22} />
                                        </div>
                                        <div className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-[0.18em] text-slate-300">
                                            {card.id === 'multi_store' ? 'Org admin' : 'Pret'}
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-xl font-black text-white">{card.title}</h3>
                                        <p className="text-sm text-slate-300 mt-2 leading-relaxed">{card.description}</p>
                                    </div>

                                    <div className="space-y-2">
                                        {card.highlights.map((highlight, index) => (
                                            <div key={index} className="flex items-center gap-2 text-sm text-slate-200">
                                                <Layers3 size={14} className="text-primary shrink-0" />
                                                <span>{highlight}</span>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="pt-4 border-t border-white/10 flex flex-wrap gap-3">
                                        {card.excelLabel && (
                                            <button
                                                onClick={() => handleExport(card.id, 'excel')}
                                                disabled={Boolean(exporting)}
                                                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm font-black text-emerald-300 hover:bg-emerald-500/20 transition-all disabled:opacity-50"
                                            >
                                                {exporting === `${card.id}-excel` ? <RefreshCcw size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
                                                {card.excelLabel}
                                            </button>
                                        )}
                                        {card.pdfLabel && (
                                            <button
                                                onClick={() => handleExport(card.id, 'pdf')}
                                                disabled={Boolean(exporting)}
                                                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-2xl bg-primary/15 border border-primary/30 px-4 py-3 text-sm font-black text-white hover:bg-primary/25 transition-all disabled:opacity-50"
                                            >
                                                {exporting === `${card.id}-pdf` ? <RefreshCcw size={16} className="animate-spin" /> : <FileText size={16} />}
                                                {card.pdfLabel}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {!loading && !reportCards.some((card) => card.available) && (
                    <div className="glass-card p-16 text-center text-slate-500">
                        <Download size={56} className="mx-auto mb-4 opacity-10" />
                        <p className="text-xl">{trWeb('web_text.aucun_rapport_n_est_disponible_sur_baddef', 'Aucun rapport n\'est disponible sur ce perimetre pour le moment.')}</p>
                    </div>
                )}
            </div>
        </div>
    );
}
