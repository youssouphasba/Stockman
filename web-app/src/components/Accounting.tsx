'use client';

import { useFeedback } from './ui/Feedback';
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import FiscalLedgerCard from './FiscalLedgerCard';
import AccountingExportsCard from './AccountingExportsCard';
import {
    TrendingUp,
    TrendingDown,
    DollarSign,
    Plus,
    Trash2,
    Filter,
    Download,
    Calendar,
    Wallet,
    FileText,
    Edit2,
    X,
    Package,
    BarChart2,
    Receipt,
    FileClock,
    Files,
    ShoppingCart,
    AlertTriangle,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Building2,
    Target,
    ArrowUpRight,
    Repeat,
    FileUp,
} from 'lucide-react';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    BarChart,
    Bar
} from 'recharts';
import SafeResponsiveContainer from './charts/SafeResponsiveContainer';
import {
    accounting as accountingApi,
    expenses as expensesApi,
    ai as aiApi,
    sales as salesApi,
    settings as settingsApi,
    stores as storesApi,
    auth as authApi,
    type AccountingSaleHistoryItem,
    type AccountingStats,
    type AnalyticsKpiDetail,
    type CustomerInvoice,
    type RecurringExpenseListResponse,
    type Store,
    type User,
} from '../services/api';
import AccountingReportModal from './AccountingReportModal';
import DataMigrationModal from './DataMigrationModal';
import Modal from './Modal';
import InvoiceModal from './InvoiceModal';
import SaleDetailModal from './SaleDetailModal';
import DigitalReceiptModal from './DigitalReceiptModal';
import KpiCard from './analytics/KpiCard';
import { FinanceViewPanel, FinanceViewTabs, FINANCE_VIEW_CHANNEL, paymentMethodLabel, type FinanceView } from './AccountingChannels';
import AnalyticsKpiDetailsModal from './analytics/AnalyticsKpiDetailsModal';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { mergeAccountingOfflineState } from '../services/offlineState';
import { hasModulePermission, getAccessContext } from '../utils/access';
import { isRestaurantSector, RESTAURANT_EXPENSE_CATEGORIES } from '../../../shared/restaurant';
import RestaurantZClosurePanel from './RestaurantZClosurePanel';
import { trWeb, getWebLocale } from '../lib/webText';

type PeriodMode = '7d' | 'month' | 'quarter' | 'year' | 'custom';

type ResolvedPeriodRange = {
    startDate: string;
    endDate: string;
    previousStartDate: string;
    previousEndDate: string;
    label: string;
    daysCount: number;
};

