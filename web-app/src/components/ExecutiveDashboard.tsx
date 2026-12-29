'use client';

import { moneyFractionDigits } from '../lib/moneyFormat';
import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    Activity,
    Boxes,
    CircleDollarSign,
    Clock3,
    Package,
    Repeat,
    Search,
    ShoppingCart,
    Store,
    Target,
    TrendingUp,
    Zap,
} from 'lucide-react';
import { analytics, AnalyticsExecutiveOverview, AnalyticsKpiDetail, ai as aiApi } from '../services/api';
import { useAnalyticsFilters } from '../contexts/AnalyticsFiltersContext';
import { useTranslation } from 'react-i18next';
import KpiCard from './analytics/KpiCard';
import BusinessInsightInfoModal, {
    InsightInfoButton,
    hasSufficientHealthData,
    hasSufficientPredictionData,
    resolveHealthComponentPoints,
} from './analytics/BusinessInsightInfoModal';
import AnalyticsKpiDetailsModal from './analytics/AnalyticsKpiDetailsModal';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb, getWebLocale } from '../lib/webText';

interface ExecutiveDashboardProps {
    onNavigate?: (tab: string) => void;
    canUseAdvancedAnalytics: boolean;
}

function formatCurrency(amount: number, currency = 'XOF') {
    try {
        return new Intl.NumberFormat(getWebLocale(), {
            style: 'currency',
            currency,
            minimumFractionDigits: moneyFractionDigits(amount || 0, currency),
            maximumFractionDigits: moneyFractionDigits(amount || 0, currency),
        }).format(amount || 0);
    } catch {
        return `${(amount || 0).toLocaleString(getWebLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
    }
}

function toPercent(delta: number) {
    return Number.isFinite(delta) ? delta * 100 : 0;
}

export default function ExecutiveDashboard({ onNavigate, canUseAdvancedAnalytics }: ExecutiveDashboardProps) {
    const { t } = useTranslation();
    const { filters } = useAnalyticsFilters();
    const [overview, setOverview] = useState<AnalyticsExecutiveOverview | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detail, setDetail] = useState<AnalyticsKpiDetail | null>(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const [healthScore, setHealthScore] = useState<any>(null);
    const [prediction, setPrediction] = useState<any>(null);
    const [insightInfoModal, setInsightInfoModal] = useState<'health' | 'prediction' | null>(null);
    const [contextualTips, setContextualTips] = useState<any[]>([]);
    const [nlQuery, setNlQuery] = useState('');
    const [nlResult, setNlResult] = useState<any>(null);
    const [nlLoading, setNlLoading] = useState(false);
    const hasCustomRange = filters.useCustomRange && !!filters.startDate && !!filters.endDate;
    const analyticsFilters = {
        ...(hasCustomRange ? { start_date: filters.startDate, end_date: filters.endDate } : { days: filters.days }),
        store_id: filters.storeId || undefined,
        category_id: filters.categoryId || undefined,
        supplier_id: filters.supplierId || undefined,
    };
    const periodLabel = hasCustomRange
        ? trWeb('web_text.du_au_2e8725', 'Du {{v0}} au {{v1}}', { v0: (new Date(filters.startDate).toLocaleDateString(getWebLocale())), v1: (new Date(filters.endDate).toLocaleDateString(getWebLocale())) })
        : `${filters.days} derniers jours`;

    useEffect(() => {
        let cancelled = false;
        const loadOverview = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await analytics.getExecutiveOverview(analyticsFilters);
                if (!cancelled) setOverview(response);
            } catch (err) {
                if (cancelled) return;
                console.error(err);
                setError(t('executive_text.load_error'));
            } finally {
                if (!cancelled) setLoading(false);
            }

            if (cancelled || !canUseAdvancedAnalytics) return;
            Promise.allSettled([
                aiApi.businessHealthScore(analyticsFilters),
                aiApi.dashboardPrediction({
                    store_id: analyticsFilters.store_id,
                    category_id: analyticsFilters.category_id,
                    supplier_id: analyticsFilters.supplier_id,
                }),
                aiApi.contextualTips(),
            ]).then(([healthRes, predictionRes, tipsRes]) => {
                if (cancelled) return;
                if (healthRes.status === 'fulfilled') setHealthScore(healthRes.value);
                if (predictionRes.status === 'fulfilled') setPrediction(predictionRes.value);
                if (tipsRes.status === 'fulfilled') setContextualTips(tipsRes.value?.tips || []);
            });
        };

        loadOverview();
        return () => { cancelled = true; };
    }, [canUseAdvancedAnalytics, filters.categoryId, filters.days, filters.endDate, filters.startDate, filters.storeId, filters.supplierId, filters.useCustomRange, t]);

    if (loading && !overview) {
        return (
            <div className="flex flex-1 items-center justify-center bg-background">
                <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
            </div>
        );
    }

    if (error || !overview) {
        return (
            <div className="m-6 rounded-3xl border border-rose-500/20 bg-rose-500/10 p-6 text-rose-200">
                {error || trWeb('web_text.aucune_donnee_analytique_disponible_fa4450', 'Aucune donnee analytique disponible.')}
            </div>
        );
    }

    const currency = overview.currency || 'XOF';
    const predictionDelta = Number(prediction?.delta_vs_last_month || 0);
    const kpis = {
        revenue: Number(overview.kpis?.revenue || 0),
        revenue_delta: Number(overview.kpis?.revenue_delta || 0),
        gross_profit: Number(overview.kpis?.gross_profit || 0),
        gross_profit_delta: Number(overview.kpis?.gross_profit_delta || 0),
        sales_count: Number(overview.kpis?.sales_count || 0),
        average_ticket: Number(overview.kpis?.average_ticket || 0),
        average_ticket_delta: Number(overview.kpis?.average_ticket_delta || 0),
        stock_value: Number(overview.kpis?.stock_value || 0),
        stock_turnover_ratio: Number(overview.kpis?.stock_turnover_ratio || 0),
        low_stock_count: Number(overview.kpis?.low_stock_count || 0),
        out_of_stock_count: Number(overview.kpis?.out_of_stock_count || 0),
        dormant_products_count: Number(overview.kpis?.dormant_products_count || 0),
        total_products: Number(overview.kpis?.total_products || 0),
    };
    const topProducts = Array.isArray(overview.top_products) ? overview.top_products : [];
    const topCategories = Array.isArray(overview.top_categories) ? overview.top_categories : [];

    const openDetail = async (metric: string) => {
        setDetailOpen(true);
        setDetailLoading(true);
        try {
            const response = await analytics.getKpiDetails('executive', metric, analyticsFilters);
            setDetail(response);
        } catch (err) {
            console.error(err);
            setDetail({
                title: t('executive_text.detail_title'),
                description: t('executive_text.detail_error'),
                export_name: 'detail_indisponible',
                columns: [],
                rows: [],
                total_rows: 0,
            });
        } finally {
            setDetailLoading(false);
        }
    };

    const handleNaturalQuery = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!nlQuery.trim()) return;
        setNlLoading(true);
        setNlResult(null);
        try {
            const response = await aiApi.naturalQuery(nlQuery.trim(), filters.storeId || undefined);
            setNlResult(response);
        } catch {
            setNlResult({ answer: 'Erreur lors de la recherche.', data: [] });
        } finally {
            setNlLoading(false);
        }
    };

    const executiveSteps: GuideStep[] = [
        {
            title: trWeb('web_text.role_du_cockpit_executif_5ddeb8', 'Rôle du cockpit exécutif'),
            content: trWeb('web_text.ce_tableau_de_bord_sert_a_08a2a1', 'Ce tableau de bord sert à piloter un commerce avec une lecture consolidée du chiffre d\'affaires, de la marge, du stock et des priorités d\'action.'),
        },
        {
            title: trWeb('web_text.utilisation_de_l_ia_e1b549', 'Utilisation de l\'IA'),
            content: trWeb('web_text.les_blocs_ia_de_ce_dashboard_2657d3', 'Les blocs IA de ce dashboard aident à lire la santé du commerce, estimer la fin de mois, explorer les données en langage naturel et faire ressortir les actions utiles.'),
            details: [
                { label: trWeb('web_text.sante_business_5e14ad', 'Santé business'), description: trWeb('web_text.le_score_resume_plusieurs_signaux_metier_ecebcb', 'Le score résume plusieurs signaux métier. Il apparaît quand l\'analyse peut être calculée à partir de vos données réelles.'), type: 'card' },
                { label: trWeb('web_text.projection_fin_de_mois_b6fa6d', 'Projection fin de mois'), description: trWeb('web_text.cette_carte_estime_le_chiffre_d_ef69a1', 'Cette carte estime le chiffre d\'affaires de fin de mois. Elle devient utile quand l\'historique de ventes est suffisant.'), type: 'card' },
                { label: 'Recherche langage naturel', description: trWeb('web_text.posez_une_question_libre_pour_interroger_bce3ed', 'Posez une question libre pour interroger vos données. Le résultat n\'apparaît qu\'après clic sur Chercher.'), type: 'button' },
                { label: trWeb('web_text.conseils_du_moment_cd8ce8', 'Conseils du moment'), description: trWeb('web_text.les_conseils_apparaissent_seulement_quand_une_f52231', 'Les conseils apparaissent seulement quand une situation utile est détectée. L\'absence de conseil ne signifie pas une panne.'), type: 'tip' },
            ],
        },
        {
            title: trWeb('web_text.kpi_et_details_965089', 'KPI et détails'),
            content: trWeb('web_text.les_cartes_kpi_du_haut_donnent_462327', 'Les cartes KPI du haut donnent la vue de synthèse. Cliquez sur une carte pour ouvrir le détail analytique correspondant.'),
        },
    ];

    return (
        <>
        <div className="flex-1 overflow-y-auto bg-background px-6 pb-8 pt-6 custom-scrollbar">
            <ScreenGuide guideKey="executive_dashboard_tour" steps={executiveSteps} />
            <div className="mb-8 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
                <div>
                    <p className="text-xs font-black uppercase tracking-[0.24em] text-primary">{t('executive_dashboard.label')}</p>
                    <h1 className="mt-2 text-3xl font-black tracking-tight text-white">{t('executive_dashboard.title')}</h1>
                    {overview.scope_label ? (
                        <p className="mt-2 text-xs font-black uppercase tracking-[0.18em] text-slate-500">
                            {overview.scope_label}
                        </p>
                    ) : null}
                    <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                        {overview.summary}
                    </p>
                </div>
                <div className="flex flex-wrap gap-3">
                    <button
                        onClick={() => onNavigate?.('multi_stores')}
                        className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-black text-white transition hover:border-primary/30 hover:text-primary"
                    >
                        <Store size={16} />
                        {t('executive_dashboard.compare_stores')}
                    </button>
                    <button
                        onClick={() => onNavigate?.('inventory')}
                        className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-black text-white transition hover:border-primary/30 hover:text-primary"
                    >
                        <Package size={16} />
                        {t('executive_dashboard.open_stock')}
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <KpiCard
                    icon={CircleDollarSign}
                    label={trWeb('web_text.chiffre_d_affaires_0a341b', 'Chiffre d\'affaires')}
                    value={formatCurrency(kpis.revenue, currency)}
                    hint={periodLabel}
                    delta={toPercent(kpis.revenue_delta)}
                    onClick={() => openDetail('revenue')}
                />
                <KpiCard
                    icon={TrendingUp}
                    label={trWeb('web_text.marge_brute_72223e', 'Marge brute')}
                    value={formatCurrency(kpis.gross_profit, currency)}
                    hint={t('executive_text.margin_hint')}
                    delta={toPercent(kpis.gross_profit_delta)}
                    onClick={() => openDetail('gross_profit')}
                />
                <KpiCard
                    icon={ShoppingCart}
                    label={trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen')}
                    value={formatCurrency(kpis.average_ticket, currency)}
                    hint={t('executive_text.sales_hint', { count: kpis.sales_count, period: periodLabel })}
                    delta={toPercent(kpis.average_ticket_delta)}
                    onClick={() => openDetail('average_ticket')}
                />
                <KpiCard
                    icon={Boxes}
                    label="Stock valorise"
                    value={formatCurrency(kpis.stock_value, currency)}
                    hint={`${kpis.total_products} produits suivis`}
                    onClick={() => openDetail('stock_value')}
                />
                <KpiCard
                    icon={Repeat}
                    label={trWeb('web_text.rotation_du_stock_4cf23a', 'Rotation du stock')}
                    value={`${kpis.stock_turnover_ratio.toFixed(2)}x`}
                    hint={t('executive_text.turnover_hint')}
                    onClick={() => openDetail('stock_turnover_ratio')}
                />
                <KpiCard
                    icon={Package}
                    label="Produits a stock bas"
                    value={kpis.low_stock_count.toLocaleString(getWebLocale())}
                    hint="Produits a traiter rapidement"
                    onClick={() => openDetail('low_stock_count')}
                />
                <KpiCard
                    icon={AlertTriangle}
                    label={trWeb('web_text.ruptures_d11d4f', 'Ruptures')}
                    value={kpis.out_of_stock_count.toLocaleString(getWebLocale())}
                    hint="Produits a zero stock"
                    onClick={() => openDetail('out_of_stock_count')}
                />
                <KpiCard
                    icon={Clock3}
                    label="Stock dormant"
                    value={kpis.dormant_products_count.toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.aucune_vente_depuis_30_jours_b58ca2', 'Aucune vente depuis 30 jours')}
                    onClick={() => openDetail('dormant_products_count')}
                />
            </div>

            {canUseAdvancedAnalytics && <>
            <section className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="rounded-3xl border border-emerald-500/15 bg-gradient-to-br from-emerald-500/8 to-transparent p-6">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <Activity size={18} className="text-emerald-500" />
                            <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-600 dark:text-emerald-300">{trWeb('web_text.sante_business_5e14ad', 'Santé business')}</p>
                        </div>
                        <InsightInfoButton
                            accent="emerald"
                            label="Comprendre le calcul du score Santé Business"
                            onClick={() => setInsightInfoModal('health')}
                        />
                    </div>
                    {healthScore ? (() => {
                        const healthReady = hasSufficientHealthData(healthScore);
                        const scoreColorClass = !healthReady
                            ? 'theme-text-muted'
                            : healthScore.color === 'green'
                                ? 'text-emerald-500'
                                : healthScore.color === 'orange'
                                    ? 'text-amber-500'
                                    : 'text-rose-500';
                        return (
                            <>
                                <div className="mt-5 flex items-center gap-6">
                                    <div className="relative h-28 w-28 shrink-0">
                                        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                                            <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="10" />
                                            {healthReady && (
                                                <circle
                                                    cx="60"
                                                    cy="60"
                                                    r="52"
                                                    fill="none"
                                                    stroke={healthScore.color === 'green' ? '#10B981' : healthScore.color === 'orange' ? '#F59E0B' : '#EF4444'}
                                                    strokeWidth="10"
                                                    strokeLinecap="round"
                                                    strokeDasharray={`${(Math.min(Math.max(healthScore.score || 0, 0), 100) / 100) * 327} 327`}
                                                />
                                            )}
                                        </svg>
                                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                                            <span className={`text-2xl font-black ${scoreColorClass}`}>
                                                {healthReady ? healthScore.score : '—'}
                                            </span>
                                            <span className="text-[10px] font-black uppercase tracking-widest theme-text-muted">/100</span>
                                        </div>
                                    </div>
                                    <div className="flex-1 space-y-3">
                                        {([
                                            { key: 'margin', label: trWeb('web_text.marge_d9ef1a', 'Marge'), max: 30 },
                                            { key: 'rotation', label: trWeb('web_text.rotation_906fe5', 'Rotation'), max: 20 },
                                            { key: 'debt_recovery', label: trWeb('web_text.recouvrement_0411a0', 'Recouvrement'), max: 20 },
                                            { key: 'trend', label: trWeb('web_text.tendance_ca_f3a677', 'Tendance CA'), max: 30 },
                                        ] as const).map(({ key, label, max }) => {
                                            const value = resolveHealthComponentPoints(healthScore, key, max);
                                            const percent = healthReady && max > 0 ? (value / max) * 100 : 0;
                                            return (
                                                <div key={key} className="flex items-center gap-3">
                                                    <span className="w-24 truncate text-[10px] font-black uppercase tracking-wider theme-text-muted">{label}</span>
                                                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-500/15">
                                                        {healthReady && (
                                                            <div
                                                                className={`h-full rounded-full ${percent >= 70 ? 'bg-emerald-500' : percent >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`}
                                                                style={{ width: `${Math.min(percent, 100)}%` }}
                                                            />
                                                        )}
                                                    </div>
                                                    <span className="w-12 text-right text-xs font-bold theme-text">
                                                        {healthReady ? `${value.toFixed(0)}/${max}` : `—/${max}`}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                {!healthReady && (
                                    <p className="mt-3 text-xs font-semibold theme-text-muted">
                                        En attente de vos premières ventes sur la période sélectionnée.
                                    </p>
                                )}
                            </>
                        );
                    })() : (
                        <p className="mt-5 text-sm theme-text-muted">{trWeb('web_text.le_score_apparaitra_des_que_l_002456', 'Le score apparaîtra dès que l’analyse pourra être calculée à partir de vos données.')}</p>
                    )}
                </div>

                <div className="rounded-3xl border border-violet-500/15 bg-gradient-to-br from-violet-500/8 to-transparent p-6">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <Target size={18} className="text-violet-500" />
                            <p className="text-xs font-black uppercase tracking-[0.2em] text-violet-600 dark:text-violet-300">{trWeb('web_text.projection_fin_de_mois_b6fa6d', 'Projection fin de mois')}</p>
                        </div>
                        <InsightInfoButton
                            accent="violet"
                            label="Comprendre le calcul de la Projection fin de mois"
                            onClick={() => setInsightInfoModal('prediction')}
                        />
                    </div>
                    {prediction ? (() => {
                        const predictionReady = hasSufficientPredictionData(prediction);
                        const hasPrevMonth =
                            prediction.has_prev_month === true ||
                            (prediction.has_prev_month === undefined && Number(prediction.prev_month_revenue ?? 0) > 0);
                        return (
                            <div className="mt-5">
                                <p className={`text-3xl font-black ${predictionReady ? 'theme-text' : 'theme-text-muted'}`}>
                                    {predictionReady ? formatCurrency(prediction.projected_revenue, currency) : '—'}
                                </p>
                                <p className="mt-1 text-xs font-bold uppercase tracking-widest theme-text-muted">
                                    {predictionReady
                                        ? trWeb('web_text.estime_fin_de_mois_ca458d', 'Estimé fin de mois')
                                        : 'En attente de vos premières ventes'}
                                </p>
                                <div className="mt-5">
                                    <div className="mb-1 flex items-center justify-between text-[11px] theme-text-muted">
                                        <span>Actuel : {formatCurrency(prediction.current_revenue || 0, currency)}</span>
                                        <span>J{prediction.days_elapsed}/{prediction.days_in_month}</span>
                                    </div>
                                    <div className="h-2 overflow-hidden rounded-full bg-slate-500/15">
                                        {predictionReady && (
                                            <div
                                                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-primary"
                                                style={{ width: `${Math.min((prediction.current_revenue / Math.max(prediction.projected_revenue, 1)) * 100, 100)}%` }}
                                            />
                                        )}
                                    </div>
                                </div>
                                {predictionReady ? (
                                    <>
                                        {hasPrevMonth ? (
                                            <div className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-black ${
                                                predictionDelta >= 0
                                                    ? 'border border-emerald-500/20 bg-emerald-500/10 text-emerald-500'
                                                    : 'border border-rose-500/20 bg-rose-500/10 text-rose-500'
                                            }`}>
                                                <TrendingUp size={14} className={predictionDelta < 0 ? 'rotate-180' : ''} />
                                                {predictionDelta >= 0 ? '+' : ''}{predictionDelta.toFixed(1)}% vs mois dernier
                                            </div>
                                        ) : (
                                            <div className="mt-4 inline-flex items-center gap-2 rounded-full border theme-border bg-slate-500/10 px-3 py-1.5 text-xs font-semibold theme-text-muted">
                                                Premier mois d’activité suivi
                                            </div>
                                        )}
                                        <p className="mt-3 text-[10px] font-black uppercase tracking-widest theme-text-muted">
                                            {prediction.confidence === 'high'
                                                ? trWeb('web_text.confiance_elevee_bc1e4c', 'Confiance élevée')
                                                : prediction.confidence === 'medium'
                                                    ? trWeb('web_text.confiance_moyenne_c1e715', 'Confiance moyenne')
                                                    : trWeb('web_text.confiance_faible_6291dd', 'Confiance faible')}
                                        </p>
                                    </>
                                ) : (
                                    <p className="mt-4 text-xs theme-text-muted">
                                        Enregistrez vos premières ventes ce mois-ci pour activer l’estimation automatique de fin de mois.
                                    </p>
                                )}
                            </div>
                        );
                    })() : (
                        <p className="mt-5 text-sm theme-text-muted">{trWeb('web_text.la_projection_mensuelle_s_affichera_des_fc675d', 'La projection mensuelle s’affichera dès qu’il y aura assez d’historique pour l’estimation.')}</p>
                    )}
                </div>
            </section>

            <section className="mt-6 rounded-3xl border border-white/10 bg-white/[0.04] p-6">
                <div className="flex items-center gap-2">
                    <Zap size={16} className="text-primary" />
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">Recherche langage naturel</p>
                </div>
                <form onSubmit={handleNaturalQuery} className="mt-4 flex flex-col gap-3 lg:flex-row">
                    <div className="relative flex-1">
                        <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
                        <input
                            type="text"
                            value={nlQuery}
                            onChange={(e) => {
                                setNlQuery(e.target.value);
                                setNlResult(null);
                            }}
                            placeholder={trWeb('web_text.posez_une_question_ex_top_produits_855d3e', 'Posez une question… ex : top produits ce mois, stock bas, dettes clients')}
                            className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pl-11 pr-4 text-sm text-white outline-none transition focus:border-primary/40"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={nlLoading || !nlQuery.trim()}
                        className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary/15 px-5 py-3 text-sm font-black text-primary transition hover:bg-primary/20 disabled:opacity-40"
                    >
                        {nlLoading ? <div className="h-4 w-4 animate-spin rounded-full border border-primary/40 border-t-primary" /> : <Zap size={14} />}
                        Chercher
                    </button>
                </form>
                {nlResult ? (
                    <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                        <p className="text-sm font-bold text-white">{nlResult.answer}</p>
                        {Array.isArray(nlResult.data) && nlResult.data.length > 0 && (
                            <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
                                {nlResult.data.slice(0, 12).map((item: any, index: number) => (
                                    <div key={`${item.label || 'item'}-${index}`} className="rounded-xl border border-white/5 bg-surface/80 p-3">
                                        <p className="truncate text-[10px] font-black uppercase tracking-widest text-slate-500">{item.label}</p>
                                        <p className="mt-1 text-sm font-black text-white">{typeof item.value === 'number' ? item.value.toLocaleString(getWebLocale()) : item.value}</p>
                                        {item.revenue != null && <p className="mt-1 text-[10px] text-slate-500">{item.revenue.toLocaleString(getWebLocale())} {trWeb('web_text.ca_09acbb', 'CA')}</p>}
                                        {item.threshold != null && <p className="mt-1 text-[10px] text-rose-400">{trWeb('web_text.seuil_6083b9', 'Seuil :')} {item.threshold}</p>}
                                    </div>
                                ))}
                            </div>
                        )}
                        {nlResult.resolved_by === 'llm' && (
                            <p className="mt-3 text-[10px] italic text-slate-600">{trWeb('web_text.interprete_par_ia_7979f1', 'Interprété par IA')}</p>
                        )}
                    </div>
                ) : (
                    <p className="mt-4 text-sm text-slate-500">{trWeb('web_text.utilise_une_question_libre_pour_explorer_6569f0', 'Utilise une question libre pour explorer rapidement tes données métier.')}</p>
                )}
            </section>

            <section className="mt-6 rounded-3xl border border-amber-500/15 bg-amber-500/5 p-6">
                <div className="flex items-center gap-2">
                    <AlertTriangle size={16} className="text-amber-400" />
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-amber-300">{trWeb('web_text.conseils_du_moment_cd8ce8', 'Conseils du moment')}</p>
                </div>
                {contextualTips.length > 0 ? (
                    <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
                        {contextualTips.map((tip: any) => (
                            <div
                                key={tip.id}
                                className="rounded-2xl border border-white/10 bg-surface/80 p-4"
                                style={{ borderLeftColor: `${tip.color}55`, borderLeftWidth: 3 }}
                            >
                                <p className="text-sm font-black text-white">{tip.title}</p>
                                <p className="mt-2 text-xs leading-6 text-slate-400">{tip.message}</p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="mt-4 text-sm text-slate-500">{trWeb('web_text.les_conseils_proactifs_apparaitront_ici_des_cabc64', 'Les conseils proactifs apparaîtront ici dès qu’une situation utile à signaler sera détectée.')}</p>
                )}
            </section>

            </>}
            {overview.recommendations?.length ? (
                <section className="mt-6 rounded-3xl border border-primary/20 bg-primary/5 p-6">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">{t('executive_text.recommendations')}</p>
                    <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
                        {overview.recommendations.map((recommendation, index) => (
                            <div
                                key={`${index}-${recommendation}`}
                                className="rounded-2xl border border-white/10 bg-surface/80 px-4 py-4 text-sm leading-6 text-slate-200"
                            >
                                {recommendation}
                            </div>
                        ))}
                    </div>
                </section>
            ) : null}

            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
                <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">Top produits</p>
                            <h2 className="mt-2 text-xl font-black text-white">{trWeb('web_text.ce_qui_tire_le_chiffre_d_1a3a44', 'Ce qui tire le chiffre d\'affaires')}</h2>
                        </div>
                    </div>

                    <div className="mt-5 overflow-hidden rounded-2xl border border-white/10">
                        <div className="grid grid-cols-[1.5fr_0.7fr_0.8fr_0.8fr] bg-white/5 px-4 py-3 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                            <span>{trWeb('web_text.produit_ff673d', 'Produit')}</span>
                            <span className="text-right">{trWeb('web_text.qte_17cabb', 'Qte')}</span>
                            <span className="text-right">{trWeb('web_text.ca_09acbb', 'CA')}</span>
                            <span className="text-right">{trWeb('web_text.marge_d9ef1a', 'Marge')}</span>
                        </div>
                        {topProducts.length === 0 ? (
                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                {trWeb('web_text.aucun_produit_vendu_sur_la_periode_f675c8', 'Aucun produit vendu sur la periode filtree.')} </div>
                        ) : (
                            topProducts.map((product) => (
                                <div
                                    key={product.product_id}
                                    className="grid grid-cols-[1.5fr_0.7fr_0.8fr_0.8fr] items-center border-t border-white/5 px-4 py-3 text-sm"
                                >
                                    <span className="truncate font-bold text-white">{product.name}</span>
                                    <span className="text-right text-slate-300">{product.quantity.toLocaleString(getWebLocale())}</span>
                                    <span className="text-right font-bold text-emerald-400">{formatCurrency(product.revenue, currency)}</span>
                                    <span className="text-right text-slate-300">{formatCurrency(product.gross_profit, currency)}</span>
                                </div>
                            ))
                        )}
                    </div>
                </section>

                <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t('executive_text.top_categories')}</p>
                    <h2 className="mt-2 text-xl font-black text-white">{trWeb('web_text.les_rayons_qui_performent_f86d0c', 'Les rayons qui performent')}</h2>

                    <div className="mt-6 space-y-4">
                        {topCategories.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-500">
                                {t('executive_text.empty_categories')}
                            </div>
                        ) : (
                            topCategories.map((category, index) => {
                                const topRevenue = topCategories[0]?.revenue || 1;
                                const width = Math.max(8, Math.round((category.revenue / topRevenue) * 100));
                                return (
                                    <div key={category.category_id || `${category.name}-${index}`}>
                                        <div className="mb-2 flex items-center justify-between gap-4">
                                            <div>
                                                <p className="font-black text-white">{category.name}</p>
                                                <p className="text-xs text-slate-500">{category.quantity.toLocaleString(getWebLocale())} unites</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="font-black text-emerald-400">{formatCurrency(category.revenue, currency)}</p>
                                                <p className="text-xs text-slate-500">{formatCurrency(category.gross_profit, currency)} de marge</p>
                                            </div>
                                        </div>
                                        <div className="h-2 rounded-full bg-white/5">
                                            <div
                                                className="h-full rounded-full bg-gradient-to-r from-primary to-emerald-400"
                                                style={{ width: `${width}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </section>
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
        <BusinessInsightInfoModal
            type={insightInfoModal}
            onClose={() => setInsightInfoModal(null)}
            healthScore={healthScore}
            prediction={prediction}
            formatCurrency={(amount) => formatCurrency(amount, currency)}
        />
        </>
    );
}