function toYmd(year: number, month: number, day: number): string {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function localDateToYmd(date: Date): string {
    return toYmd(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function daysInCalendarMonth(year: number, month: number): number {
    return new Date(year, month, 0).getDate();
}

function resolveAccountingRange(
    mode: PeriodMode,
    monthRef: { year: number; month: number },
    quarterRef: { year: number; quarter: number },
    yearRef: number,
    customStart: string,
    customEnd: string,
    locale: string,
): ResolvedPeriodRange {
    const now = new Date();
    if (mode === '7d') {
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const start = new Date(end);
        start.setDate(start.getDate() - 6);
        const prevEnd = new Date(start);
        prevEnd.setDate(prevEnd.getDate() - 1);
        const prevStart = new Date(prevEnd);
        prevStart.setDate(prevStart.getDate() - 6);
        return {
            startDate: localDateToYmd(start),
            endDate: localDateToYmd(end),
            previousStartDate: localDateToYmd(prevStart),
            previousEndDate: localDateToYmd(prevEnd),
            label: '7 derniers jours',
            daysCount: 7,
        };
    }

    if (mode === 'quarter') {
        const { year, quarter } = quarterRef;
        const startMonth = (quarter - 1) * 3 + 1;
        const endMonth = quarter * 3;
        const endDay = daysInCalendarMonth(year, endMonth);
        const prev = quarter === 1 ? { year: year - 1, quarter: 4 } : { year, quarter: quarter - 1 };
        const prevStartMonth = (prev.quarter - 1) * 3 + 1;
        const prevEndMonth = prev.quarter * 3;
        const prevEndDay = daysInCalendarMonth(prev.year, prevEndMonth);
        const daysCount = Math.max(
            1,
            Math.round((new Date(year, endMonth - 1, endDay).getTime() - new Date(year, startMonth - 1, 1).getTime()) / 86400000) + 1,
        );
        return {
            startDate: toYmd(year, startMonth, 1),
            endDate: toYmd(year, endMonth, endDay),
            previousStartDate: toYmd(prev.year, prevStartMonth, 1),
            previousEndDate: toYmd(prev.year, prevEndMonth, prevEndDay),
            label: `T${quarter} ${year}`,
            daysCount,
        };
    }

    if (mode === 'year') {
        return {
            startDate: toYmd(yearRef, 1, 1),
            endDate: toYmd(yearRef, 12, 31),
            previousStartDate: toYmd(yearRef - 1, 1, 1),
            previousEndDate: toYmd(yearRef - 1, 12, 31),
            label: String(yearRef),
            daysCount: yearRef % 4 === 0 && (yearRef % 100 !== 0 || yearRef % 400 === 0) ? 366 : 365,
        };
    }

    if (mode === 'custom' && customStart && customEnd) {
        const start = new Date(`${customStart}T00:00:00`);
        const end = new Date(`${customEnd}T00:00:00`);
        const daysCount = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
        const prevEnd = new Date(start);
        prevEnd.setDate(prevEnd.getDate() - 1);
        const prevStart = new Date(prevEnd);
        prevStart.setDate(prevStart.getDate() - daysCount + 1);
        return {
            startDate: customStart,
            endDate: customEnd,
            previousStartDate: localDateToYmd(prevStart),
            previousEndDate: localDateToYmd(prevEnd),
            label: `${customStart} - ${customEnd}`,
            daysCount,
        };
    }

    const { year, month } = monthRef;
    const endDay = daysInCalendarMonth(year, month);
    const prev = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
    const prevEndDay = daysInCalendarMonth(prev.year, prev.month);
    const formatted = new Intl.DateTimeFormat(locale || getWebLocale(), { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
    return {
        startDate: toYmd(year, month, 1),
        endDate: toYmd(year, month, endDay),
        previousStartDate: toYmd(prev.year, prev.month, 1),
        previousEndDate: toYmd(prev.year, prev.month, prevEndDay),
        label: formatted.charAt(0).toUpperCase() + formatted.slice(1),
        daysCount: endDay,
    };
}

const EXPENSE_CATEGORY_KEYS = [
    { value: 'rent', labelKey: 'accounting.cat_rent' },
    { value: 'salary', labelKey: 'accounting.cat_salaries' },
    { value: 'transport', labelKey: 'accounting.cat_transport' },
    { value: 'water', labelKey: 'accounting.cat_utilities' },
    { value: 'merchandise', labelKey: 'accounting.cat_purchases' },
    { value: 'other', labelKey: 'accounting.cat_other' },
];

type ConsolidatedStoreStat = {
    store_id: string;
    store_name: string;
    address?: string;
    revenue: number;
    orders: number;
    products_count: number;
    low_stock_count: number;
};

type ConsolidatedStats = {
    stores: ConsolidatedStoreStat[];
    total_revenue: number;
    total_orders: number;
    days: number;
};

type AccountingGoals = {
    revenue?: number;
    netMargin?: number;
    maxExpenseRatio?: number;
};

type AccountingRange = {
    startDate: string;
    endDate: string;
};

export default function Accounting() {
    const { confirm: confirmDialog, notify } = useFeedback();
    // Solde de départ de la caisse : sert à estimer l'argent disponible (finance_report.cash_position).
    const [showOpeningCash, setShowOpeningCash] = useState(false);
    const [openingCashAmount, setOpeningCashAmount] = useState('');
    const [openingCashDate, setOpeningCashDate] = useState('');
    const [savingOpeningCash, setSavingOpeningCash] = useState(false);
    const { t, i18n } = useTranslation();
    const { formatDate, formatCurrency } = useDateFormatter();
    const [stats, setStats] = useState<AccountingStats | null>(null);
    const [comparisonStats, setComparisonStats] = useState<AccountingStats | null>(null);
    const [currentComparisonRange, setCurrentComparisonRange] = useState<AccountingRange | null>(null);
    const [previousComparisonRange, setPreviousComparisonRange] = useState<AccountingRange | null>(null);
    const [consolidatedStats, setConsolidatedStats] = useState<ConsolidatedStats | null>(null);
    const [storeList, setStoreList] = useState<Store[]>([]);
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const isRestaurantAccount = isRestaurantSector(currentUser?.business_type || '');
    const activeExpenseCategories = React.useMemo(
        () => isRestaurantAccount
            ? RESTAURANT_EXPENSE_CATEGORIES.map((c) => ({ value: c.key, labelKey: c.label, isDirectLabel: true }))
            : EXPENSE_CATEGORY_KEYS.map((c) => ({ ...c, isDirectLabel: false })),
        [isRestaurantAccount],
    );
    const [expenses, setExpenses] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
    const [selectedMonthDate, setSelectedMonthDate] = useState(() => {
        const now = new Date();
        return { year: now.getFullYear(), month: now.getMonth() + 1 };
    });
    const [selectedQuarter, setSelectedQuarter] = useState(() => {
        const now = new Date();
        return { year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 };
    });
    const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
    const [accountingGoals, setAccountingGoals] = useState<AccountingGoals>({});
    const [goalDraft, setGoalDraft] = useState({ revenue: '', netMargin: '', maxExpenseRatio: '' });
    const [savingGoals, setSavingGoals] = useState(false);

    // Custom date range
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [appliedCustomRange, setAppliedCustomRange] = useState({ startDate: '', endDate: '' });

    // Modals
    const [showExpenseModal, setShowExpenseModal] = useState(false);
    const [showReportModal, setShowReportModal] = useState(false);
    const [showMigrationModal, setShowMigrationModal] = useState(false);
    const [selectedInvoice, setSelectedInvoice] = useState<CustomerInvoice | null>(null);
    const [selectedSaleDetail, setSelectedSaleDetail] = useState<AccountingSaleHistoryItem | null>(null);

    // Expense form
    const [editingExpense, setEditingExpense] = useState<any>(null);
    const [newExpense, setNewExpense] = useState({ category: 'other', amount: '', description: '', date: localDateToYmd(new Date()) });
    const [saving, setSaving] = useState(false);
    const [customCategories, setCustomCategories] = useState<string[]>([]);
    const [categorySuggestion, setCategorySuggestion] = useState<{ category: string; label: string; confidence: number } | null>(null);
    const [newCategoryDraft, setNewCategoryDraft] = useState('');
    const expenseFormBaselineRef = useRef('');

    // Filters
    const [filterExpenseCategory, setFilterExpenseCategory] = useState('all');
    const [isExpenseFilterOpen, setIsExpenseFilterOpen] = useState(false);

    // Tab for right panel
    const [rightTab, setRightTab] = useState<'profitability' | 'payments' | 'losses' | 'products' | 'sales' | 'invoices'>('profitability');
    const [workspaceTab, setWorkspaceTab] = useState<'result' | 'treasury' | 'operations'>('result');
    const [showReportsMenu, setShowReportsMenu] = useState(false);
    // Vue d'ensemble, Boutique physique, E-com : fixe le canal des chiffres de ventes dans Résultat (P&L).
    const [financeView, setFinanceView] = useState<FinanceView>('overview');
    const salesChannel = workspaceTab === 'result' ? FINANCE_VIEW_CHANNEL[financeView] : 'all';
    const isChannelView = salesChannel !== 'all';
    const [recurringData, setRecurringData] = useState<RecurringExpenseListResponse | null>(null);
    const [applyingRecurring, setApplyingRecurring] = useState(false);
    const [showRecurringModal, setShowRecurringModal] = useState(false);
    const [saveAsRecurring, setSaveAsRecurring] = useState(false);
    const [newRecurring, setNewRecurring] = useState({ category: 'rent', amount: '', description: '', day_of_month: '1' });
    const [savingRecurring, setSavingRecurring] = useState(false);
    // Bloc Pilotage replié par défaut ; le choix est mémorisé sur ce navigateur.
    const [showPilotage, setShowPilotage] = useState(false);
    useEffect(() => {
        try { setShowPilotage(window.localStorage.getItem('stockman_finance_pilotage_open') === '1'); } catch { /* stockage indisponible */ }
    }, []);
    const togglePilotage = () => {
        setShowPilotage((open) => {
            try { window.localStorage.setItem('stockman_finance_pilotage_open', open ? '0' : '1'); } catch { /* stockage indisponible */ }
            return !open;
        });
    };
    const [salesHistory, setSalesHistory] = useState<AccountingSaleHistoryItem[]>([]);
    const [invoiceHistory, setInvoiceHistory] = useState<CustomerInvoice[]>([]);
    const [invoiceBusyId, setInvoiceBusyId] = useState<string | null>(null);
    // Avoir depuis une facture : motif + quantités à annuler, préremplies au reste.
    const [creditNoteInvoice, setCreditNoteInvoice] = useState<CustomerInvoice | null>(null);
    const [creditNoteReason, setCreditNoteReason] = useState('Retour client');
    const [creditNoteQuantities, setCreditNoteQuantities] = useState<string[]>([]);
    const [creditNoteSaving, setCreditNoteSaving] = useState(false);
    const [creditNoteError, setCreditNoteError] = useState<string | null>(null);
    const [cancellingSaleId, setCancellingSaleId] = useState<string | null>(null);
    const [receiptSale, setReceiptSale] = useState<AccountingSaleHistoryItem | null>(null);
    const [pendingSummary, setPendingSummary] = useState({ pendingInvoices: 0, pendingExpenses: 0, pendingSaleCancellations: 0, pendingTotal: 0 });
    const rightPanelRef = useRef<HTMLDivElement>(null);

    // Free invoice creation
    const [showFreeInvoiceModal, setShowFreeInvoiceModal] = useState(false);
    const [freeInvCustomerName, setFreeInvCustomerName] = useState('');
    const [freeInvCustomerAddress, setFreeInvCustomerAddress] = useState('');
    const [freeInvCustomerLegalId, setFreeInvCustomerLegalId] = useState('');
    const [freeInvCustomerProfessional, setFreeInvCustomerProfessional] = useState(false);
    const [freeInvPurchaseOrder, setFreeInvPurchaseOrder] = useState('');
    const [freeInvDueDate, setFreeInvDueDate] = useState('');
    const [freeInvItems, setFreeInvItems] = useState<{ description: string; quantity: string; unit_price: string; tax_rate: string }[]>([
        { description: '', quantity: '1', unit_price: '', tax_rate: '0' },
    ]);
    const [freeInvDiscount, setFreeInvDiscount] = useState('');
    const [freeInvPaymentTerms, setFreeInvPaymentTerms] = useState('');
    const [freeInvNotes, setFreeInvNotes] = useState('');
    const [freeInvPaid, setFreeInvPaid] = useState(false);
    const [freeInvSaving, setFreeInvSaving] = useState(false);
    const freeInvoiceBaselineRef = useRef('');
    const [detailOpen, setDetailOpen] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detail, setDetail] = useState<AnalyticsKpiDetail | null>(null);

    // AI P&L analysis
    const [aiAnalysis, setAiAnalysis] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    const [showMonthlyReport, setShowMonthlyReport] = useState(false);
    const [monthlyReport, setMonthlyReport] = useState('');
    const [reportLoading, setReportLoading] = useState(false);

    const activeRange = React.useMemo(
        () => resolveAccountingRange(
            periodMode,
            selectedMonthDate,
            selectedQuarter,
            selectedYear,
            appliedCustomRange.startDate,
            appliedCustomRange.endDate,
            i18n.language,
        ),
        [periodMode, selectedMonthDate, selectedQuarter, selectedYear, appliedCustomRange, i18n.language],
    );
    const activeMonthKey = periodMode === 'month'
        ? `${selectedMonthDate.year}-${String(selectedMonthDate.month).padStart(2, '0')}`
        : localDateToYmd(new Date()).slice(0, 7);

    const confirmDiscardChanges = async (onConfirm: () => void) => {
        const title = t('common.unsaved_changes_title', { defaultValue: 'Modifications non enregistrées' });
        const message = t('common.unsaved_changes_message', { defaultValue: 'Vous avez des modifications non enregistrées. Voulez-vous quitter sans enregistrer ?' });
        if (await confirmDialog({ title, message })) {
            onConfirm();
        }
    };

    const getExpenseSnapshot = () => JSON.stringify({
        category: newExpense.category,
        amount: newExpense.amount,
        description: newExpense.description,
        date: newExpense.date,
        newCategoryDraft,
        editingId: editingExpense?.expense_id || '',
    });

    const requestCloseExpenseModal = () => {
        if (!expenseFormBaselineRef.current || expenseFormBaselineRef.current === getExpenseSnapshot()) {
            setShowExpenseModal(false);
            return;
        }
        confirmDiscardChanges(() => setShowExpenseModal(false));
    };

    const getFreeInvoiceSnapshot = () => JSON.stringify({
        customer: freeInvCustomerName,
        items: freeInvItems,
        discount: freeInvDiscount,
        paymentTerms: freeInvPaymentTerms,
        notes: freeInvNotes,
    });

    const requestCloseFreeInvoiceModal = () => {
        if (!freeInvoiceBaselineRef.current || freeInvoiceBaselineRef.current === getFreeInvoiceSnapshot()) {
            setShowFreeInvoiceModal(false);
            return;
        }
        confirmDiscardChanges(() => setShowFreeInvoiceModal(false));
    };

    useEffect(() => {
        if (periodMode === 'custom' && (!appliedCustomRange.startDate || !appliedCustomRange.endDate)) return;
        loadData();
    }, [activeRange.startDate, activeRange.endDate, salesChannel, activeMonthKey]);

    useEffect(() => {
        Promise.allSettled([settingsApi.get(), authApi.me(), storesApi.list()]).then(([settingsRes, userRes, storesRes]) => {
            if (settingsRes.status === 'fulfilled') {
                const settings = settingsRes.value as any;
                if (Array.isArray(settings.expense_categories)) setCustomCategories(settings.expense_categories);
                const goals = (settings.accounting_goals || {}) as AccountingGoals;
                setAccountingGoals(goals);
                setGoalDraft({
                    revenue: typeof goals.revenue === 'number' ? String(goals.revenue) : '',
                    netMargin: typeof goals.netMargin === 'number' ? String(goals.netMargin) : '',
                    maxExpenseRatio: typeof goals.maxExpenseRatio === 'number' ? String(goals.maxExpenseRatio) : '',
                });
            }
            if (userRes.status === 'fulfilled') setCurrentUser(userRes.value);
            if (storesRes.status === 'fulfilled' && Array.isArray(storesRes.value)) setStoreList(storesRes.value);
        }).catch(() => {});
    }, []);

    const loadData = async (rangeOverride?: ResolvedPeriodRange) => {
        const target = rangeOverride || activeRange;
        setLoading(true);
        try {
            const currentRange = { startDate: target.startDate, endDate: target.endDate };
            const previousRange = { startDate: target.previousStartDate, endDate: target.previousEndDate };
            const [statsRes, expensesRes, salesHistoryRes, invoicesRes, comparisonRes, consolidatedRes, recurringRes] = await Promise.allSettled([
                accountingApi.getStats(undefined, target.startDate, target.endDate, salesChannel),
                expensesApi.list(undefined, target.startDate, target.endDate, 0, 1000),
                accountingApi.getSalesHistory(undefined, target.startDate, target.endDate, 0, 1000),
                accountingApi.getInvoices(undefined, target.startDate, target.endDate, 0, 100),
                accountingApi.getStats(undefined, previousRange.startDate, previousRange.endDate, salesChannel),
                storesApi.getConsolidatedStats(target.daysCount),
                expensesApi.listRecurring(activeMonthKey),
            ]);
            const merged = mergeAccountingOfflineState({
                recentSales: salesHistoryRes.status === 'fulfilled' && Array.isArray(salesHistoryRes.value.items) ? salesHistoryRes.value.items : [],
                invoiceHistory: invoicesRes.status === 'fulfilled' && Array.isArray(invoicesRes.value.items) ? invoicesRes.value.items : [],
                expensesList: expensesRes.status === 'fulfilled'
                    ? (Array.isArray(expensesRes.value.items) ? expensesRes.value.items : (Array.isArray(expensesRes.value) ? expensesRes.value : []))
                    : [],
            });
            if (statsRes.status === 'fulfilled') {
                setStats(statsRes.value);
            }
            setCurrentComparisonRange(currentRange);
            setPreviousComparisonRange(previousRange);
            setComparisonStats(comparisonRes.status === 'fulfilled' ? comparisonRes.value : null);
            setConsolidatedStats(consolidatedRes.status === 'fulfilled' ? consolidatedRes.value as ConsolidatedStats : null);
            setRecurringData(recurringRes.status === 'fulfilled' ? recurringRes.value : null);
            setExpenses(merged.expensesList);
            setSalesHistory(merged.recentSales);
            setInvoiceHistory(merged.invoiceHistory);
            setPendingSummary(merged.summary);
            setAiAnalysis('');
        } catch (err) {
            console.error("Accounting load error", err);
        } finally {
            setLoading(false);
        }
    };

    const handleGenerateAnalysis = async () => {
        setAiLoading(true);
        try {
            const res = await aiApi.plAnalysis(i18n.language, activeRange.daysCount);
            setAiAnalysis(res.analysis);
        } catch (err) {
            console.error('AI analysis error', err);
            setAiAnalysis("Impossible de générer l'analyse IA pour le moment.");
        } finally {
            setAiLoading(false);
        }
    };

    const handleGenerateReport = async () => {
        setReportLoading(true);
        setShowMonthlyReport(true);
        try {
            const res = await aiApi.monthlyReport(i18n.language);
            setMonthlyReport(res.report);
        } catch (e) {
            setMonthlyReport('Erreur lors de la génération du rapport.');
        } finally {
            setReportLoading(false);
        }
    };

    const handleDownloadReport = () => {
        const blob = new Blob([monthlyReport], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `rapport_mensuel_${new Date().toISOString().split('T')[0]}.md`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleSaveGoals = async () => {
        const goals: AccountingGoals = {};
        const revenue = parseFloat(goalDraft.revenue);
        const netMargin = parseFloat(goalDraft.netMargin);
        const maxExpenseRatio = parseFloat(goalDraft.maxExpenseRatio);
        if (!Number.isNaN(revenue) && revenue > 0) goals.revenue = revenue;
        if (!Number.isNaN(netMargin) && netMargin > 0) goals.netMargin = netMargin;
        if (!Number.isNaN(maxExpenseRatio) && maxExpenseRatio > 0) goals.maxExpenseRatio = maxExpenseRatio;

        setSavingGoals(true);
        try {
            const updated = await settingsApi.update({ accounting_goals: goals } as any);
            setAccountingGoals(((updated as any).accounting_goals || goals) as AccountingGoals);
        } catch (err) {
            console.error('Accounting goals save error', err);
        } finally {
            setSavingGoals(false);
        }
    };

    const handleApplyCustomRange = () => {
        if (startDate && endDate) {
            setAppliedCustomRange({ startDate, endDate });
        }
    };

    const handleOpenAddExpense = () => {
        setEditingExpense(null);
        const defaultDate = activeRange.endDate < localDateToYmd(new Date()) ? activeRange.endDate : localDateToYmd(new Date());
        const baseline = { category: 'other', amount: '', description: '', date: defaultDate };
        setNewExpense(baseline);
        setSaveAsRecurring(false);
        setNewCategoryDraft('');
        setCategorySuggestion(null);
        expenseFormBaselineRef.current = JSON.stringify({ ...baseline, newCategoryDraft: '', editingId: '' });
        setShowExpenseModal(true);
    };

    const handleOpenEditExpense = (exp: any) => {
        setEditingExpense(exp);
        const existingDate = typeof exp.created_at === 'string' && exp.created_at.length >= 10
            ? exp.created_at.slice(0, 10)
            : localDateToYmd(new Date());
        const baseline = { category: exp.category, amount: String(exp.amount), description: exp.description || '', date: existingDate };
        setNewExpense(baseline);
        setSaveAsRecurring(false);
        setNewCategoryDraft('');
        setCategorySuggestion(null);
        expenseFormBaselineRef.current = JSON.stringify({ ...baseline, newCategoryDraft: '', editingId: exp.expense_id || '' });
        setShowExpenseModal(true);
    };

    const handleAddCategory = async () => {
        const name = newCategoryDraft.trim();
        if (!name) return;
        if (EXPENSE_CATEGORY_KEYS.some(k => k.value === name) || customCategories.includes(name)) {
            setNewExpense({ ...newExpense, category: name });
            setNewCategoryDraft('');
            return;
        }
        try {
            const updated = await settingsApi.update({ expense_categories: [...customCategories, name] } as any);
            const cats = Array.isArray(updated.expense_categories) ? updated.expense_categories : [...customCategories, name];
            setCustomCategories(cats);
            setNewExpense({ ...newExpense, category: name });
            setNewCategoryDraft('');
        } catch {
            setCustomCategories(prev => [...prev, name]);
            setNewExpense({ ...newExpense, category: name });
            setNewCategoryDraft('');
        }
    };

    const handleDescriptionBlur = async (description: string) => {
        if (!description.trim() || description.trim().length < 4) return;
        try {
            const res = await aiApi.categorizeExpense(description, parseFloat(newExpense.amount) || 0);
            if (res.category && res.category !== 'other' && res.confidence >= 0.6) {
                setCategorySuggestion({ category: res.category, label: res.category_label, confidence: res.confidence });
            } else {
                setCategorySuggestion(null);
            }
        } catch { /* silent */ }
    };

    const handleSaveExpense = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newExpense.amount) return;
        setSaving(true);
        try {
            const payload = {
                category: newExpense.category,
                amount: parseFloat(newExpense.amount),
                description: newExpense.description,
                date: newExpense.date ? `${newExpense.date}T12:00:00Z` : undefined,
            };
            if (editingExpense) {
                await expensesApi.update(editingExpense.expense_id, payload);
            } else {
                await expensesApi.create(payload);
                if (saveAsRecurring) {
                    const dayNum = Math.min(28, Math.max(1, Number((newExpense.date || '').slice(8, 10)) || 1));
                    await expensesApi.createRecurring({
                        category: payload.category,
                        amount: payload.amount,
                        description: payload.description,
                        day_of_month: dayNum,
                    });
                }
            }
            setShowExpenseModal(false);
            loadData();
        } catch (err) {
            console.error("Save expense error", err);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteExpense = async (id: string) => {
        if (!(await confirmDialog(t('accounting.confirm_delete_expense')))) return;
        try {
            await expensesApi.delete(id);
            loadData();
        } catch (err) {
            console.error("Delete expense error", err);
        }
    };

    const handleOpenInvoice = async (invoiceId: string, invoice?: CustomerInvoice) => {
        if (invoice) {
            setSelectedInvoice(invoice);
            return;
        }
        try {
            const loaded = await accountingApi.getInvoice(invoiceId);
            setSelectedInvoice(loaded);
        } catch (err) {
            console.error('Invoice load error', err);
        }
    };

    const handleCreateInvoiceFromSale = async (saleId: string) => {
        setInvoiceBusyId(saleId);
        try {
            const invoice = await accountingApi.createInvoiceFromSale(saleId);
            if (!(invoice as any)?.offline_pending) {
                setSelectedInvoice(invoice);
            }
            setRightTab('invoices');
            await loadData();
        } catch (err) {
            console.error('Invoice creation error', err);
        } finally {
            setInvoiceBusyId(null);
        }
    };

    const openCreditNote = (invoice: CustomerInvoice) => {
        setCreditNoteInvoice(invoice);
        setCreditNoteReason('Retour client');
        setCreditNoteQuantities(invoice.items.map((item) => String(Math.abs(item.quantity))));
        setCreditNoteError(null);
    };

    const handleCreateCreditNote = async () => {
        if (!creditNoteInvoice || creditNoteSaving) return;
        const items = creditNoteQuantities
            .map((value, line_index) => ({ line_index, quantity: parseFloat(value.replace(',', '.')) || 0 }))
            .filter((item) => item.quantity > 0);
        if (!items.length) {
            setCreditNoteError(trWeb('web_text.indiquez_au_moins_une_quantite_a_8626d2', 'Indiquez au moins une quantité à annuler.'));
            return;
        }
        setCreditNoteSaving(true);
        setCreditNoteError(null);
        try {
            const note = await accountingApi.createCreditNote(creditNoteInvoice.invoice_id, {
                reason: creditNoteReason, items,
            });
            setCreditNoteInvoice(null);
            setSelectedInvoice(note);
            notify(trWeb('web_text.avoir_cree_relie_a_la_facture_a69cd5', 'Avoir {{v0}} créé, relié à la facture {{v1}}.', { v0: (note.invoice_number), v1: (creditNoteInvoice.invoice_number) }), 'success');
            await loadData();
        } catch (err: any) {
            setCreditNoteError(err?.message || trWeb('web_text.impossible_de_creer_l_avoir_pour_9539f6', 'Impossible de créer l\'avoir pour le moment.'));
        } finally {
            setCreditNoteSaving(false);
        }
    };

    const handleApplyRecurring = async (recurringIds?: string[]) => {
        setApplyingRecurring(true);
        try {
            const res = await expensesApi.applyRecurring(activeMonthKey, recurringIds);
            if (res.created > 0) {
                notify(trWeb('web_text.charge_s_fixe_s_enregistree_s_368508', '{{v0}} charge(s) fixe(s) enregistrée(s) pour {{v1}}.', { v0: (res.created), v1: (activeRange.label) }), 'success');
                await loadData();
            }
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_d_appliquer_les_charges_fixes_7002e9', 'Impossible d\'appliquer les charges fixes.'), 'error');
        } finally {
            setApplyingRecurring(false);
        }
    };

    const handleCreateRecurringTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        const amount = parseFloat(newRecurring.amount);
        if (Number.isNaN(amount) || amount <= 0) return;
        setSavingRecurring(true);
        try {
            const day = Math.min(28, Math.max(1, parseInt(newRecurring.day_of_month, 10) || 1));
            await expensesApi.createRecurring({
                category: newRecurring.category,
                amount,
                description: newRecurring.description.trim() || undefined,
                day_of_month: day,
            });
            setNewRecurring({ category: 'rent', amount: '', description: '', day_of_month: '1' });
            await loadData();
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_d_ajouter_cette_charge_fixe_c025ad', 'Impossible d\'ajouter cette charge fixe.'), 'error');
        } finally {
            setSavingRecurring(false);
        }
    };

    const handleDeleteRecurringTemplate = async (recurringId: string) => {
        try {
            await expensesApi.deleteRecurring(recurringId);
            await loadData();
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.impossible_de_supprimer_cette_charge_fixe_e08772', 'Impossible de supprimer cette charge fixe.'), 'error');
        }
    };

    const handleScrollToInvoices = () => {
        setWorkspaceTab('operations');
        setRightTab('invoices');
        setTimeout(() => {
            rightPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    };

    const handleScrollToExports = () => {
        setWorkspaceTab('operations');
        setTimeout(() => {
            document.getElementById('accounting-exports-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
    };

    const handleOpenFreeInvoice = () => {
        const baselineItems = [{ description: '', quantity: '1', unit_price: '', tax_rate: '0' }];
        setFreeInvCustomerName('');
        setFreeInvCustomerAddress('');
        setFreeInvCustomerLegalId('');
        setFreeInvCustomerProfessional(false);
        setFreeInvPurchaseOrder('');
        setFreeInvDueDate('');
        setFreeInvItems(baselineItems);
        setFreeInvDiscount('');
        setFreeInvPaymentTerms('');
        setFreeInvNotes('');
        freeInvoiceBaselineRef.current = JSON.stringify({
            customer: '',
            items: baselineItems,
            discount: '',
            paymentTerms: '',
            notes: '',
        });
        setShowFreeInvoiceModal(true);
    };

    const handleAddFreeInvItem = () => {
        setFreeInvItems(prev => [...prev, { description: '', quantity: '1', unit_price: '', tax_rate: '0' }]);
    };

    const handleRemoveFreeInvItem = (idx: number) => {
        setFreeInvItems(prev => prev.filter((_, i) => i !== idx));
    };

    const handleFreeInvItemChange = (idx: number, field: string, value: string) => {
        setFreeInvItems(prev => prev.map((item, i) => i === idx ? { ...item, [field]: value } : item));
    };

    // Remise avant TVA, comme le serveur : la TVA ne porte que sur le net payé.
    const freeInvGrossHt = freeInvItems.reduce((sum, item) => sum + (parseFloat(item.quantity) || 0) * (parseFloat(item.unit_price) || 0), 0);
    const freeInvDiscountValue = Math.min(Math.max(parseFloat(freeInvDiscount) || 0, 0), freeInvGrossHt);
    const freeInvTotal = freeInvItems.reduce((sum, item) => {
        const line = (parseFloat(item.quantity) || 0) * (parseFloat(item.unit_price) || 0);
        const allocated = freeInvGrossHt > 0 ? freeInvDiscountValue * line / freeInvGrossHt : 0;
        const net = line - allocated;
        return sum + net + (net * (parseFloat(item.tax_rate) || 0) / 100);
    }, 0);

    const handleCreateFreeInvoice = async () => {
        const validItems = freeInvItems.filter(i => i.description.trim() && parseFloat(i.unit_price) > 0);
        if (validItems.length === 0) return;
        setFreeInvSaving(true);
        try {
            const country = (currentUser?.country_code || 'SN').toUpperCase();
            const legalId = freeInvCustomerLegalId.trim() || undefined;
            const invoice = await accountingApi.createFreeInvoice({
                customer_name: freeInvCustomerName.trim() || undefined,
                customer_address: freeInvCustomerAddress.trim() || undefined,
                customer_siren: country === 'FR' ? legalId : undefined,
                customer_ninea: country === 'SN' ? legalId : undefined,
                customer_vat_number: country !== 'FR' && country !== 'SN' ? legalId : undefined,
                customer_is_professional: freeInvCustomerProfessional,
                purchase_order_number: freeInvPurchaseOrder.trim() || undefined,
                payment_due_date: freeInvDueDate ? new Date(freeInvDueDate).toISOString() : undefined,
                items: validItems.map(i => ({
                    description: i.description.trim(),
                    quantity: parseFloat(i.quantity) || 1,
                    unit_price: parseFloat(i.unit_price) || 0,
                    tax_rate: parseFloat(i.tax_rate) || 0,
                })),
                discount_amount: parseFloat(freeInvDiscount) || 0,
                payment_terms: freeInvPaymentTerms.trim() || undefined,
                notes: freeInvNotes.trim() || undefined,
                paid: freeInvPaid,
            });
            if (!(invoice as any)?.offline_pending) {
                setSelectedInvoice(invoice);
            }
            setShowFreeInvoiceModal(false);
            setRightTab('invoices');
            await loadData();
        } catch (err) {
            console.error('Free invoice error', err);
        } finally {
            setFreeInvSaving(false);
        }
    };

    const handleCancelSale = async (saleId: string) => {
        if (!(await confirmDialog(t('accounting.cancel_sale_confirm', { defaultValue: 'Annuler cette vente et remettre le stock en place ' })))) {
            return;
        }
        setCancellingSaleId(saleId);
        try {
            await salesApi.cancel(saleId);
            await loadData();
        } catch (err: any) {
            notify(err.message || t('accounting.cancel_sale_error', { defaultValue: "Impossible d'annuler cette vente pour le moment." }), 'error');
        } finally {
            setCancellingSaleId(null);
        }
    };

    const formatPercent = (value: number) => `${(value || 0).toFixed(1)}%`;

    const getSaleStatusLabel = (sale: AccountingSaleHistoryItem) => {
        if (sale.status === 'cancelled') {
            return t('accounting.sale_status_cancelled', { defaultValue: 'Annulée' });
        }
        return t('accounting.sale_status_completed', { defaultValue: 'Terminée' });
    };

    const getSaleStatusClassName = (sale: AccountingSaleHistoryItem) => {
        if (sale.status === 'cancelled') {
            return 'border-rose-500/20 bg-rose-500/10 text-rose-300';
        }
        return 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300';
    };

    const handleOpenFinanceDetail = async (metric: string) => {
        setDetailOpen(true);
        setDetailLoading(true);
        try {
            const response = await accountingApi.getKpiDetails(
                metric,
                undefined,
                activeRange.startDate,
                activeRange.endDate,
            );
            setDetail(response);
        } catch (err) {
            console.error('Accounting KPI detail error', err);
            setDetail({
                title: trWeb('web_text.detail_indisponible_009510', 'Détail indisponible'),
                description: trWeb('web_text.impossible_de_charger_le_detail_de_3227e7', 'Impossible de charger le détail de ce KPI.'),
                export_name: 'finance_detail_indisponible',
                columns: [],
                rows: [],
                total_rows: 0,
            });
        } finally {
            setDetailLoading(false);
        }
    };

    const filteredExpenses = React.useMemo(
        () => expenses.filter(e => filterExpenseCategory === 'all' || e.category === filterExpenseCategory),
        [expenses, filterExpenseCategory],
    );
    const totalFilteredExpenses = React.useMemo(
        () => filteredExpenses.reduce((sum, exp) => sum + Number(exp.amount || 0), 0),
        [filteredExpenses],
    );
    // Historique des ventes limité au canal de la vue choisie.
    const channelSales = React.useMemo(
        () => (isChannelView ? salesHistory.filter((sale) => (sale.source === 'ecommerce' ? 'ecommerce' : 'physical') === salesChannel) : salesHistory),
        [salesHistory, salesChannel, isChannelView],
    );

    const accessContext = React.useMemo(() => getAccessContext(currentUser), [currentUser]);
    const canReadAccounting = React.useMemo(
        () => !currentUser || hasModulePermission(currentUser, 'accounting', 'read'),
        [currentUser],
    );
    const canWriteAccounting = React.useMemo(
        () => !currentUser || hasModulePermission(currentUser, 'accounting', 'write'),
        [currentUser],
    );
    const userPlan = currentUser?.effective_plan || currentUser?.subscription_plan || currentUser?.plan;
    const isEnterpriseAccounting = userPlan === 'enterprise' || accessContext.isOrgAdmin || accessContext.isSuperAdmin;
    const comparison = React.useMemo(() => {
        const currentRevenue = stats?.revenue || 0;
        const previousRevenue = comparisonStats?.revenue || 0;
        const currentNet = stats?.net_profit || 0;
        const previousNet = comparisonStats?.net_profit || 0;
        const currentExpenses = stats?.expenses || 0;
        const previousExpenses = comparisonStats?.expenses || 0;
        const ratio = (current: number, previous: number) => previous > 0 ? ((current - previous) / previous) * 100 : null;
        return {
            revenueDelta: ratio(currentRevenue, previousRevenue),
            netDelta: ratio(currentNet, previousNet),
            expensesDelta: ratio(currentExpenses, previousExpenses),
        };
    }, [stats, comparisonStats]);
    const leadingStore = React.useMemo(() => {
        const stores = consolidatedStats?.stores || [];
        return stores.length > 0 ? [...stores].sort((a, b) => (b.revenue || 0) - (a.revenue || 0))[0] : null;
    }, [consolidatedStats]);
    const goalProgress = React.useMemo(() => {
        const revenueGoal = accountingGoals.revenue || 0;
        const netMarginGoal = accountingGoals.netMargin || 0;
        const maxExpenseRatio = accountingGoals.maxExpenseRatio || 0;
        return {
            revenue: revenueGoal > 0 ? Math.min(999, ((stats?.revenue || 0) / revenueGoal) * 100) : null,
            netMargin: netMarginGoal > 0 ? ((stats?.net_margin_pct || 0) / netMarginGoal) * 100 : null,
            expenseRatio: maxExpenseRatio > 0 ? ((stats?.expense_ratio || 0) / maxExpenseRatio) * 100 : null,
        };
    }, [accountingGoals, stats]);
    const formatRangeLabel = (range: AccountingRange | null) => {
        if (!range) return '';
        return `${formatDate(range.startDate)} - ${formatDate(range.endDate)}`;
    };

    if (loading && !stats) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
            </div>
        );
    }
    if (!stats) return null;
    // Chart data: backend returns daily_revenue array; filter out items with missing date
    const chartData = stats.daily_revenue.filter((d: any) => d.date != null);
    const monthlyChartData = (stats.monthly_summary || []).map((row) => {
        const [y, m] = row.month.split('-').map(Number);
        const rawLabel = y && m
            ? new Intl.DateTimeFormat(i18n.language || getWebLocale(), { month: 'short' }).format(new Date(y, m - 1, 1)).replace('.', '')
            : row.month;
        return {
            ...row,
            label: rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1),
        };
    });
    const useMonthlyBarChart = periodMode === 'year' && monthlyChartData.length > 0;
    // Product performance: top 8 by revenue
    const topProducts = stats.product_performance
        .filter((p: any) => p.revenue > 0)
        .sort((a: any, b: any) => b.revenue - a.revenue)
        .slice(0, 8);

    const marginPct = stats.revenue > 0 ? ((stats.gross_profit / stats.revenue) * 100) : 0;
    const reloadAccounting = () => loadData();

    const nowDate = new Date();
    const currentCalendarYear = nowDate.getFullYear();
    const currentCalendarMonth = nowDate.getMonth() + 1;
    const currentCalendarQuarter = Math.floor(nowDate.getMonth() / 3) + 1;
    const canGoNextPeriod = periodMode === 'month'
        ? (selectedMonthDate.year < currentCalendarYear || (selectedMonthDate.year === currentCalendarYear && selectedMonthDate.month < currentCalendarMonth))
        : periodMode === 'quarter'
            ? (selectedQuarter.year < currentCalendarYear || (selectedQuarter.year === currentCalendarYear && selectedQuarter.quarter < currentCalendarQuarter))
            : periodMode === 'year'
                ? selectedYear < currentCalendarYear
                : false;

    const stepPeriod = (delta: -1 | 1) => {
        if (delta > 0 && !canGoNextPeriod) return;
        if (periodMode === 'month') {
            setSelectedMonthDate((prev) => {
                const nextMonth = prev.month + delta;
                if (nextMonth < 1) return { year: prev.year - 1, month: 12 };
                if (nextMonth > 12) return { year: prev.year + 1, month: 1 };
                return { year: prev.year, month: nextMonth };
            });
        } else if (periodMode === 'quarter') {
            setSelectedQuarter((prev) => {
                const nextQ = prev.quarter + delta;
                if (nextQ < 1) return { year: prev.year - 1, quarter: 4 };
                if (nextQ > 4) return { year: prev.year + 1, quarter: 1 };
                return { year: prev.year, quarter: nextQ };
            });
        } else if (periodMode === 'year') {
            setSelectedYear((prev) => prev + delta);
        }
    };

    const openOpeningCash = () => {
        const position = stats.cash_position;
        setOpeningCashAmount(position ? String(Math.round(position.opening_amount)) : '');
        setOpeningCashDate((position?.opening_date || new Date().toISOString()).slice(0, 10));
        setShowOpeningCash(true);
    };

    const saveOpeningCash = async () => {
        const amount = Number(openingCashAmount.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
        if (!openingCashAmount.trim() || !Number.isFinite(amount) || amount < 0) {
            notify(trWeb('web_text.montant_invalide_09082b', 'Montant invalide.'), 'error');
            return;
        }
        setSavingOpeningCash(true);
        try {
            await accountingApi.setOpeningCash(amount, openingCashDate || undefined);
            setShowOpeningCash(false);
            await reloadAccounting();
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.le_solde_de_depart_n_a_e5c953', 'Le solde de départ n\'a pas pu être enregistré.'), 'error');
        } finally {
            setSavingOpeningCash(false);
        }
    };

    const deleteOpeningCash = async () => {
        const ok = await confirmDialog({
            title: trWeb('web_text.supprimer_le_solde_de_depart_efc78e', 'Supprimer le solde de départ'),
            message: trWeb('web_text.l_argent_disponible_ne_sera_plus_493c22', 'L\'argent disponible ne sera plus estimé tant qu\'un nouveau solde de départ n\'est pas saisi.'),
            confirmLabel: 'Supprimer',
        });
        if (!ok) return;
        try {
            await accountingApi.deleteOpeningCash();
            setShowOpeningCash(false);
            await reloadAccounting();
        } catch (err: any) {
            notify(err?.message || trWeb('web_text.le_solde_de_depart_n_a_b359d8', 'Le solde de départ n\'a pas pu être supprimé.'), 'error');
        }
    };

    const netMarginPct = stats.revenue > 0 ? ((stats.net_profit / stats.revenue) * 100) : 0;

    const accountingSteps: GuideStep[] = [
        {
            title: t('guide.accounting.role_title', "Rôle de la comptabilité"),
            content: t('guide.accounting.role_content', "Cet écran centralise toute la finance de votre commerce : chiffre d'affaires, marges brute et nette, dépenses, pertes et résultat. Les données proviennent de vos ventes en caisse, de vos commandes E-com livrées et des dépenses saisies manuellement."),
        },
        {
            title: t('guide.accounting.filters_title', "Filtres de période"),
            content: t('guide.accounting.filters_content', "Un sélecteur unique pilote l'ensemble de l'écran : KPI, graphiques, dépenses, ventes et factures."),
            details: [
                { label: t('guide.accounting.filter_periods', "Mode calendaire (Mois, Trimestre, Année, 7j)"), description: t('guide.accounting.filter_periods_desc', "Par défaut sur le mois en cours avec flèches ‹ › pour naviguer mois par mois, ou bascule sur 7 jours, Trimestre et Année."), type: 'filter' },
                { label: t('guide.accounting.filter_custom', "Icône calendrier à plage personnalisée"), description: t('guide.accounting.filter_custom_desc', "Active les champs de dates pour définir une période sur mesure (ex : du 1er au 31 mars). Cliquez sur OK pour appliquer."), type: 'filter' },
            ],
        },
        {
            title: t('guide.accounting.views_title', "Quatre vues : ensemble, boutique, E-com, trésorerie"),
            content: t('guide.accounting.views_content', "Les onglets sous l'en-tête choisissent les chiffres affichés. La période sélectionnée s'applique aux quatre vues."),
            details: [
                { label: t('guide.accounting.view_overview', "Vue d'ensemble"), description: t('guide.accounting.view_overview_desc', "Tous les canaux réunis, avec la part de la boutique et celle de l'E-com dans le chiffre d'affaires, et le CA par jour en deux couleurs."), type: 'filter' },
                { label: t('guide.accounting.view_physical', "Boutique physique"), description: t('guide.accounting.view_physical_desc', "Uniquement les ventes de la caisse. Les charges et les pertes de stock ne sont pas réparties par canal : elles restent dans la vue d'ensemble."), type: 'filter' },
                { label: t('guide.accounting.view_ecommerce', "E-com"), description: t('guide.accounting.view_ecommerce_desc', "Circuit des commandes en ligne : montant encaissé, commandes en cours, commandes annulées ou refusées et livraison en transit. Le chiffre d'affaires livré figure dans les indicateurs. Une commande livrée non payée est une vente à crédit."), type: 'filter' },
                { label: t('guide.accounting.view_treasury', "Trésorerie"), description: t('guide.accounting.view_treasury_desc', "Sommes reçues sur la période par moyen de paiement, créances clients dont la part E-com, et frais de livraison Denkma à reverser, jamais comptés dans le chiffre d'affaires."), type: 'filter' },
            ],
        },
        {
            title: t('guide.accounting.kpi_title', "Cartes KPI financières"),
            content: t('guide.accounting.kpi_content', "Les 4 cartes en haut résument la performance financière de la période."),
            details: [
                { label: t('guide.accounting.kpi_revenue', "Chiffre d'affaires"), description: t('guide.accounting.kpi_revenue_desc', "Total des ventes terminées de la période, payées ou à crédit, annulations exclues. Ouvrez la carte pour relire l'évolution, les jours clés et les détails utiles."), type: 'card' },
                { label: t('guide.accounting.kpi_gross', "Marge brute"), description: t('guide.accounting.kpi_gross_desc', "Différence entre le chiffre d'affaires et le coût d'achat des produits vendus, exprimée en montant et en pourcentage."), type: 'card' },
                { label: t('guide.accounting.kpi_expenses', "Dépenses"), description: t('guide.accounting.kpi_expenses_desc', "Total des charges enregistrées manuellement, avec détail par catégorie dans le panneau associé."), type: 'card' },
                { label: t('guide.accounting.kpi_net', "Résultat net"), description: t('guide.accounting.kpi_net_desc', "Résultat net opérationnel : chiffre d'affaires moins coût d'achat des produits vendus, moins charges, moins pertes de stock enregistrées. La valeur totale du stock restant n'est pas soustraite."), type: 'card' },
            ],
        },
        {
            title: t('guide.accounting.actions_title', "Boutons d'action globaux"),
            content: t('guide.accounting.actions_content', "Les boutons en haut à droite permettent de générer des rapports et d'exporter."),
            details: [
                { label: t('guide.accounting.btn_report', "Rapport mensuel IA"), description: t('guide.accounting.btn_report_desc', "Génère, sur clic, un rapport mensuel complet et rédigé à partir des données de la période. Il sert à relire la performance, les risques et les actions prioritaires."), type: 'button' },
                { label: t('guide.accounting.btn_analysis', "Diagnostic IA"), description: t('guide.accounting.btn_analysis_desc', "Lance, sur clic, une lecture rapide du P&L de la période. Il s'agit d'un diagnostic court et actionnable, distinct du rapport mensuel complet."), type: 'button' },
                { label: t('guide.accounting.btn_export', "Exports FEC / SYSCOHADA & Factur-X"), description: t('guide.accounting.btn_export_desc', "Téléchargez vos écritures équilibrées au format FEC (DGFiP France, 18 colonnes) ou SYSCOHADA Révisé (Excel 3 onglets / CSV), ainsi que vos factures hybrides Factur-X (PDF/A-3 + XML EN 16931)."), type: 'button' },
            ],
        },
        {
            title: t('guide.accounting.expenses_title', "Gestion des dépenses"),
            content: t('guide.accounting.expenses_content', "La colonne gauche liste les dépenses de la période active avec filtre par catégorie."),
            details: [
                { label: t('guide.accounting.btn_add_expense', "Ajouter une dépense"), description: t('guide.accounting.btn_add_expense_desc', "Saisissez une dépense avec sa catégorie, son montant, sa date comptable et sa description."), type: 'button' },
                { label: t('guide.accounting.expense_tip', "Astuce"), description: t('guide.accounting.expense_tip_desc', "Renseignez la vraie date de paiement (loyer, salaires, facture) pour que vos résultats mensuels restent fidèles."), type: 'tip' },
            ],
        },
        {
            title: t('guide.accounting.panel_title', "Panneau d'analyse (onglets)"),
            content: t('guide.accounting.panel_content', "La partie droite contient plusieurs onglets d'analyse détaillée."),
            details: [
                { label: t('guide.accounting.tab_pl', "Onglet P&L"), description: t('guide.accounting.tab_pl_desc', "Compte de résultat visuel : revenus, dépenses et évolution de la période."), type: 'info' },
                { label: t('guide.accounting.tab_payments', "Onglet Paiements"), description: t('guide.accounting.tab_payments_desc', "Détail des encaissements par mode de paiement et suivi des factures en attente."), type: 'info' },
                { label: t('guide.accounting.tab_losses', "Onglet Pertes"), description: t('guide.accounting.tab_losses_desc', "Permet de relire les pertes, leurs motifs et leur poids relatif pour décider où agir en premier."), type: 'info' },
                { label: t('guide.accounting.tab_products', "Onglet Produits"), description: t('guide.accounting.tab_products_desc', "Classement des produits par chiffre d'affaires, marge et quantité vendue sur la période."), type: 'info' },
                { label: t('guide.accounting.tab_sales', "Carte Historique des ventes"), description: t('guide.accounting.tab_sales_desc', "Historique des ventes visible dans la colonne principale, avec filtre Voir tout, Mois ou Année et possibilité d'annuler une vente si votre rôle l'autorise."), type: 'info' },
                { label: t('guide.accounting.tab_invoices', "Onglet Factures"), description: t('guide.accounting.tab_invoices_desc', "Créez et consultez des factures clients, puis téléchargez-les en PDF ou imprimez-les. Renseignez vos mentions obligatoires (SIRET en France, NINEA au Sénégal, TVA intracommunautaire en zone euro) dans les réglages documents de la boutique."), type: 'info' },
            ],
        },
        {
            title: trWeb('web_text.utilisation_de_l_ia_e1b549', 'Utilisation de l\'IA'),
            content: trWeb('web_text.l_ia_en_comptabilite_sert_a_e8345e', 'L\'IA en comptabilité sert à vous faire gagner du temps de lecture et de saisie. Elle ne remplace pas la validation métier avant décision ou export.'),
            details: [
                { label: trWeb('web_text.rapport_mensuel_ia_7a16d5', 'Rapport mensuel IA'), description: trWeb('web_text.ce_rapport_se_lance_sur_clic_40db9c', 'Ce rapport se lance sur clic et produit une lecture rédigée de la période. Il ne se génère pas tout seul.'), type: 'button' },
                { label: trWeb('web_text.diagnostic_ia_fd3075', 'Diagnostic IA'), description: trWeb('web_text.ce_diagnostic_donne_une_lecture_courte_6f4d31', 'Ce diagnostic donne une lecture courte et actionnable du P&L. Il est distinct du rapport mensuel plus complet.'), type: 'button' },
                { label: trWeb('web_text.categorie_suggeree_5100c3', 'Catégorie suggérée'), description: trWeb('web_text.dans_la_modale_de_depense_une_880d1e', 'Dans la modale de dépense, une suggestion peut apparaître sous la description après votre saisie. Elle doit être confirmée manuellement.'), type: 'info' },
            ],
        },
    ];

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto bg-background custom-scrollbar">
            <ScreenGuide steps={accountingSteps} guideKey="accounting_tour" />
            {/* Header */}
            <header className="flex flex-col md:flex-row md:justify-between md:items-start gap-4 mb-10">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-2">{trWeb('web_text.finance_comptabilite_2ce10e', 'Finance & Comptabilité')}</h1>
                    <p className="text-slate-400">
                        {trWeb('web_text.analyse_p_l_depenses_et_performance_a6768a', 'Analyse P&L, dépenses et performance produits ·')} <span className="font-semibold text-white">{activeRange.label}</span>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {/* Unified calendar-first period selector */}
                    <div className="bg-white/5 p-1 rounded-xl flex items-center gap-1 border border-white/10">
                        {([
                            { id: '7d', label: trWeb('web_text.7j_bf2371', '7j') },
                            { id: 'month', label: trWeb('web_text.mois_0d304b', 'Mois') },
                            { id: 'quarter', label: 'Trimestre' },
                            { id: 'year', label: trWeb('web_text.annee_1f910d', 'Année') },
                        ] as const).map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => setPeriodMode(opt.id)}
                                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${periodMode === opt.id ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-slate-400 hover:text-white'}`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {(periodMode === 'month' || periodMode === 'quarter' || periodMode === 'year') && (
                        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
                            <button
                                type="button"
                                onClick={() => stepPeriod(-1)}
                                aria-label={trWeb('web_text.periode_precedente_5e420e', 'Période précédente')}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <span className="min-w-[120px] px-2 text-center text-xs font-bold text-white">{activeRange.label}</span>
                            <button
                                type="button"
                                disabled={!canGoNextPeriod}
                                onClick={() => stepPeriod(1)}
                                aria-label={trWeb('web_text.periode_suivante_0f0cc8', 'Période suivante')}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    )}

                    {/* Custom date range toggle */}
                    <button
                        type="button"
                        onClick={() => {
                            if (periodMode === 'custom') {
                                setPeriodMode('month');
                            } else {
                                if (!startDate) setStartDate(activeRange.startDate);
                                if (!endDate) setEndDate(activeRange.endDate);
                                setPeriodMode('custom');
                            }
                        }}
                        className={`p-2 rounded-xl border transition-all ${periodMode === 'custom' ? 'bg-primary/20 border-primary/40 text-primary' : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'}`}
                        title={trWeb('web_text.plage_de_dates_personnalisee_e1d3b7', 'Plage de dates personnalisée')}
                    >
                        <Calendar size={18} />
                    </button>

                    {periodMode === 'custom' && (
                        <div className="flex items-center gap-2">
                            <input
                                type="date"
                                value={startDate}
                                onChange={e => setStartDate(e.target.value)}
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm outline-none focus:border-primary/50"
                            />
                            <span className="text-slate-500 text-sm">{trWeb('web_text.a_c34f17', 'à')}</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={e => setEndDate(e.target.value)}
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm outline-none focus:border-primary/50"
                            />
                            <button
                                onClick={handleApplyCustomRange}
                                disabled={!startDate || !endDate}
                                className="btn-primary px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40"
                            >
                                {trWeb('web_text.ok_9ce3bd', 'OK')} </button>
                        </div>
                    )}

                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setShowReportsMenu((v) => !v)}
                            className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-200 hover:text-white hover:bg-white/10 transition-all font-bold"
                        >
                            <BarChart2 size={18} className="text-purple-400" />
                            Rapports &amp; Exports
                            <ChevronDown size={16} className={`transition-transform ${showReportsMenu ? 'rotate-180' : ''}`} />
                        </button>
                        {showReportsMenu && (
                            <div className="absolute right-0 top-full mt-2 w-60 rounded-2xl border border-white/10 bg-surface-raised p-2 shadow-2xl z-50 space-y-1">
                                <button
                                    type="button"
                                    onClick={() => { setShowReportsMenu(false); void handleGenerateReport(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-purple-300 hover:bg-purple-500/15 hover:text-white transition"
                                >
                                    <BarChart2 size={16} /> {trWeb('web_text.rapport_mensuel_ia_7a16d5', 'Rapport mensuel IA')} </button>
                                <button
                                    type="button"
                                    disabled={!canWriteAccounting}
                                    onClick={() => { setShowReportsMenu(false); setShowReportModal(true); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/10 transition disabled:opacity-40"
                                >
                                    <FileText size={16} className="text-primary" /> Rapports PDF / Excel
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowReportsMenu(false); handleScrollToExports(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-emerald-300 hover:bg-emerald-500/15 hover:text-white transition"
                                >
                                    <Download size={16} /> Exports FEC / SYSCOHADA
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowReportsMenu(false); handleScrollToInvoices(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-200 hover:bg-white/10 transition"
                                >
                                    <Files size={16} className="text-primary" /> Historique factures
                                </button>
                            </div>
                        )}
                    </div>
                    {!currentUser?.parent_user_id && (
                        <button
                            onClick={() => setShowMigrationModal(true)}
                            className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                        >
                            <FileUp size={16} className="text-primary" /> {trWeb('web_text.reprendre_ventes_depenses_06848a', 'Reprendre ventes & dépenses')} </button>
                    )}
                    <button
                        onClick={handleOpenFreeInvoice}
                        disabled={!canWriteAccounting}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <FileText size={18} className="text-emerald-400" /> {trWeb('web_text.nouvelle_facture_cdf7e0', 'Nouvelle facture')} </button>
                    <button
                        onClick={handleOpenAddExpense}
                        disabled={!canWriteAccounting}
                        className="btn-primary rounded-xl px-4 py-2 flex items-center gap-2 text-sm shadow-lg shadow-primary/20"
                    >
                        <Plus size={18} /> {trWeb('web_text.nouvelle_depense_66a071', 'Nouvelle dépense')} </button>
                </div>
            </header>

            {/* Navigation principale en 3 espaces : Résultat / Trésorerie & Stock / Opérations */}
            <div role="tablist" aria-label="Espaces financiers" className="mb-6 flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-1.5">
                {([
                    { id: 'result', label: trWeb('web_text.resultat_p_l_f78203', 'Résultat (P&L)'), icon: TrendingUp },
                    { id: 'treasury', label: trWeb('web_text.tresorerie_stock_dfe53d', 'Trésorerie & Stock'), icon: Wallet },
                    { id: 'operations', label: trWeb('web_text.operations_depenses_ventes_factures_097953', 'Opérations (Dépenses, Ventes, Factures)'), icon: Files },
                ] as const).map(({ id, label, icon: Icon }) => {
                    const active = workspaceTab === id;
                    const badgeCount = id === 'operations'
                        ? (periodMode === 'month' ? (recurringData?.pending_count || 0) : 0) + (pendingSummary.pendingTotal || 0)
                        : 0;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setWorkspaceTab(id)}
                            className={`flex flex-1 min-w-[180px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${active ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}
                        >
                            <Icon size={16} />
                            <span>{label}</span>
                            {badgeCount > 0 && (
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-300'}`}>
                                    {badgeCount}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {periodMode === 'month' && recurringData && recurringData.pending_count > 0 && workspaceTab !== 'treasury' && (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <Repeat size={18} className="shrink-0 text-amber-300" />
                        <p className="text-sm text-amber-100">
                            <strong>{recurringData.pending_count}</strong> charge{recurringData.pending_count > 1 ? 's' : ''} fixe{recurringData.pending_count > 1 ? 's' : ''} habituelle{recurringData.pending_count > 1 ? 's' : ''} {trWeb('web_text.a_enregistrer_pour_3ae518', 'à enregistrer pour')} <strong>{activeRange.label}</strong> ({formatCurrency(recurringData.pending_total)}).
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setShowRecurringModal(true)}
                            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                        >
                            {trWeb('web_text.gerer_c6fe5d', 'Gérer')} </button>
                        <button
                            type="button"
                            disabled={applyingRecurring || !canWriteAccounting}
                            onClick={() => void handleApplyRecurring()}
                            className="rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                            {applyingRecurring ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.tout_enregistrer_305f05', 'Tout enregistrer')}
                        </button>
                    </div>
                </div>
            )}

            {/* Monthly Report Modal */}
            {showMonthlyReport && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowMonthlyReport(false)}>
                    <div className="bg-surface-raised rounded-2xl border border-white/10 w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-white/10">
                            <h2 className="text-white font-bold text-lg flex items-center gap-2"><BarChart2 size={20} className="text-purple-400" /> Rapport Mensuel IA</h2>
                            <div className="flex gap-2">
                                {monthlyReport && <button onClick={handleDownloadReport} className="text-xs text-primary hover:underline flex items-center gap-1"><Download size={14} /> {trWeb('web_text.telecharger_b332d0', 'Télécharger')}</button>}
                                <button onClick={() => setShowMonthlyReport(false)} className="text-slate-400 hover:text-white"><X size={20} /></button>
                            </div>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar">
                            {reportLoading ? (
                                <div className="flex items-center justify-center py-10 gap-3">
                                    <div className="w-6 h-6 border-2 border-purple-400/30 border-t-purple-400 rounded-full animate-spin"></div>
                                    <span className="text-slate-400 text-sm">{trWeb('web_text.generation_en_cours_5f6dd3', 'Génération en cours...')}</span>
                                </div>
                            ) : (
                                <pre className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap font-sans">{monthlyReport}</pre>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <Modal isOpen={showOpeningCash} onClose={() => setShowOpeningCash(false)} title={trWeb('web_text.solde_de_depart_952c61', 'Solde de départ')} maxWidth="md">
                <div className="space-y-4">
                    <label className="block text-sm font-semibold text-slate-300">
                        {trWeb('web_text.argent_disponible_ce_jour_la_caisse_3c4de5', 'Argent disponible ce jour-là (caisse, Mobile Money, banque)')} <input
                            type="text"
                            inputMode="decimal"
                            value={openingCashAmount}
                            onChange={(event) => setOpeningCashAmount(event.target.value)}
                            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                        />
                    </label>
                    <label className="block text-sm font-semibold text-slate-300">
                        {trWeb('web_text.date_eb9a4b', 'Date')} <input
                            type="date"
                            value={openingCashDate}
                            max={new Date().toISOString().slice(0, 10)}
                            onChange={(event) => setOpeningCashDate(event.target.value)}
                            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                        />
                    </label>
                    <div className="flex flex-wrap justify-end gap-2">
                        {stats.cash_position && (
                            <button type="button" onClick={() => void deleteOpeningCash()} className="mr-auto text-sm font-semibold text-rose-300 hover:text-rose-200">
                                {trWeb('web_text.supprimer_le_solde_de_depart_efc78e', 'Supprimer le solde de départ')} </button>
                        )}
                        <button type="button" onClick={() => setShowOpeningCash(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/10">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                        <button type="button" disabled={savingOpeningCash} onClick={() => void saveOpeningCash()} className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">
                            {savingOpeningCash ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}
                        </button>
                    </div>
                </div>
            </Modal>

            {isRestaurantAccount && <RestaurantZClosurePanel />}

            {workspaceTab === 'result' && (
                <>
                    {!isRestaurantAccount && (
                        <FinanceViewTabs view={financeView === 'treasury' ? 'overview' : financeView} onViewChange={setFinanceView} hideTreasury />
                    )}

                    {periodMode === '7d' && !isChannelView && (
                        <p className="mb-6 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                            {trWeb('web_text.vue_7_jours_les_charges_mensuelles_1950ec', 'Vue 7 jours : les charges mensuelles (loyer, salaires, factures) tombant sur cette semaine peuvent déséquilibrer le résultat net. Utilisez la vue')} <strong>{trWeb('web_text.mois_0d304b', 'Mois')}</strong> pour une lecture comptable fiable.
                        </p>
                    )}

                    <FinanceViewPanel view={financeView === 'treasury' ? 'overview' : financeView} stats={stats} formatCurrency={formatCurrency} />

            {/* KPI Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4 mb-8">
                <KpiCard
                    icon={DollarSign}
                    label={trWeb('web_text.chiffre_d_affaires_0a341b', 'Chiffre d\'affaires')}
                    value={formatCurrency(stats.revenue || 0)}
                    hint={trWeb('web_text.ventes_consolidees_39119b', '{{v0}} ventes consolidées', { v0: (stats.sales_count || 0) })}
                    onClick={() => handleOpenFinanceDetail('revenue')}
                />
                <KpiCard
                    icon={TrendingUp}
                    label={trWeb('web_text.marge_brute_72223e', 'Marge brute')}
                    value={formatCurrency(stats.gross_profit || 0)}
                    hint={trWeb('web_text.du_chiffre_bd9cad', '{{v0}}% du chiffre', { v0: (marginPct.toFixed(1)) })}
                    onClick={() => handleOpenFinanceDetail('gross_profit')}
                />
                {!isChannelView && (
                    <KpiCard
                        label="Charges"
                        icon={Wallet}
                        value={formatCurrency(stats.expenses || 0)}
                        hint={trWeb('web_text.du_chiffre_854c8e', '{{v0}} du chiffre', { v0: (formatPercent(stats.expense_ratio ?? 0)) })}
                        onClick={() => handleOpenFinanceDetail('expenses')}
                    />
                )}
                {!isChannelView && (
                    <KpiCard
                        label={trWeb('web_text.resultat_net_1bbe6f', 'Résultat net')}
                        icon={TrendingDown}
                        value={formatCurrency(stats.net_profit || 0)}
                        hint={trWeb('web_text.de_marge_nette_8a11f1', '{{v0}}% de marge nette', { v0: (netMarginPct.toFixed(1)) })}
                        onClick={() => handleOpenFinanceDetail('net_profit')}
                    />
                )}
                <KpiCard
                    label={trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen')}
                    icon={ShoppingCart}
                    value={formatCurrency(stats.avg_sale || 0)}
                    hint={trWeb('web_text.base_des_tickets_de_la_periode_0f821d', 'Base des tickets de la période')}
                    onClick={() => handleOpenFinanceDetail('avg_sale')}
                />
                {!isChannelView && (
                    <KpiCard
                        label="Pertes stock"
                        icon={AlertTriangle}
                        value={formatCurrency(stats.total_losses || 0)}
                        hint={trWeb('web_text.du_chiffre_854c8e', '{{v0}} du chiffre', { v0: (formatPercent(stats.loss_ratio ?? 0)) })}
                        onClick={() => handleOpenFinanceDetail('total_losses')}
                    />
                )}
                {(stats.tax_collected || 0) > 0 && (
                    <KpiCard
                        icon={Receipt}
                        label={trWeb('web_text.tva_collectee_e21500', 'TVA collectée')}
                        value={formatCurrency(stats.tax_collected || 0)}
                    hint={trWeb('web_text.du_chiffre_854c8e', '{{v0}} du chiffre', { v0: (formatPercent(stats.tax_ratio ?? 0)) })}
                        onClick={() => handleOpenFinanceDetail('tax_collected')}
                    />
                )}
            </div>

            {/* Achats de marchandise : argent sorti de la caisse, non déduit du bénéfice (finance_report). */}
            {!isChannelView && ((stats.merchandise_purchases || 0) > 0 || (stats.missing_cost?.lines || 0) > 0) && (
                <div className="mb-6 space-y-2">
                    {(stats.merchandise_purchases || 0) > 0 && (
                        <p className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-slate-200">
                            {trWeb('web_text.achats_de_marchandise_de_la_periode_41dd72', 'Achats de marchandise de la période :')} <strong>{formatCurrency(stats.merchandise_purchases || 0)}</strong>{trWeb('web_text.c_est_de_l_argent_sorti_515cab', '. C\'est de l\'argent sorti de la caisse, mais il n\'est pas déduit du résultat : leur coût est compté dans la marge, au moment où les produits sont vendus.')} </p>
                    )}
                    {(stats.missing_cost?.lines || 0) > 0 && (
                        <p className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                            {formatCurrency(stats.missing_cost?.revenue || 0)} {trWeb('web_text.de_ventes_concernent_des_produits_sans_f5b5aa', 'de ventes concernent des produits sans prix d\'achat (')}{(stats.missing_cost?.products || []).slice(0, 3).join(', ')}{trWeb('web_text.elles_comptent_entierement_comme_marge_ce_3c02b0', ') : elles comptent entièrement comme marge, ce qui gonfle le résultat. Renseignez leur prix d\'achat dans la fiche produit.')} </p>
                    )}
                </div>
            )}

            {/* Argent disponible, solde de départ et valeur stock ont été déplacés dans l'onglet Trésorerie & Stock. */}

            {/* Pilotage Enterprise : replié par défaut pour laisser les résultats en premier. */}
            {isEnterpriseAccounting && (
                <section className="mb-8 rounded-3xl border border-primary/25 bg-primary/[0.06] p-4 md:p-5">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <button
                            type="button"
                            onClick={togglePilotage}
                            aria-expanded={showPilotage}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                            <ChevronDown size={18} className={`shrink-0 text-primary transition-transform ${showPilotage ? 'rotate-180' : ''}`} />
                            <span className="min-w-0">
                                <span className="block text-sm font-black text-white">Pilotage financier</span>
                                <span className="block text-xs text-slate-400">{trWeb('web_text.comparaison_avec_la_periode_precedente_objectifs_604ddf', 'Comparaison avec la période précédente, objectifs et vue multi-magasins.')}</span>
                            </span>
                        </button>
                        <div className="flex flex-wrap items-center gap-2">
                            {[
                                { label: trWeb('web_text.ca_09acbb', 'CA'), value: comparison.revenueDelta },
                                { label: trWeb('web_text.resultat_net_1bbe6f', 'Résultat net'), value: comparison.netDelta },
                            ].map((item) => (
                                <span key={item.label} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-bold text-slate-300">
                                    {item.label} :{' '}
                                    <span className={item.value == null ? 'text-slate-500' : item.value >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                        {item.value == null ? 'N/A' : `${item.value >= 0 ? '+' : ''}${item.value.toFixed(1)} %`}
                                    </span>
                                </span>
                            ))}
                            {showPilotage && (
                                <button
                                    type="button"
                                    onClick={() => setShowReportModal(true)}
                                    disabled={!canWriteAccounting}
                                    className="rounded-xl border border-primary/25 bg-primary/15 px-3 py-1.5 text-xs font-black text-white transition-all hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {trWeb('web_text.export_de_synthese_8cc985', 'Export de synthèse')} </button>
                            )}
                        </div>
                    </div>

                    {showPilotage && (
                        <div className="mt-5">
                            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <Building2 size={18} className="text-primary" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.vue_consolidee_multi_magasins_c25f66', 'Vue consolidée multi-magasins')}</p>
                                    </div>
                                    <p className="mt-4 text-2xl font-black text-white">{consolidatedStats?.stores?.length ?? storeList.length}</p>
                                    <p className="mt-1 text-xs text-slate-400">magasins suivis</p>
                                    <p className="mt-4 text-sm font-bold text-primary">{formatCurrency(consolidatedStats?.total_revenue || 0)}</p>
                                    <p className="text-xs text-slate-500">{trWeb('web_text.ca_consolide_sur_62fc3d', 'CA consolidé sur')} {consolidatedStats?.days || activeRange.daysCount} {trWeb('web_text.jours_6abe3d', 'jours')}</p>
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <ArrowUpRight size={18} className="text-emerald-300" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.comparaison_des_periodes_69cc2f', 'Comparaison des périodes')}</p>
                                    </div>
                                    <div className="mt-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
                                        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">{trWeb('web_text.periode_affichee_ef1c21', 'Période affichée')}</p>
                                        <p className="mt-1 text-xs font-bold text-white">{formatRangeLabel(currentComparisonRange)}</p>
                                        <p className="mt-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">{trWeb('web_text.comparee_a_17666f', 'Comparée à')}</p>
                                        <p className="mt-1 text-xs font-bold text-white">{formatRangeLabel(previousComparisonRange)}</p>
                                    </div>
                                    <div className="mt-4 space-y-3">
                                        {[
                                            { label: trWeb('web_text.chiffre_d_affaires_0a341b', 'Chiffre d\'affaires'), value: comparison.revenueDelta, current: stats?.revenue || 0, previous: comparisonStats?.revenue || 0 },
                                            { label: trWeb('web_text.resultat_net_1bbe6f', 'Résultat net'), value: comparison.netDelta, current: stats?.net_profit || 0, previous: comparisonStats?.net_profit || 0 },
                                            { label: 'Charges', value: comparison.expensesDelta, current: stats?.expenses || 0, previous: comparisonStats?.expenses || 0 },
                                        ].map((item) => (
                                            <div key={item.label} className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
                                                <div className="flex items-center justify-between gap-3">
                                                    <span className="text-xs font-bold text-slate-300">{item.label}</span>
                                                    <span className={`text-sm font-black ${item.value == null ? 'text-slate-500' : item.value >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                                                        {item.value == null ? 'N/A' : `${item.value >= 0 ? '+' : ''}${item.value.toFixed(1)}%`}
                                                    </span>
                                                </div>
                                                <p className="mt-1 text-[10px] text-slate-500">
                                                    Actuel : {formatCurrency(item.current)} {trWeb('web_text.precedent_70806a', '· précédent :')} {formatCurrency(item.previous)}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <Target size={18} className="text-amber-300" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.objectifs_de_pilotage_831fe4', 'Objectifs de pilotage')}</p>
                                    </div>
                                    <p className="mt-3 text-xs leading-5 text-slate-500">
                                        {trWeb('web_text.ces_objectifs_ne_bloquent_aucun_flux_955a57', 'Ces objectifs ne bloquent aucun flux. Ils servent uniquement à suivre le CA, la marge nette et le poids des charges.')} </p>
                                    <div className="mt-4 grid grid-cols-1 gap-2">
                                        <input
                                            value={goalDraft.revenue}
                                            onChange={(event) => setGoalDraft((prev) => ({ ...prev, revenue: event.target.value }))}
                                            type="number"
                                            min="0"
                                            placeholder={trWeb('web_text.objectif_de_ca_54b68a', 'Objectif de CA')}
                                            className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/50"
                                        />
                                        <div className="grid grid-cols-2 gap-2">
                                            <input
                                                value={goalDraft.netMargin}
                                                onChange={(event) => setGoalDraft((prev) => ({ ...prev, netMargin: event.target.value }))}
                                                type="number"
                                                min="0"
                                                placeholder="Marge nette cible %"
                                                className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/50"
                                            />
                                            <input
                                                value={goalDraft.maxExpenseRatio}
                                                onChange={(event) => setGoalDraft((prev) => ({ ...prev, maxExpenseRatio: event.target.value }))}
                                                type="number"
                                                min="0"
                                                placeholder="Charges max % CA"
                                                className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/50"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleSaveGoals}
                                            disabled={savingGoals || !canWriteAccounting}
                                            className="mt-1 rounded-xl border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs font-black text-amber-200 transition-all hover:bg-amber-300/20 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {savingGoals ? trWeb('web_text.enregistrement_9bf105', 'Enregistrement...') : trWeb('web_text.enregistrer_les_objectifs_e85878', 'Enregistrer les objectifs')}
                                        </button>
                                    </div>
                                </div>

                            </div>

                            <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.1fr_0.9fr]">
                                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Meilleur magasin</p>
                                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black text-slate-400">{consolidatedStats?.total_orders || 0} ventes</span>
                                    </div>
                                    {leadingStore ? (
                                        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                            <div>
                                                <p className="text-lg font-black text-white">{leadingStore.store_name}</p>
                                                <p className="text-xs text-slate-500">{leadingStore.address || trWeb('web_text.adresse_non_renseignee_7fbcb0', 'Adresse non renseignée')}</p>
                                            </div>
                                            <div className="text-left md:text-right">
                                                <p className="text-xl font-black text-primary">{formatCurrency(leadingStore.revenue || 0)}</p>
                                                <p className="text-xs text-slate-500">{leadingStore.orders || 0} ventes, {leadingStore.low_stock_count || 0} stocks bas</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="mt-4 text-sm text-slate-500">{trWeb('web_text.aucune_donnee_multi_magasins_disponible_sur_7789b9', 'Aucune donnée multi-magasins disponible sur cette période.')}</p>
                                    )}
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                    <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.progression_des_objectifs_ad70b0', 'Progression des objectifs')}</p>
                                    <div className="mt-4 space-y-3">
                                        {[
                                            { label: 'CA cible', value: goalProgress.revenue, suffix: '%' },
                                            { label: 'Marge nette cible', value: goalProgress.netMargin, suffix: '%' },
                                            { label: trWeb('web_text.plafond_de_charges_57a303', 'Plafond de charges'), value: goalProgress.expenseRatio, suffix: '%' },
                                        ].map((goal) => (
                                            <div key={goal.label}>
                                                <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                                                    <span className="text-slate-400">{goal.label}</span>
                                                    <span className="font-black text-white">{goal.value == null ? trWeb('web_text.non_defini_4ed844', 'Non défini') : `${goal.value.toFixed(0)}${goal.suffix}`}</span>
                                                </div>
                                                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                                                    <div
                                                        className="h-full rounded-full bg-primary"
                                                        style={{ width: `${Math.min(100, Math.max(0, goal.value || 0))}%` }}
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </section>
            )}

            {/* AI P&L Analysis */}
            <div className="mb-8 glass-card p-5 border-l-4 border-l-purple-500 bg-purple-500/5 flex items-start gap-4">
                <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <BarChart2 size={16} className="text-purple-400" />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div>
                            <p className="text-xs font-bold text-purple-400 uppercase tracking-widest mb-1">{trWeb('web_text.diagnostic_ia_fd3075', 'Diagnostic IA')}</p>
                            <p className="text-slate-400 text-sm leading-relaxed">
                                {trWeb('web_text.lecture_rapide_du_p_l_sur_77b1f1', 'Lecture rapide du P&L sur la période affichée. Rien ne se lance automatiquement et le contenu est plus court qu\'un rapport mensuel IA.')} </p>
                        </div>
                        <button
                            onClick={handleGenerateAnalysis}
                            disabled={aiLoading}
                            className="shrink-0 rounded-xl border border-purple-500/30 bg-purple-500/10 px-4 py-2 text-sm font-bold text-purple-300 transition-all hover:bg-purple-500/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {aiLoading ? trWeb('web_text.analyse_en_cours_39b1a3', 'Analyse en cours...') : aiAnalysis ? trWeb('web_text.relancer_le_diagnostic_ia_300842', 'Relancer le diagnostic IA') : trWeb('web_text.lancer_le_diagnostic_ia_1f53ca', 'Lancer le diagnostic IA')}
                        </button>
                    </div>
                    {aiAnalysis ? (
                        <p className="mt-4 text-slate-300 text-sm leading-relaxed">{aiAnalysis}</p>
                    ) : (
                        <p className="mt-4 text-xs font-medium text-slate-500">
                            {trWeb('web_text.cliquez_sur_le_bouton_pour_generer_ec6f1c', 'Cliquez sur le bouton pour générer un diagnostic IA court à partir des données de la période.')} </p>
                    )}
                </div>
            </div>

            {stats && (
                <section className="mb-8 rounded-3xl border border-primary/20 bg-primary/5 p-6">
                    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.22em] text-primary">{trWeb('web_text.finance_avancee_1e656e', 'Finance avancée')}</p>
                            <h2 className="mt-2 text-2xl font-black text-white">{trWeb('web_text.vue_rentabilite_et_pilotage_342a27', 'Vue rentabilité et pilotage')}</h2>
                            {stats.scope_label ? (
                                <p className="mt-2 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                    {stats.scope_label}
                                </p>
                            ) : null}
                            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
                                {stats.summary || trWeb('web_text.lecture_consolidee_du_chiffre_des_marges_a191e5', 'Lecture consolidée du chiffre, des marges, des charges et de la TVA sur la sélection active.')}
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                                {[
                                    { label: trWeb('web_text.marge_brute_72223e', 'Marge brute'), value: formatPercent(stats.gross_margin_pct ?? 0) },
                                    { label: trWeb('web_text.marge_nette_246b74', 'Marge nette'), value: formatPercent(stats.net_margin_pct ?? 0) },
                                    { label: trWeb('web_text.poids_des_charges_519f7c', 'Poids des charges'), value: formatPercent(stats.expense_ratio ?? 0) },
                                    { label: trWeb('web_text.poids_des_pertes_f693d5', 'Poids des pertes'), value: formatPercent(stats.loss_ratio ?? 0) },
                                ].map((item) => (
                                <div key={item.label} className="rounded-2xl border border-white/10 bg-surface/85 px-4 py-4">
                                    <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{item.label}</p>
                                    <p className="mt-3 text-2xl font-black text-white">{item.value}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                    {stats.recommendations && stats.recommendations.length > 0 ? (
                        <div className="mt-6 grid grid-cols-1 gap-3 xl:grid-cols-2">
                            {stats.recommendations.map((recommendation, index) => (
                                <div
                                    key={`${index}-${recommendation}`}
                                    className="rounded-2xl border border-white/10 bg-surface/80 px-4 py-4 text-sm leading-6 text-slate-200"
                                >
                                    {recommendation}
                                </div>
                            ))}
                        </div>
                    ) : null}
                    {stats.top_expense_categories && stats.top_expense_categories.length > 0 ? (
                        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.postes_de_charges_dominants_c04241', 'Postes de charges dominants')}</p>
                            <div className="mt-4 space-y-3">
                                {stats.top_expense_categories.slice(0, 3).map((expense) => (
                                    <div key={expense.category} className="rounded-2xl border border-white/5 bg-white/5 px-4 py-3">
                                        <div className="flex items-center justify-between gap-3">
                                            <div>
                                                <p className="font-bold text-white">{expense.label}</p>
                                                <p className="text-[11px] uppercase tracking-[0.16em] text-slate-500">{expense.ratio.toFixed(1)}{trWeb('web_text.des_charges_9cbaf0', '% des charges')}</p>
                                            </div>
                                            <p className="text-sm font-black text-white">{formatCurrency(expense.amount)}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}
                </section>
            )}

            <div className="mb-8 rounded-3xl border border-primary/20 bg-primary/8 p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-[0.22em] text-primary">Lecture rapide</p>
                        <h3 className="mt-2 text-lg font-black text-white">{trWeb('web_text.comment_lire_le_resultat_net_7945c1', 'Comment lire le résultat net')}</h3>
                        <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-300">
                            {trWeb('web_text.le_resultat_net_correspond_au_chiffre_9b347b', 'Le résultat net correspond au chiffre d\'affaires, moins le coût d\'achat des produits vendus, moins les charges, moins les pertes de stock enregistrées. La valeur du stock restant n\'est pas retirée de ce calcul.')} </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => handleOpenFinanceDetail('net_profit')}
                        className="rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-black text-primary transition-all hover:bg-primary/20"
                    >
                        {trWeb('web_text.ouvrir_le_detail_du_resultat_net_8fa883', 'Ouvrir le détail du résultat net')} </button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left: Chart + Expenses */}
                <div className="lg:col-span-2 flex flex-col gap-6">
                    {/* Evolution Chart */}
                    <div className="glass-card p-6">
                        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                            <h3 className="text-lg font-bold text-white flex items-center gap-2">
                                <TrendingUp size={18} className="text-primary" />
                                {useMonthlyBarChart ? trWeb('web_text.evolution_mensuelle_047f12', 'Évolution mensuelle') : trWeb('web_text.evolution_financiere_f95f57', 'Évolution financière')}
                                <span className="text-xs text-slate-500 font-normal ml-1">{stats.period_label}</span>
                            </h3>
                            <div className="flex gap-4 text-xs">
                                {useMonthlyBarChart ? (
                                    <>
                                        <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-primary inline-block"></span>{trWeb('web_text.ca_09acbb', 'CA')}</span>
                                        <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>Charges</span>
                                        <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>{trWeb('web_text.resultat_net_1bbe6f', 'Résultat net')}</span>
                                    </>
                                ) : (
                                    <>
                                        <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-primary inline-block"></span>{trWeb('web_text.revenus_a08a09', 'Revenus')}</span>
                                        <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>Profit</span>
                                    </>
                                )}
                            </div>
                        </div>
                        <div className="h-64">
                            {useMonthlyBarChart ? (
                                <SafeResponsiveContainer width="100%" height={256} minWidth={0} minHeight={220}>
                                    <BarChart data={monthlyChartData}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                                        <XAxis dataKey="monthLabel" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                                        <YAxis stroke="#475569" fontSize={10} tickLine={false} axisLine={false}
                                            tickFormatter={(val) => val == null ? '' : Math.abs(val) >= 1000 ? `${(val / 1000).toFixed(0)}k` : String(val)} />
                                        <Tooltip
                                            contentStyle={{ backgroundColor: '#1E293B', border: '1px solid #ffffff10', borderRadius: '12px' }}
                                            itemStyle={{ color: '#fff', fontSize: '12px' }}
                                            labelStyle={{ color: '#94A3B8', fontSize: '10px' }}
                                            formatter={(value: any) => formatCurrency(Number(value || 0))}
                                        />
                                        <Bar dataKey="revenue" name="CA" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                                        <Bar dataKey="expenses" name="Charges" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                                        <Bar dataKey="net_profit" name="Résultat net" fill="#10B981" radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </SafeResponsiveContainer>
                            ) : chartData.length > 0 ? (
                                <SafeResponsiveContainer width="100%" height={256} minWidth={0} minHeight={220}>
                                    <AreaChart data={chartData}>
                                        <defs>
                                            <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                                            </linearGradient>
                                            <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                                        <XAxis dataKey="date" stroke="#475569" fontSize={10} tickLine={false} axisLine={false}
                                            tickFormatter={(str) => { if (!str) return ''; const d = new Date(str); return `${d.getDate()}/${d.getMonth() + 1}`; }} />
                                        <YAxis stroke="#475569" fontSize={10} tickLine={false} axisLine={false}
                                            tickFormatter={(val) => val == null ? '' : val >= 1000 ? `${(val / 1000).toFixed(0)}k` : String(val)} />
                                        <Tooltip
                                            contentStyle={{ backgroundColor: '#1E293B', border: '1px solid #ffffff10', borderRadius: '12px' }}
                                            itemStyle={{ color: '#fff', fontSize: '12px' }}
                                            labelStyle={{ color: '#94A3B8', fontSize: '10px' }}
                                        />
                                        <Area type="monotone" dataKey="revenue" name="Revenus" stroke="#3B82F6" strokeWidth={2.5} fillOpacity={1} fill="url(#colorRev)" />
                                        <Area type="monotone" dataKey="profit" name="Profit" stroke="#10B981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorProfit)" />
                                    </AreaChart>
                                </SafeResponsiveContainer>
                            ) : (
                                <div className="h-full flex items-center justify-center text-slate-600 text-sm">{trWeb('web_text.aucune_donnee_sur_cette_periode_72b5b2', 'Aucune donnée sur cette période')}</div>
                            )}
                        </div>
                    </div>

                    {/* Product Performance Table */}
                    {topProducts.length > 0 && (
                        <div className="glass-card p-6">
                            <h3 className="text-lg font-bold text-white mb-6 flex items-center gap-2">
                                <BarChart2 size={18} className="text-primary" />
                                Top produits - performance
                            </h3>
                            <div className="space-y-3">
                                {topProducts.map((p: any, i: number) => {
                                    const margin = typeof p.margin_pct === 'number'
                                        ? p.margin_pct
                                        : (p.revenue > 0 ? ((p.revenue - p.cogs) / p.revenue) * 100 : 0);
                                    return (
                                        <div key={p.id} className="flex items-center gap-4 p-3 bg-white/5 rounded-xl border border-white/5 hover:border-white/10 transition-all">
                                            <span className="text-[10px] font-black text-slate-600 w-5 text-right">#{i + 1}</span>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-white font-bold text-sm truncate">{p.name}</p>
                                                <p className="text-[10px] text-slate-500">{p.qty_sold} {trWeb('web_text.unites_vendues_bd94dc', 'unités vendues')}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-white font-bold text-sm">{formatCurrency(p.revenue)}</p>
                                                <p className={`text-[10px] font-bold ${margin > 20 ? 'text-emerald-400' : margin > 0 ? 'text-amber-400' : 'text-rose-400'}`}>
                                                    marge {margin.toFixed(0)}%
                                                </p>
                                            </div>
                                            <div className="w-20 h-1.5 bg-white/5 rounded-full overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full ${margin > 20 ? 'bg-emerald-500' : margin > 0 ? 'bg-amber-500' : 'bg-rose-500'}`}
                                                    style={{ width: `${Math.min(Math.abs(margin), 100)}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                </div>

                {/* Right Panel: P&L, Pertes & Charges */}
                <div ref={rightPanelRef} className="flex flex-col gap-6">
                    {/* Tab selector */}
                    <div className="glass-card p-1.5 flex gap-1">
                        {([
                            { key: 'profitability', label: 'P&L' },
                            { key: 'losses', label: trWeb('web_text.pertes_2cf271', 'Pertes') },
                            { key: 'products', label: 'Charges' },
                        ] as const).map(tab => {
                            const activeResultTab = (rightTab === 'losses' || rightTab === 'products') ? rightTab : 'profitability';
                            return (
                                <button key={tab.key} onClick={() => setRightTab(tab.key)}
                                    className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${activeResultTab === tab.key ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}>
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* P&L Tab */}
                    {((rightTab !== 'losses' && rightTab !== 'products')) && (
                        <div className="glass-card p-6 flex flex-col items-center">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest self-start mb-6">{trWeb('web_text.rentabilite_operationnelle_4d4366', 'Rentabilité opérationnelle')}</h3>
                            {/* Marge brute circular */}
                            <div className="relative w-44 h-44 mb-6">
                                <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#ffffff05" strokeWidth="3" />
                                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#3B82F6" strokeWidth="3"
                                        strokeDasharray={`${Math.max(0, Math.min(marginPct, 100))} ${100 - Math.max(0, Math.min(marginPct, 100))}`} />
                                </svg>
                                <div className="absolute inset-0 flex flex-col items-center justify-center">
                                    <span className="text-3xl font-black text-white">{marginPct.toFixed(0)}%</span>
                                    <span className="text-[9px] text-slate-500 font-black uppercase tracking-widest">{trWeb('web_text.marge_brute_72223e', 'Marge brute')}</span>
                                </div>
                            </div>
                            <div className="w-full space-y-3">
                                {[
                                    { label: trWeb('web_text.chiffre_d_affaires_0a341b', 'Chiffre d\'affaires'), value: stats.revenue || 0, color: 'bg-emerald-500', pct: 100 },
                                    { label: trWeb('web_text.cout_d_achat_des_produits_vendus_c430b7', 'Coût d\'achat des produits vendus'), value: stats.cogs || 0, color: 'bg-blue-500', pct: stats.revenue > 0 ? (stats.cogs / stats.revenue) * 100 : 0 },
                                    { label: 'Charges fixes', value: stats.expenses || 0, color: 'bg-rose-500', pct: stats.revenue > 0 ? (stats.expenses / stats.revenue) * 100 : 0 },
                                    { label: 'Pertes stock', value: stats.total_losses || 0, color: 'bg-orange-500', pct: stats.revenue > 0 ? (stats.total_losses / stats.revenue) * 100 : 0 },
                                ].map(row => (
                                    <div key={row.label} className="bg-white/5 rounded-xl p-3 border border-white/5">
                                        <div className="flex justify-between items-center mb-1.5">
                                            <span className="text-[10px] font-bold text-slate-400">{row.label}</span>
                                            <span className="text-xs font-black text-white">{formatCurrency(row.value)}</span>
                                        </div>
                                        <div className="w-full bg-white/5 h-1 rounded-full overflow-hidden">
                                            <div className={`${row.color} h-full rounded-full transition-all`} style={{ width: `${Math.min(row.pct, 100)}%` }} />
                                        </div>
                                    </div>
                                ))}
                                <div className="mt-2 p-3 rounded-xl border-2 border-primary/30 bg-primary/5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs font-black text-primary uppercase tracking-widest">{trWeb('web_text.resultat_net_1bbe6f', 'Résultat net')}</span>
                                        <span className={`text-sm font-black ${(stats.net_profit || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {formatCurrency(stats.net_profit || 0)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Losses Tab */}
                    {rightTab === 'losses' && (
                        <div className="glass-card p-6">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                                <TrendingDown size={16} className="text-rose-400" /> {trWeb('web_text.analyse_des_pertes_62cc2f', 'Analyse des Pertes')} </h3>
                            <div className="space-y-3">
                                {Object.keys(stats.loss_breakdown || {}).length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-6">{trWeb('web_text.aucune_perte_enregistree_c5408b', 'Aucune perte enregistrée.')}</p>
                                ) : (
                                    Object.entries(stats.loss_breakdown || {}).map(([reason, amount]: [string, any]) => (
                                        <div key={reason} className="flex justify-between items-center p-3 bg-rose-500/5 rounded-xl border border-rose-500/10">
                                            <span className="text-xs font-bold text-slate-400 truncate flex-1 mr-2">{reason}</span>
                                            <span className="text-sm font-black text-rose-400 shrink-0">-{formatCurrency(amount)}</span>
                                        </div>
                                    ))
                                )}
                                {stats.total_losses > 0 && (
                                    <div className="pt-3 border-t border-white/5 flex justify-between">
                                        <span className="text-xs font-bold text-slate-500">Total pertes</span>
                                        <span className="text-sm font-black text-rose-400">-{formatCurrency(stats.total_losses)}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Charges breakdown Tab */}
                    {rightTab === 'products' && (
                        <div className="glass-card p-6">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6">{trWeb('web_text.repartition_des_charges_f58e90', 'Répartition des charges')}</h3>
                            <div className="space-y-3">
                                {Object.keys(stats.expenses_breakdown || {}).length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-6">{trWeb('web_text.aucune_depense_sur_cette_periode_71bdb5', 'Aucune dépense sur cette période.')}</p>
                                ) : (
                                    Object.entries(stats.expenses_breakdown || {})
                                        .sort(([, a]: any, [, b]: any) => b - a)
                                        .map(([cat, amount]: [string, any]) => {
                                            const catObj = EXPENSE_CATEGORY_KEYS.find(c => c.value === cat); const label = catObj ? t(catObj.labelKey) : cat;
                                            const pct = (stats.expenses || 0) > 0 ? (amount / stats.expenses) * 100 : 0;
                                            return (
                                                <div key={cat} className="p-3 bg-white/5 rounded-xl border border-white/5">
                                                    <div className="flex justify-between items-center mb-1.5">
                                                        <span className="text-xs font-bold text-slate-300">{label}</span>
                                                        <span className="text-xs font-black text-white">{formatCurrency(amount)}</span>
                                                    </div>
                                                    <div className="w-full bg-white/5 h-1 rounded-full overflow-hidden">
                                                        <div className="bg-rose-500 h-full rounded-full" style={{ width: `${pct}%` }} />
                                                    </div>
                                                    <p className="text-[10px] text-slate-600 mt-1 text-right">{pct.toFixed(0)}%</p>
                                                </div>
                                            );
                                        })
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            </>
            )}

            {/* Onglet 2 : Trésorerie & Stock */}
            {workspaceTab === 'treasury' && (
                <div className="space-y-6">
                    {!isChannelView && (
                        <div className="rounded-2xl border border-primary/30 bg-primary/10 p-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold uppercase tracking-wide text-primary">{trWeb('web_text.argent_disponible_estimation_2f3954', 'Argent disponible (estimation)')}</p>
                                    {stats.cash_position ? (
                                        <>
                                            <p className="mt-1 text-2xl font-black text-white">{formatCurrency(stats.cash_position.estimate)}</p>
                                            <p className="mt-1 text-xs leading-5 text-slate-400">
                                                {trWeb('web_text.depart_ba58cc', 'Départ :')} {formatCurrency(stats.cash_position.opening_amount)} {trWeb('web_text.le_593b74', 'le')} {formatDate(stats.cash_position.opening_date)} {trWeb('web_text.encaisse_depuis_98bf4c', '· encaissé depuis :')} {formatCurrency(stats.cash_position.collected)} {trWeb('web_text.depenses_payees_5a16a1', '· dépenses payées :')} {formatCurrency(stats.cash_position.expenses)} {trWeb('web_text.commandes_fournisseurs_recues_89f083', '· commandes fournisseurs reçues :')} {formatCurrency(stats.cash_position.purchases)}
                                            </p>
                                            <p className="text-xs leading-5 text-slate-500">{trWeb('web_text.estimation_elle_suppose_que_toutes_les_1bd77d', 'Estimation : elle suppose que toutes les dépenses et les commandes fournisseurs reçues ont été payées.')}</p>
                                        </>
                                    ) : (
                                        <p className="mt-1 text-sm leading-6 text-slate-300">{trWeb('web_text.indiquez_l_argent_que_vous_aviez_c1d078', 'Indiquez l\'argent que vous aviez (caisse, Mobile Money, banque) le jour où vous commencez avec Stockman : l\'application estimera ensuite l\'argent disponible.')}</p>
                                    )}
                                </div>
                                <button type="button" onClick={openOpeningCash} className="rounded-xl border border-primary/40 px-4 py-2 text-sm font-bold text-primary hover:bg-primary/10">
                                    {stats.cash_position ? trWeb('web_text.modifier_le_solde_de_depart_a3b7e0', 'Modifier le solde de départ') : trWeb('web_text.definir_le_solde_de_depart_2fa635', 'Définir le solde de départ')}
                                </button>
                            </div>
                        </div>
                    )}

                    <FinanceViewPanel
                        view="treasury"
                        stats={stats}
                        formatCurrency={formatCurrency}
                    />

                    {(stats.stock_value > 0 || stats.stock_selling_value > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <button
                                type="button"
                                onClick={() => handleOpenFinanceDetail('stock_value')}
                                className="glass-card p-5 flex items-center gap-4 text-left hover:border-primary/30 transition-all"
                            >
                                <div className="w-11 h-11 rounded-xl bg-violet-500/20 flex items-center justify-center">
                                    <Package size={20} className="text-violet-400" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">{trWeb('web_text.valeur_stock_cout_4c5a64', 'Valeur Stock (Coût)')}</p>
                                        <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">{trWeb('web_text.instantane_actuel_891ab4', 'Instantané actuel')}</span>
                                    </div>
                                    <p className="text-white font-black text-xl mt-0.5">{formatCurrency(stats.stock_value)}</p>
                                    <p className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-primary">{trWeb('web_text.voir_le_detail_c6565c', 'Voir le détail')}</p>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleOpenFinanceDetail('stock_selling_value')}
                                className="glass-card p-5 flex items-center gap-4 text-left hover:border-primary/30 transition-all"
                            >
                                <div className="w-11 h-11 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                                    <BarChart2 size={20} className="text-emerald-400" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">Valeur Stock (Vente)</p>
                                        <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">{trWeb('web_text.instantane_actuel_891ab4', 'Instantané actuel')}</span>
                                    </div>
                                    <p className="text-white font-black text-xl mt-0.5">{formatCurrency(stats.stock_selling_value)}</p>
                                    <p className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-primary">{trWeb('web_text.voir_le_detail_c6565c', 'Voir le détail')}</p>
                                </div>
                            </button>
                        </div>
                    )}

                    <div className="glass-card p-6">
                        <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6">
                            {trWeb('web_text.methodes_de_paiement_5abf30', 'Méthodes de paiement ·')} {activeRange.label}
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {Object.keys(stats.payment_breakdown || {}).length === 0 ? (
                                <p className="text-xs text-slate-500 italic text-center py-4 md:col-span-3">{trWeb('web_text.aucune_vente_sur_cette_periode_2f6658', 'Aucune vente sur cette période.')}</p>
                            ) : (
                                Object.entries(stats.payment_breakdown || {}).map(([method, amount]: [string, any]) => (
                                    <div key={method} className="p-4 bg-white/5 rounded-2xl border border-white/5">
                                        <div className="flex justify-between items-center mb-2">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                                {paymentMethodLabel(method, t)}
                                            </span>
                                            <span className="text-sm font-black text-white">{formatCurrency(amount)}</span>
                                        </div>
                                        <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                            <div className={`h-full rounded-full ${method === 'cash' ? 'bg-emerald-500' : method === 'credit' ? 'bg-indigo-500' : 'bg-amber-500'}`}
                                                style={{ width: `${stats.revenue > 0 ? (amount / stats.revenue) * 100 : 0}%` }} />
                                        </div>
                                        <p className="text-[10px] text-slate-600 mt-1 text-right">
                                            {stats.revenue > 0 ? ((amount / stats.revenue) * 100).toFixed(1) : 0}%
                                        </p>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Onglet 3 : Opérations (Dépenses, Ventes, Factures & Journal fiscal) */}
            {workspaceTab === 'operations' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Expense History */}
                        <div className="glass-card p-6">
                            <div className="flex justify-between items-center gap-3 mb-6">
                                <div>
                                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                                        <Wallet size={18} className="text-primary" />
                                        {trWeb('web_text.historique_des_depenses_319907', 'Historique des Dépenses')} </h3>
                                    <p className="text-xs text-slate-400 mt-1">
                                        {activeRange.label} · {filteredExpenses.length} {trWeb('web_text.depense_s_b944ab', 'dépense(s) ·')} {formatCurrency(totalFilteredExpenses)}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    {!isChannelView && (
                                        <button
                                            type="button"
                                            onClick={() => setShowRecurringModal(true)}
                                            className="px-3 py-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200 flex items-center gap-1.5 transition-all"
                                        >
                                            <Repeat size={14} className="text-amber-400" />
                                            <span>Charges fixes</span>
                                        </button>
                                    )}
                                    <div className="relative">
                                        <button
                                            onClick={() => setIsExpenseFilterOpen(prev => !prev)}
                                            className={`p-2 rounded-lg transition-all ${filterExpenseCategory !== 'all' ? 'text-primary bg-primary/10' : 'text-slate-400 hover:text-white'}`}
                                        >
                                            <Filter size={18} />
                                        </button>
                                        {isExpenseFilterOpen && (
                                            <div className="absolute top-full right-0 mt-2 w-48 bg-surface-raised border border-white/10 rounded-2xl shadow-2xl z-50 p-2">
                                                <button onClick={() => { setFilterExpenseCategory('all'); setIsExpenseFilterOpen(false); }}
                                                    className={`w-full text-left px-3 py-2 rounded-xl text-sm font-bold transition-all ${filterExpenseCategory === 'all' ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}>
                                                    {trWeb('web_text.toutes_categories_f85cd4', 'Toutes catégories')} </button>
                                                {EXPENSE_CATEGORY_KEYS.map(cat => (
                                                    <button key={cat.value} onClick={() => { setFilterExpenseCategory(cat.value); setIsExpenseFilterOpen(false); }}
                                                        className={`w-full text-left px-3 py-2 rounded-xl text-sm font-bold transition-all ${filterExpenseCategory === cat.value ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}>
                                                        {t(cat.labelKey)}
                                                    </button>
                                                ))}
                                                {customCategories.filter(c => !EXPENSE_CATEGORY_KEYS.some(k => k.value === c)).map(cat => (
                                                    <button key={cat} onClick={() => { setFilterExpenseCategory(cat); setIsExpenseFilterOpen(false); }}
                                                        className={`w-full text-left px-3 py-2 rounded-xl text-sm font-bold transition-all ${filterExpenseCategory === cat ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}>
                                                        {cat}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                {pendingSummary.pendingTotal > 0 && (
                                    <div className="mb-2 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                        {pendingSummary.pendingTotal === 1
                                            ? trWeb('web_text.1_ecriture_comptable_est_en_attente_cb1661', '1 écriture comptable est en attente de synchronisation.')
                                            : trWeb('web_text.ecritures_comptables_sont_en_attente_de_6713df', '{{v0}} écritures comptables sont en attente de synchronisation.', { v0: (pendingSummary.pendingTotal) })}
                                    </div>
                                )}
                                {filteredExpenses.length === 0 ? (
                                    <div className="text-center py-10 text-slate-500 font-medium">{trWeb('web_text.aucune_depense_sur_cette_periode_fc750e', 'Aucune dépense sur cette période (')}{activeRange.label}).</div>
                                ) : (
                                    filteredExpenses.map((exp: any) => (
                                        <div key={exp.expense_id} className="group flex items-center justify-between p-4 bg-white/5 border border-white/5 rounded-2xl hover:border-white/10 transition-all">
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center text-rose-400 text-xs font-black">
                                                    {exp.category.substring(0, 3).toUpperCase()}
                                                </div>
                                                <div>
                                                    <h4 className="text-white font-bold text-sm">{exp.description || exp.category}</h4>
                                                    <p className="text-[10px] text-slate-500 uppercase font-black tracking-widest">
                                                        {formatDate(exp.created_at)} - {(() => { const c = EXPENSE_CATEGORY_KEYS.find(c => c.value === exp.category); return c ? t(c.labelKey) : exp.category; })()}
                                                    </p>
                                                    {exp.offline_pending && (
                                                        <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-amber-400">{trWeb('web_text.en_attente_de_synchronisation_9b1f9e', 'En attente de synchronisation')}</p>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="text-rose-400 font-black text-lg">-{formatCurrency(exp.amount)}</span>
                                                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-all">
                                                    <button onClick={() => handleOpenEditExpense(exp)} className="p-2 text-slate-500 hover:text-primary transition-colors">
                                                        <Edit2 size={14} />
                                                    </button>
                                                    <button onClick={() => handleDeleteExpense(exp.expense_id)} className="p-2 text-slate-500 hover:text-rose-500 transition-colors">
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        {/* Ventes & Factures */}
                        <div ref={rightPanelRef} className="glass-card p-6">
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                                <div className="bg-white/5 p-1 rounded-xl flex gap-1">
                                    <button
                                        type="button"
                                        onClick={() => setRightTab('sales')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${rightTab !== 'invoices' ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}
                                    >
                                        Ventes ({channelSales.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRightTab('invoices')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${rightTab === 'invoices' ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}
                                    >
                                        Factures ({invoiceHistory.length})
                                    </button>
                                </div>
                                {rightTab === 'invoices' && (
                                    <button
                                        onClick={handleOpenFreeInvoice}
                                        className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                                    >
                                        <Plus size={14} /> {trWeb('web_text.nouvelle_3278b0', 'Nouvelle')} </button>
                                )}
                            </div>

                            {rightTab !== 'invoices' ? (
                                <div className="space-y-3">
                                    {pendingSummary.pendingSaleCancellations > 0 && (
                                        <div className="mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                            {pendingSummary.pendingSaleCancellations === 1
                                                ? '1 annulation de vente est en attente de synchronisation.'
                                                : trWeb('web_text.annulations_de_vente_sont_en_attente_f5b580', '{{v0}} annulations de vente sont en attente de synchronisation.', { v0: (pendingSummary.pendingSaleCancellations) })}
                                        </div>
                                    )}
                                    {channelSales.length === 0 ? (
                                        <div className="text-center py-10 text-slate-500 font-medium">{trWeb('web_text.aucune_vente_sur_cette_periode_241a5b', 'Aucune vente sur cette période (')}{activeRange.label}).</div>
                                    ) : (
                                        channelSales.map((sale) => (
                                            <div key={sale.sale_id} className="p-4 bg-white/5 rounded-2xl border border-white/5 hover:border-white/10 transition-all">
                                                <div className="flex items-start justify-between gap-4">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedSaleDetail(sale)}
                                                        className="min-w-0 flex-1 text-left group/sale"
                                                    >
                                                        <p className="text-white font-bold truncate group-hover/sale:text-primary transition-colors">{sale.customer_name || trWeb('web_text.client_divers_be8e11', 'Client divers')}</p>
                                                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                            {formatDate(sale.created_at)} • {sale.item_count} article(s){sale.source === 'ecommerce' ? ' • E-com' : ''}
                                                        </p>
                                                        <p className="text-xs text-slate-400 mt-2 truncate">
                                                            {sale.items.map((item) => item.product_name).filter(Boolean).join(', ') || trWeb('web_text.vente_9e7753', 'Vente')}
                                                        </p>
                                                        <p className="text-[11px] font-bold text-primary mt-1.5">
                                                            {trWeb('web_text.voir_le_detail_ee815d', 'Voir le détail (')}{sale.items.length}) ›
                                                            {(sale.returned_total || 0) > 0 && sale.status !== 'cancelled' ? (
                                                                <span className="ml-2 text-amber-300">· Retour (-{formatCurrency(sale.returned_total || 0)})</span>
                                                            ) : null}
                                                        </p>
                                                    </button>
                                                    <div className="text-right shrink-0">
                                                        <p className="text-white font-black text-lg">{formatCurrency(sale.total_amount)}</p>
                                                        <div className="mt-2 flex flex-col items-end gap-2">
                                                            <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black">
                                                                {paymentMethodLabel(sale.payment_method, t)}
                                                            </p>
                                                            <span className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-[0.18em] ${getSaleStatusClassName(sale)}`}>
                                                                {getSaleStatusLabel(sale)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex gap-2 mt-4">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedSaleDetail(sale)}
                                                        className="bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 px-3 py-2 rounded-xl text-xs font-bold transition-all"
                                                    >
                                                        {trWeb('web_text.detail_7ce06a', 'Détail')} </button>
                                                    {sale.invoice_id ? (
                                                        <button
                                                            onClick={() => handleOpenInvoice(sale.invoice_id!, invoiceHistory.find((invoice) => invoice.invoice_id === sale.invoice_id))}
                                                            className="flex-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-2 rounded-xl text-xs font-bold transition-all"
                                                        >
                                                            Voir {sale.invoice_label || 'facture'}
                                                        </button>
                                                    ) : sale.status !== 'cancelled' ? (
                                                        <button
                                                            onClick={() => handleCreateInvoiceFromSale(sale.sale_id)}
                                                            disabled={invoiceBusyId === sale.sale_id}
                                                            className="flex-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-50"
                                                        >
                                                            {invoiceBusyId === sale.sale_id ? trWeb('web_text.creation_dca950', 'Création...') : trWeb('web_text.creer_une_facture_13a9be', 'Créer une facture')}
                                                        </button>
                                                    ) : null}
                                                    {sale.status !== 'cancelled' && !sale.invoice_id ? (
                                                        <button
                                                            onClick={() => void handleCancelSale(sale.sale_id)}
                                                            disabled={cancellingSaleId === sale.sale_id}
                                                            className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 px-3 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-50"
                                                        >
                                                            {cancellingSaleId === sale.sale_id
                                                                ? t('accounting.cancelling_sale', { defaultValue: 'Annulation...' })
                                                                : t('accounting.cancel_sale', { defaultValue: 'Annuler la vente' })}
                                                        </button>
                                                    ) : null}
                                                </div>
                                                {sale.status === 'cancelled' && sale.cancelled_at ? (
                                                    <p className="mt-3 text-[11px] text-rose-300">
                                                        {t('accounting.cancelled_on', {
                                                            defaultValue: 'Annulée le {{date}}',
                                                            date: formatDate(sale.cancelled_at),
                                                        })}
                                                    </p>
                                                ) : null}
                                            </div>
                                        ))
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {pendingSummary.pendingInvoices > 0 && (
                                        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                            {pendingSummary.pendingInvoices === 1
                                                ? '1 facture est en attente de synchronisation.'
                                                : trWeb('web_text.factures_sont_en_attente_de_synchronisation_e452c4', '{{v0}} factures sont en attente de synchronisation.', { v0: (pendingSummary.pendingInvoices) })}
                                        </div>
                                    )}
                                    {invoiceHistory.length === 0 ? (
                                        <p className="text-xs text-slate-500 italic text-center py-6">{trWeb('web_text.aucune_facture_sur_cette_periode_5696de', 'Aucune facture sur cette période.')}</p>
                                    ) : (
                                        invoiceHistory.map((invoice) => (
                                            <div key={invoice.invoice_id} className="p-4 bg-white/5 rounded-2xl border border-white/5">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="text-white font-bold truncate">{invoice.invoice_number}</p>
                                                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                            {(invoice.invoice_label || 'Facture').toUpperCase()} · {formatDate(invoice.issued_at)}
                                                        </p>
                                                        <p className="text-xs text-slate-400 mt-2 truncate">{invoice.customer_name || trWeb('web_text.client_divers_be8e11', 'Client divers')}</p>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <p className="text-white font-black">{formatCurrency(invoice.total_amount)}</p>
                                                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                            {(invoice as any).offline_pending ? trWeb('web_text.en_attente_a63fe8', 'EN ATTENTE') : invoice.document_type === 'credit_note' ? trWeb('web_text.avoir_4d5324', 'AVOIR') : invoice.status === 'paid' ? trWeb('web_text.payee_c2e875', 'PAYÉE') : invoice.status === 'credited' ? trWeb('web_text.annulee_4bd760', 'ANNULÉE') : invoice.status === 'partially_credited' ? trWeb('web_text.partiellement_annulee_319d36', 'PARTIELLEMENT ANNULÉE') : trWeb('web_text.a_payer_4cc362', 'À PAYER')}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex gap-2 mt-4">
                                                    <button
                                                        onClick={() => handleOpenInvoice(invoice.invoice_id, invoice)}
                                                        className="flex-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-2 rounded-xl text-xs font-bold transition-all"
                                                    >
                                                        {trWeb('web_text.ouvrir_42c077', 'Ouvrir')} </button>
                                                    {invoice.document_type !== 'credit_note' && invoice.status !== 'credited' && !(invoice as any).offline_pending && (
                                                        <button
                                                            onClick={() => openCreditNote(invoice)}
                                                            className="flex-1 bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 py-2 rounded-xl text-xs font-bold transition-all"
                                                        >
                                                            {trWeb('web_text.creer_un_avoir_d6e925', 'Créer un avoir')} </button>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {currentUser?.platform_modules?.accounting_exports !== false && (
                        <AccountingExportsCard
                            formatCurrency={formatCurrency}
                            days={activeRange.daysCount}
                            startDate={activeRange.startDate}
                            endDate={activeRange.endDate}
                            storeId={currentUser?.active_store_id}
                        />
                    )}

                    <FiscalLedgerCard formatCurrency={formatCurrency} storeId={currentUser?.active_store_id} />
                </div>
            )}

            {/* Modals */}
            <AccountingReportModal isOpen={showReportModal} onClose={() => setShowReportModal(false)} stats={stats} expenses={expenses} period={activeRange.daysCount} startDate={activeRange.startDate} endDate={activeRange.endDate} />
            {!currentUser?.parent_user_id && (
                <DataMigrationModal
                    isOpen={showMigrationModal}
                    onClose={() => setShowMigrationModal(false)}
                    onImported={() => { void loadData(); }}
                />
            )}
            {creditNoteInvoice && (
                <Modal isOpen onClose={() => setCreditNoteInvoice(null)} title={trWeb('web_text.avoir_sur_la_facture_01a11e', 'Avoir sur la facture {{v0}}', { v0: (creditNoteInvoice.invoice_number) })} maxWidth="lg">
                    <div className="space-y-4 py-2">
                        <p className="text-sm text-slate-400">{trWeb('web_text.l_avoir_annule_tout_ou_partie_954866', 'L\'avoir annule tout ou partie de cette facture, avec la même TVA. La facture d\'origine reste dans l\'historique.')}</p>
                        <div className="flex flex-wrap gap-2">
                            {[trWeb('web_text.retour_client_89ecd2', 'Retour client'), trWeb('web_text.erreur_de_prix_a47112', 'Erreur de prix'), trWeb('web_text.remise_accordee_e6beea', 'Remise accordée'), 'Annulation'].map((reason) => (
                                <button key={reason} type="button" onClick={() => setCreditNoteReason(reason)}
                                    className={`rounded-full px-3 py-1.5 text-xs font-bold border ${creditNoteReason === reason ? 'bg-primary text-white border-primary' : 'bg-white/5 text-slate-300 border-white/10'}`}>
                                    {reason}
                                </button>
                            ))}
                        </div>
                        <div className="space-y-2">
                            {creditNoteInvoice.items.map((item, index) => (
                                <label key={index} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                                    <span className="text-sm text-slate-200">{item.description} <span className="text-slate-500">({formatCurrency(item.line_total)})</span></span>
                                    <span className="flex items-center gap-2 text-xs text-slate-400">{trWeb('web_text.quantite_a_annuler_a3df91', 'Quantité à annuler')} <input type="number" min="0" step="any" value={creditNoteQuantities[index] ?? ''}
                                            onChange={(event) => setCreditNoteQuantities((current) => current.map((value, i) => (i === index ? event.target.value : value)))}
                                            className="w-20 rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-right text-sm font-bold text-white" />
                                    </span>
                                </label>
                            ))}
                        </div>
                        {creditNoteError && <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm font-semibold text-rose-200">{creditNoteError}</p>}
                        <div className="flex gap-3">
                            <button type="button" onClick={() => setCreditNoteInvoice(null)} className="flex-1 rounded-xl border border-white/10 py-3 text-sm font-bold text-slate-300">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                            <button type="button" disabled={creditNoteSaving} onClick={() => void handleCreateCreditNote()} className="flex-1 rounded-xl bg-primary py-3 text-sm font-bold text-white disabled:opacity-50">
                                {creditNoteSaving ? trWeb('web_text.creation_2a06d1', 'Création…') : trWeb('web_text.creer_l_avoir_a4115a', 'Créer l\'avoir')}
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
            <InvoiceModal isOpen={!!selectedInvoice} onClose={() => setSelectedInvoice(null)} invoice={selectedInvoice} />
            <SaleDetailModal
                sale={selectedSaleDetail}
                onClose={() => setSelectedSaleDetail(null)}
                formatCurrency={formatCurrency}
                formatDate={formatDate}
                paymentLabel={(method) => paymentMethodLabel(method, t)}
                onOpenReceipt={(s) => setReceiptSale(s)}
                onOpenInvoice={
                    selectedSaleDetail && (selectedSaleDetail.invoice_id || selectedSaleDetail.status !== 'cancelled')
                        ? (s) => {
                            setSelectedSaleDetail(null);
                            if (s.invoice_id) {
                                handleOpenInvoice(s.invoice_id, invoiceHistory.find((inv) => inv.invoice_id === s.invoice_id));
                            } else {
                                void handleCreateInvoiceFromSale(s.sale_id);
                            }
                        }
                        : undefined
                }
                invoiceActionLabel={selectedSaleDetail?.invoice_id ? `Voir ${selectedSaleDetail.invoice_label || 'facture'}` : trWeb('web_text.creer_une_facture_13a9be', 'Créer une facture')}
                onSaleUpdated={(updatedSale) => {
                    setSelectedSaleDetail((prev) => prev ? { ...prev, ...updatedSale, item_count: updatedSale.items?.length ?? prev.item_count } : null);
                    void loadData();
                }}
            />
            <DigitalReceiptModal
                isOpen={!!receiptSale}
                onClose={() => setReceiptSale(null)}
                sale={receiptSale}
                businessInfo={{
                    name: storeList.find((st) => st.store_id === receiptSale?.store_id)?.receipt_business_name
                        || storeList.find((st) => st.store_id === currentUser?.active_store_id)?.receipt_business_name
                        || currentUser?.name,
                    footer: storeList.find((st) => st.store_id === receiptSale?.store_id)?.receipt_footer,
                }}
            />

            {/* Free Invoice Creation Modal */}
            {showFreeInvoiceModal && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={requestCloseFreeInvoiceModal}>
                    <div className="bg-surface-raised rounded-2xl border border-white/10 w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-white/10">
                            <h2 className="text-white font-bold text-lg flex items-center gap-2">
                                <FileText size={20} className="text-emerald-400" /> {trWeb('web_text.nouvelle_facture_libre_f261a6', 'Nouvelle facture libre')} </h2>
                            <button onClick={requestCloseFreeInvoiceModal} className="text-slate-400 hover:text-white"><X size={20} /></button>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar space-y-5">
                            {/* Client */}
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">{trWeb('web_text.client_1bdd79', 'Client')}</label>
                                <input
                                    type="text"
                                    value={freeInvCustomerName}
                                    onChange={e => setFreeInvCustomerName(e.target.value)}
                                    placeholder={trWeb('web_text.nom_du_client_optionnel_c9c03a', 'Nom du client (optionnel)')}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                />
                                <input
                                    type="text"
                                    value={freeInvCustomerAddress}
                                    onChange={e => setFreeInvCustomerAddress(e.target.value)}
                                    placeholder={trWeb('web_text.adresse_du_client_a30f46', 'Adresse du client')}
                                    className="mt-3 w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                />
                                <input
                                    type="text"
                                    value={freeInvCustomerLegalId}
                                    onChange={e => setFreeInvCustomerLegalId(e.target.value)}
                                    placeholder={trWeb('web_text.siren_france_ninea_senegal_ou_tva_d66b18', 'SIREN (France), NINEA (Sénégal) ou TVA intracommunautaire du client professionnel')}
                                    className="mt-3 w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                />
                                <label className="mt-3 flex items-center gap-2 text-sm text-slate-300">
                                    <input type="checkbox" checked={freeInvCustomerProfessional} onChange={e => setFreeInvCustomerProfessional(e.target.checked)} className="h-4 w-4" />
                                    Client professionnel
                                </label>
                                <div className="mt-3 grid grid-cols-2 gap-3">
                                    <input
                                        type="text"
                                        value={freeInvPurchaseOrder}
                                        onChange={e => setFreeInvPurchaseOrder(e.target.value)}
                                        placeholder={trWeb('web_text.bon_de_commande_si_etabli_0053b4', 'Bon de commande (si établi)')}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                    />
                                    <input
                                        type="date"
                                        value={freeInvDueDate}
                                        onChange={e => setFreeInvDueDate(e.target.value)}
                                        aria-label={trWeb('web_text.echeance_de_paiement_8d9436', 'Échéance de paiement')}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Items */}
                            <div>
                                <div className="flex items-center justify-between mb-3">
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">{trWeb('web_text.articles_7c4228', 'Articles')}</label>
                                    <button onClick={handleAddFreeInvItem} className="text-xs text-primary hover:text-primary/80 font-bold flex items-center gap-1">
                                        <Plus size={14} /> {trWeb('web_text.ajouter_une_ligne_ba241f', 'Ajouter une ligne')} </button>
                                </div>
                                <div className="space-y-3">
                                    {freeInvItems.map((item, idx) => (
                                        <div key={idx} className="bg-white/5 border border-white/10 rounded-xl p-4 space-y-3">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={item.description}
                                                    onChange={e => handleFreeInvItemChange(idx, 'description', e.target.value)}
                                                    placeholder="Description *"
                                                    className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                                />
                                                {freeInvItems.length > 1 && (
                                                    <button onClick={() => handleRemoveFreeInvItem(idx)} className="text-slate-500 hover:text-rose-400 p-1">
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-3 gap-3">
                                                <div>
                                                    <label className="text-[10px] text-slate-500 mb-1 block">{trWeb('web_text.quantite_09a38f', 'Quantité')}</label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={e => handleFreeInvItemChange(idx, 'quantity', e.target.value)}
                                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:border-primary focus:outline-none"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] text-slate-500 mb-1 block">{trWeb('web_text.prix_unitaire_3e848c', 'Prix unitaire')}</label>
                                                    <input
                                                        type="number"
                                                        value={item.unit_price}
                                                        onChange={e => handleFreeInvItemChange(idx, 'unit_price', e.target.value)}
                                                        placeholder="0"
                                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:border-primary focus:outline-none"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] text-slate-500 mb-1 block">TVA %</label>
                                                    <input
                                                        type="number"
                                                        value={item.tax_rate}
                                                        onChange={e => handleFreeInvItemChange(idx, 'tax_rate', e.target.value)}
                                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:border-primary focus:outline-none"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Discount */}
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">{trWeb('web_text.remise_ce12d9', 'Remise')}</label>
                                    <input
                                        type="number"
                                        value={freeInvDiscount}
                                        onChange={e => setFreeInvDiscount(e.target.value)}
                                        placeholder="0"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">{trWeb('web_text.conditions_de_paiement_a9b1c9', 'Conditions de paiement')}</label>
                                    <input
                                        type="text"
                                        value={freeInvPaymentTerms}
                                        onChange={e => setFreeInvPaymentTerms(e.target.value)}
                                        placeholder={trWeb('web_text.ex_paiement_a_30_jours_fed42e', 'Ex : paiement à 30 jours')}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Notes */}
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">{trWeb('web_text.notes_704400', 'Notes')}</label>
                                <textarea
                                    value={freeInvNotes}
                                    onChange={e => setFreeInvNotes(e.target.value)}
                                    placeholder={trWeb('web_text.notes_ou_remarques_fa712a', 'Notes ou remarques...')}
                                    rows={2}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none resize-none"
                                />
                            </div>

                            <label className="flex items-center gap-2 text-sm font-bold text-slate-200">
                                <input type="checkbox" checked={freeInvPaid} onChange={(event) => setFreeInvPaid(event.target.checked)} className="h-4 w-4" />
                                {trWeb('web_text.deja_payee_28e2b6', 'Déjà payée')} </label>

                            {/* Total preview */}
                            <div className="flex justify-between items-center bg-primary/10 rounded-xl p-4 border border-primary/20">
                                <span className="text-sm font-bold text-slate-300">{trWeb('web_text.total_estime_c6028d', 'Total estimé')}</span>
                                <span className="text-xl font-black text-primary">{formatCurrency(freeInvTotal)}</span>
                            </div>
                        </div>

                        <div className="p-6 border-t border-white/10">
                            <button
                                onClick={handleCreateFreeInvoice}
                                disabled={freeInvSaving || freeInvItems.every(i => !i.description.trim() || !parseFloat(i.unit_price))}
                                className="w-full btn-primary rounded-xl py-3 font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {freeInvSaving ? (
                                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                ) : (
                                    <>
                                        <FileText size={18} /> {trWeb('web_text.creer_la_facture_d28b4f', 'Créer la facture')} </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <AnalyticsKpiDetailsModal
                open={detailOpen}
                detail={detail}
                loading={detailLoading}
                onClose={() => {
                    setDetailOpen(false);
                    setDetail(null);
                }}
            />

            {/* Expense Add/Edit Modal */}
            {showExpenseModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={requestCloseExpenseModal} />
                    <div className="glass-card w-full max-w-md relative z-10 p-8">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-2xl font-bold text-white">{editingExpense ? trWeb('web_text.modifier_la_depense_ceab6c', 'Modifier la dépense') : trWeb('web_text.nouvelle_depense_66a071', 'Nouvelle dépense')}</h2>
                            <button onClick={requestCloseExpenseModal} className="p-2 text-slate-500 hover:text-white transition-colors">
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveExpense} className="space-y-4">
                            <div className="flex flex-col gap-2">
                                <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">{t('accounting.category')}</label>
                                <select
                                    className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 text-sm font-bold"
                                    value={newExpense.category}
                                    onChange={(e) => setNewExpense({ ...newExpense, category: e.target.value })}
                                >
                                    {activeExpenseCategories.map(cat => (
                                        <option key={cat.value} value={cat.value}>{cat.isDirectLabel ? cat.labelKey : t(cat.labelKey)}</option>
                                    ))}
                                    {customCategories.filter(c => !EXPENSE_CATEGORY_KEYS.some(k => k.value === c)).map(cat => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                                <div className="flex gap-2 mt-1">
                                    <input
                                        type="text"
                                        placeholder={t('accounting.new_category_placeholder', { defaultValue: 'Nouvelle catégorie...' })}
                                        className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
                                        value={newCategoryDraft}
                                        onChange={(e) => setNewCategoryDraft(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCategory(); } }}
                                    />
                                    <button type="button" onClick={handleAddCategory} disabled={!newCategoryDraft.trim()}
                                        className="px-3 py-2 rounded-xl bg-primary/20 text-primary font-bold text-sm hover:bg-primary/30 transition-all disabled:opacity-30">
                                        <Plus size={16} />
                                    </button>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="flex flex-col gap-2">
                                    <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">{trWeb('web_text.montant_4adcd9', 'Montant')}</label>
                                    <input
                                        type="number"
                                        placeholder="0"
                                        className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 text-xl font-black"
                                        value={newExpense.amount}
                                        onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">{trWeb('web_text.date_eb9a4b', 'Date')}</label>
                                    <input
                                        type="date"
                                        max={localDateToYmd(new Date())}
                                        className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 text-sm font-bold"
                                        value={newExpense.date}
                                        onChange={(e) => setNewExpense({ ...newExpense, date: e.target.value })}
                                    />
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">{trWeb('web_text.description_55f8eb', 'Description')}</label>
                                <input
                                    type="text"
                                    placeholder="Ex: Facture SDE Janvier..."
                                    className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 text-sm"
                                    value={newExpense.description}
                                    onChange={(e) => { setNewExpense({ ...newExpense, description: e.target.value }); setCategorySuggestion(null); }}
                                    onBlur={(e) => handleDescriptionBlur(e.target.value)}
                                />
                                {categorySuggestion && (
                                    <button
                                        type="button"
                                        onClick={() => { setNewExpense({ ...newExpense, category: categorySuggestion.category }); setCategorySuggestion(null); }}
                                        className="flex items-center gap-2 text-xs text-primary bg-primary/10 border border-primary/20 rounded-lg px-3 py-2 hover:bg-primary/20 transition-all text-left"
                                    >
                                        <span>💡</span>
                                        <span>{trWeb('web_text.categorie_suggeree_03291a', 'Catégorie suggérée :')} <strong>{categorySuggestion.label}</strong> {trWeb('web_text.cliquer_pour_appliquer_c216d0', '— Cliquer pour appliquer')}</span>
                                    </button>
                                )}
                            </div>
                            {!editingExpense && (
                                <label className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-200 cursor-pointer hover:bg-white/10 transition-all">
                                    <input
                                        type="checkbox"
                                        checked={saveAsRecurring}
                                        onChange={(e) => setSaveAsRecurring(e.target.checked)}
                                        className="h-4 w-4 rounded border-white/20 bg-slate-900 text-primary focus:ring-primary"
                                    />
                                    <span>{trWeb('web_text.enregistrer_aussi_comme_charge_fixe_mensuelle_6ea9d7', 'Enregistrer aussi comme charge fixe mensuelle')}</span>
                                </label>
                            )}
                            <div className="flex gap-4 pt-4">
                                <button type="button" onClick={requestCloseExpenseModal}
                                    className="flex-1 px-4 py-4 rounded-xl border border-white/10 text-white font-bold hover:bg-white/5 transition-all">
                                    {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                <button type="submit" disabled={saving}
                                    className="flex-1 btn-primary py-4 rounded-xl font-black shadow-xl shadow-primary/20 flex items-center justify-center gap-2">
                                    {saving ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Recurring Fixed Expenses Modal */}
            <Modal
                isOpen={showRecurringModal}
                onClose={() => setShowRecurringModal(false)}
                title="Charges fixes mensuelles"
                maxWidth="lg"
            >
                <div className="space-y-6">
                    <p className="text-xs leading-5 text-slate-400">
                        {trWeb('web_text.les_modeles_ci_dessous_servent_a_b118db', 'Les modèles ci-dessous servent à enregistrer vos charges mensuelles (loyer, électricité, salaires, Internet…) en un clic pour chaque mois, sans création automatique fantôme.')} </p>

                    <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                        {!recurringData || recurringData.items.length === 0 ? (
                            <p className="rounded-xl border border-white/10 bg-white/5 py-6 text-center text-xs text-slate-400">
                                {trWeb('web_text.aucune_charge_fixe_configuree_pour_le_56a5ff', 'Aucune charge fixe configurée pour le moment.')} </p>
                        ) : (
                            recurringData.items.map((item) => {
                                const catObj = EXPENSE_CATEGORY_KEYS.find((c) => c.value === item.category);
                                const catLabel = catObj ? t(catObj.labelKey) : item.category;
                                return (
                                    <div key={item.recurring_id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-white truncate">{item.description || catLabel}</p>
                                            <p className="text-[11px] text-slate-400">
                                                {catLabel} · Jour {item.day_of_month} ·{' '}
                                                <span className={item.applied_for_month ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                                                    {item.applied_for_month ? trWeb('web_text.enregistree_d12fe6', 'Enregistrée ({{v0}})', { v0: (activeMonthKey) }) : trWeb('web_text.a_enregistrer_2b33b3', 'À enregistrer ({{v0}})', { v0: (activeMonthKey) })}
                                                </span>
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-3 shrink-0">
                                            <span className="text-sm font-black text-rose-400">{formatCurrency(item.amount)}</span>
                                            <button
                                                type="button"
                                                onClick={() => void handleDeleteRecurringTemplate(item.recurring_id)}
                                                className="p-2 text-slate-400 hover:text-rose-400 transition-colors"
                                                aria-label={trWeb('web_text.supprimer_cette_charge_fixe_6c3a38', 'Supprimer cette charge fixe')}
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <form onSubmit={handleCreateRecurringTemplate} className="space-y-3 border-t border-white/10 pt-4">
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400">{trWeb('web_text.ajouter_une_charge_fixe_25034d', 'Ajouter une charge fixe')}</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <select
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-semibold focus:outline-none focus:border-primary/50"
                                value={newRecurring.category}
                                onChange={(e) => setNewRecurring({ ...newRecurring, category: e.target.value })}
                            >
                                {EXPENSE_CATEGORY_KEYS.map((cat) => (
                                    <option key={cat.value} value={cat.value}>{t(cat.labelKey)}</option>
                                ))}
                            </select>
                            <input
                                type="number"
                                min="1"
                                step="any"
                                placeholder={trWeb('web_text.montant_4adcd9', 'Montant')}
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold focus:outline-none focus:border-primary/50"
                                value={newRecurring.amount}
                                onChange={(e) => setNewRecurring({ ...newRecurring, amount: e.target.value })}
                                required
                            />
                            <input
                                type="number"
                                min="1"
                                max="31"
                                placeholder="Jour (1-31)"
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold focus:outline-none focus:border-primary/50"
                                value={newRecurring.day_of_month}
                                onChange={(e) => setNewRecurring({ ...newRecurring, day_of_month: e.target.value })}
                            />
                        </div>
                        <input
                            type="text"
                            placeholder={trWeb('web_text.libelle_ex_loyer_boutique_0c1157', 'Libellé (ex. Loyer boutique)')}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm focus:outline-none focus:border-primary/50"
                            value={newRecurring.description}
                            onChange={(e) => setNewRecurring({ ...newRecurring, description: e.target.value })}
                        />
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowRecurringModal(false)}
                                className="rounded-xl border border-white/10 px-4 py-2 text-sm font-bold text-white hover:bg-white/10"
                            >
                                {trWeb('web_text.fermer_5ab4ec', 'Fermer')} </button>
                            <button
                                type="submit"
                                disabled={savingRecurring}
                                className="btn-primary rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-60"
                            >
                                {savingRecurring ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.ajouter_87c57e', 'Ajouter')}
                            </button>
                        </div>
                    </form>
                </div>
            </Modal>
        </div>
    );
}


