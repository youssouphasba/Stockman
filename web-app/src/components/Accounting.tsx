'use client';

import { useFeedback } from './ui/Feedback';
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import FiscalLedgerCard from './FiscalLedgerCard';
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
    type Store,
    type User,
} from '../services/api';
import AccountingReportModal from './AccountingReportModal';
import Modal from './Modal';
import InvoiceModal from './InvoiceModal';
import KpiCard from './analytics/KpiCard';
import { FinanceViewPanel, FinanceViewTabs, FINANCE_VIEW_CHANNEL, paymentMethodLabel, type FinanceView } from './AccountingChannels';
import AnalyticsKpiDetailsModal from './analytics/AnalyticsKpiDetailsModal';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { mergeAccountingOfflineState } from '../services/offlineState';
import { hasModulePermission, getAccessContext } from '../utils/access';

const PERIODS = [
    { label: '7j', value: 7 },
    { label: '30j', value: 30 },
    { label: '90j', value: 90 },
    { label: '1an', value: 365 },
];

const EXPENSE_CATEGORY_KEYS = [
    { value: 'rent', labelKey: 'accounting.cat_rent' },
    { value: 'salary', labelKey: 'accounting.cat_salaries' },
    { value: 'transport', labelKey: 'accounting.cat_transport' },
    { value: 'water', labelKey: 'accounting.cat_utilities' },
    { value: 'merchandise', labelKey: 'accounting.cat_purchases' },
    { value: 'other', labelKey: 'accounting.cat_other' },
];

type MonthlyGroup<T> = {
    key: string;
    label: string;
    shortLabel: string;
    total: number;
    itemCount: number;
    year: number;
    month: number;
    items: T[];
};

type ReviewMode = 'all' | 'month' | 'year';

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

function getPreviousAccountingRange(period: number, startDate?: string, endDate?: string) {
    if (startDate && endDate) {
        const start = new Date(`${startDate}T00:00:00`);
        const end = new Date(`${endDate}T00:00:00`);
        const durationDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
        const previousEnd = new Date(start);
        previousEnd.setDate(previousEnd.getDate() - 1);
        const previousStart = new Date(previousEnd);
        previousStart.setDate(previousStart.getDate() - durationDays + 1);
        return {
            startDate: previousStart.toISOString().slice(0, 10),
            endDate: previousEnd.toISOString().slice(0, 10),
        };
    }

    const previousEnd = new Date();
    previousEnd.setDate(previousEnd.getDate() - period);
    const previousStart = new Date(previousEnd);
    previousStart.setDate(previousStart.getDate() - period + 1);
    return {
        startDate: previousStart.toISOString().slice(0, 10),
        endDate: previousEnd.toISOString().slice(0, 10),
    };
}

function getCurrentAccountingRange(period: number, startDate?: string, endDate?: string): AccountingRange {
    if (startDate && endDate) {
        return { startDate, endDate };
    }

    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - period + 1);
    return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
    };
}

function buildMonthlyGroups<T>(
    items: T[],
    getDate: (item: T) => string | undefined,
    getAmount: (item: T) => number,
    locale: string,
): MonthlyGroup<T>[] {
    const formatter = new Intl.DateTimeFormat(locale || 'fr-FR', { month: 'long', year: 'numeric' });
    const shortFormatter = new Intl.DateTimeFormat(locale || 'fr-FR', { month: 'short' });
    const groups = new Map<string, MonthlyGroup<T>>();
    const makeGroup = (year: number, month: number): MonthlyGroup<T> => {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const monthDate = new Date(year, month - 1, 1);
        const baseLabel = formatter.format(monthDate);
        const label = baseLabel.charAt(0).toUpperCase() + baseLabel.slice(1);
        const baseShortLabel = shortFormatter.format(monthDate).replace('.', '');
        const shortLabel = baseShortLabel.charAt(0).toUpperCase() + baseShortLabel.slice(1);
        return {
            key,
            label,
            shortLabel,
            total: 0,
            itemCount: 0,
            year,
            month,
            items: [],
        };
    };
    const years = new Set<number>([new Date().getFullYear()]);

    items.forEach((item) => {
        const rawDate = getDate(item);
        if (!rawDate) return;

        const parsedDate = new Date(rawDate);
        if (Number.isNaN(parsedDate.getTime())) return;

        const year = parsedDate.getFullYear();
        const month = parsedDate.getMonth() + 1;
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const amount = getAmount(item) || 0;
        years.add(year);
        const current = groups.get(key);

        if (current) {
            current.total += amount;
            current.itemCount += 1;
            current.items.push(item);
            return;
        }

        const nextGroup = makeGroup(year, month);
        nextGroup.total = amount;
        nextGroup.itemCount = 1;
        nextGroup.items = [item];
        groups.set(key, nextGroup);
    });

    const now = new Date();
    Array.from(years).forEach((year) => {
        const maxMonth = year === now.getFullYear() ? now.getMonth() + 1 : 12;
        for (let month = 1; month <= maxMonth; month += 1) {
            const key = `${year}-${String(month).padStart(2, '0')}`;
            if (!groups.has(key)) groups.set(key, makeGroup(year, month));
        }
    });

    return Array.from(groups.values()).sort((a, b) => b.key.localeCompare(a.key));
}

function getAvailableYears<T>(groups: MonthlyGroup<T>[]) {
    return Array.from(new Set(groups.map((group) => group.year))).sort((a, b) => b - a);
}

function getMonthGroupsForYear<T>(groups: MonthlyGroup<T>[], year: number) {
    return groups.filter((group) => group.year === year);
}

export default function Accounting() {
    const { confirm: confirmDialog, notify } = useFeedback();
    // Solde de départ de la caisse : sert à estimer l'argent disponible (finance_report.cash_position).
    const [showOpeningCash, setShowOpeningCash] = useState(false);
    const [openingCashAmount, setOpeningCashAmount] = useState('');
    const [openingCashDate, setOpeningCashDate] = useState('');
    const [savingOpeningCash, setSavingOpeningCash] = useState(false);
    const { t } = useTranslation();
    const { formatDate, formatCurrency } = useDateFormatter();
    const [stats, setStats] = useState<AccountingStats | null>(null);
    const [comparisonStats, setComparisonStats] = useState<AccountingStats | null>(null);
    const [currentComparisonRange, setCurrentComparisonRange] = useState<AccountingRange | null>(null);
    const [previousComparisonRange, setPreviousComparisonRange] = useState<AccountingRange | null>(null);
    const [consolidatedStats, setConsolidatedStats] = useState<ConsolidatedStats | null>(null);
    const [storeList, setStoreList] = useState<Store[]>([]);
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [expenses, setExpenses] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [period, setPeriod] = useState(30);
    const [accountingGoals, setAccountingGoals] = useState<AccountingGoals>({});
    const [goalDraft, setGoalDraft] = useState({ revenue: '', netMargin: '', maxExpenseRatio: '' });
    const [savingGoals, setSavingGoals] = useState(false);

    // Custom date range
    const [useCustomRange, setUseCustomRange] = useState(false);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    // Modals
    const [showExpenseModal, setShowExpenseModal] = useState(false);
    const [showReportModal, setShowReportModal] = useState(false);
    const [selectedInvoice, setSelectedInvoice] = useState<CustomerInvoice | null>(null);

    // Expense form
    const [editingExpense, setEditingExpense] = useState<any>(null);
    const [newExpense, setNewExpense] = useState({ category: 'other', amount: '', description: '' });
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
    // Vue d'ensemble, Boutique physique, E-com ou Trésorerie : fixe le canal des chiffres de ventes.
    const [financeView, setFinanceView] = useState<FinanceView>('overview');
    const salesChannel = FINANCE_VIEW_CHANNEL[financeView];
    const isChannelView = salesChannel !== 'all';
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
    const [cancellingSaleId, setCancellingSaleId] = useState<string | null>(null);
    const [pendingSummary, setPendingSummary] = useState({ pendingInvoices: 0, pendingExpenses: 0, pendingSaleCancellations: 0, pendingTotal: 0 });
    const [expandedExpenseMonths, setExpandedExpenseMonths] = useState<Record<string, boolean>>({});
    const [expandedSalesMonths, setExpandedSalesMonths] = useState<Record<string, boolean>>({});
    const [expenseReviewMode, setExpenseReviewMode] = useState<ReviewMode>('month');
    const [salesReviewMode, setSalesReviewMode] = useState<ReviewMode>('month');
    const [selectedExpenseMonthKey, setSelectedExpenseMonthKey] = useState<string | null>(null);
    const [selectedSalesMonthKey, setSelectedSalesMonthKey] = useState<string | null>(null);
    const [selectedExpenseYear, setSelectedExpenseYear] = useState<number | null>(null);
    const [selectedSalesYear, setSelectedSalesYear] = useState<number | null>(null);
    const [selectedExpenseYearMonthKey, setSelectedExpenseYearMonthKey] = useState<string>('all');
    const [selectedSalesYearMonthKey, setSelectedSalesYearMonthKey] = useState<string>('all');
    const rightPanelRef = useRef<HTMLDivElement>(null);

    // Free invoice creation
    const [showFreeInvoiceModal, setShowFreeInvoiceModal] = useState(false);
    const [freeInvCustomerName, setFreeInvCustomerName] = useState('');
    const [freeInvItems, setFreeInvItems] = useState<{ description: string; quantity: string; unit_price: string; tax_rate: string }[]>([
        { description: '', quantity: '1', unit_price: '', tax_rate: '0' },
    ]);
    const [freeInvDiscount, setFreeInvDiscount] = useState('');
    const [freeInvPaymentTerms, setFreeInvPaymentTerms] = useState('');
    const [freeInvNotes, setFreeInvNotes] = useState('');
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

    const { i18n } = useTranslation();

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
        if (!useCustomRange) loadData();
        else if (startDate && endDate) loadData(startDate, endDate);
    }, [period, useCustomRange, salesChannel]);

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

    const loadData = async (sd: string = '', ed: string = '') => {
        setLoading(true);
        try {
            const currentRange = getCurrentAccountingRange(period, sd, ed);
            const previousRange = getPreviousAccountingRange(period, sd, ed);
            const currentYear = new Date().getFullYear();
            const monthlyStartDate = `${currentYear}-01-01`;
            const monthlyEndDate = new Date().toISOString().slice(0, 10);
            const [statsRes, expensesRes, salesHistoryRes, invoicesRes, comparisonRes, consolidatedRes] = await Promise.allSettled([
                sd || ed
                    ? accountingApi.getStats(undefined, sd, ed, salesChannel)
                    : accountingApi.getStats(period, undefined, undefined, salesChannel),
                expensesApi.list(undefined, monthlyStartDate, monthlyEndDate, 0, 1000),
                accountingApi.getSalesHistory(undefined, monthlyStartDate, monthlyEndDate, 0, 1000),
                sd || ed
                    ? accountingApi.getInvoices(undefined, sd, ed, 0, 30)
                    : accountingApi.getInvoices(period, undefined, undefined, 0, 30),
                accountingApi.getStats(undefined, previousRange.startDate, previousRange.endDate, salesChannel),
                storesApi.getConsolidatedStats(sd || ed
                    ? Math.max(1, Math.round((new Date(ed).getTime() - new Date(sd).getTime()) / 86400000) + 1)
                    : period),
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
            const days = useCustomRange ? Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000) + 1) : period;
            const res = await aiApi.plAnalysis(i18n.language, days);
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
            loadData(startDate, endDate);
        }
    };

    const handleOpenAddExpense = () => {
        setEditingExpense(null);
        const baseline = { category: 'other', amount: '', description: '' };
        setNewExpense(baseline);
        setNewCategoryDraft('');
        setCategorySuggestion(null);
        expenseFormBaselineRef.current = JSON.stringify({ ...baseline, newCategoryDraft: '', editingId: '' });
        setShowExpenseModal(true);
    };

    const handleOpenEditExpense = (exp: any) => {
        setEditingExpense(exp);
        const baseline = { category: exp.category, amount: String(exp.amount), description: exp.description || '' };
        setNewExpense(baseline);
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
            const payload = { ...newExpense, amount: parseFloat(newExpense.amount) };
            if (editingExpense) {
                await expensesApi.update(editingExpense.expense_id, payload);
            } else {
                await expensesApi.create(payload);
            }
            setShowExpenseModal(false);
            loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);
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
            loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);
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
            await loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);
        } catch (err) {
            console.error('Invoice creation error', err);
        } finally {
            setInvoiceBusyId(null);
        }
    };

    const handleScrollToInvoices = () => {
        setRightTab('invoices');
        setTimeout(() => {
            rightPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    };

    const handleOpenFreeInvoice = () => {
        const baselineItems = [{ description: '', quantity: '1', unit_price: '', tax_rate: '0' }];
        setFreeInvCustomerName('');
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

    const freeInvTotal = freeInvItems.reduce((sum, item) => {
        const qty = parseFloat(item.quantity) || 0;
        const price = parseFloat(item.unit_price) || 0;
        const tax = parseFloat(item.tax_rate) || 0;
        const line = qty * price;
        return sum + line + (line * tax / 100);
    }, 0) - (parseFloat(freeInvDiscount) || 0);

    const handleCreateFreeInvoice = async () => {
        const validItems = freeInvItems.filter(i => i.description.trim() && parseFloat(i.unit_price) > 0);
        if (validItems.length === 0) return;
        setFreeInvSaving(true);
        try {
            const invoice = await accountingApi.createFreeInvoice({
                customer_name: freeInvCustomerName.trim() || undefined,
                items: validItems.map(i => ({
                    description: i.description.trim(),
                    quantity: parseFloat(i.quantity) || 1,
                    unit_price: parseFloat(i.unit_price) || 0,
                    tax_rate: parseFloat(i.tax_rate) || 0,
                })),
                discount_amount: parseFloat(freeInvDiscount) || 0,
                payment_terms: freeInvPaymentTerms.trim() || undefined,
                notes: freeInvNotes.trim() || undefined,
            });
            if (!(invoice as any)?.offline_pending) {
                setSelectedInvoice(invoice);
            }
            setShowFreeInvoiceModal(false);
            setRightTab('invoices');
            await loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);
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
            await loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);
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
                useCustomRange ? undefined : period,
                useCustomRange ? startDate : undefined,
                useCustomRange ? endDate : undefined,
            );
            setDetail(response);
        } catch (err) {
            console.error('Accounting KPI detail error', err);
            setDetail({
                title: 'Détail indisponible',
                description: "Impossible de charger le détail de ce KPI.",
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
    const monthlyExpenseGroups = React.useMemo(
        () => buildMonthlyGroups(
            filteredExpenses,
            (expense) => expense.created_at,
            (expense) => Number(expense.amount || 0),
            i18n.language,
        ),
        [filteredExpenses, i18n.language],
    );
    // Historique des ventes limité au canal de la vue choisie.
    const channelSales = React.useMemo(
        () => (isChannelView ? salesHistory.filter((sale) => (sale.source === 'ecommerce' ? 'ecommerce' : 'physical') === salesChannel) : salesHistory),
        [salesHistory, salesChannel, isChannelView],
    );
    const monthlySalesGroups = React.useMemo(
        () => buildMonthlyGroups(
            channelSales,
            (sale) => sale.created_at,
            (sale) => sale.total_amount,
            i18n.language,
        ),
        [channelSales, i18n.language],
    );
    const expenseYears = React.useMemo(() => getAvailableYears(monthlyExpenseGroups), [monthlyExpenseGroups]);
    const salesYears = React.useMemo(() => getAvailableYears(monthlySalesGroups), [monthlySalesGroups]);
    const expenseYearGroups = React.useMemo(
        () => (selectedExpenseYear == null ? [] : getMonthGroupsForYear(monthlyExpenseGroups, selectedExpenseYear)),
        [monthlyExpenseGroups, selectedExpenseYear],
    );
    const salesYearGroups = React.useMemo(
        () => (selectedSalesYear == null ? [] : getMonthGroupsForYear(monthlySalesGroups, selectedSalesYear)),
        [monthlySalesGroups, selectedSalesYear],
    );

    useEffect(() => {
        if (!selectedExpenseMonthKey && monthlyExpenseGroups.length > 0) {
            setSelectedExpenseMonthKey(monthlyExpenseGroups[0].key);
        }
        if (selectedExpenseMonthKey && !monthlyExpenseGroups.some((group) => group.key === selectedExpenseMonthKey)) {
            setSelectedExpenseMonthKey(monthlyExpenseGroups[0]?.key ?? null);
        }
        if (selectedExpenseYear == null && expenseYears.length > 0) {
            setSelectedExpenseYear(expenseYears[0]);
        }
        if (selectedExpenseYear != null && !expenseYears.includes(selectedExpenseYear)) {
            setSelectedExpenseYear(expenseYears[0] ?? null);
        }
    }, [monthlyExpenseGroups, selectedExpenseMonthKey, selectedExpenseYear, expenseYears]);

    useEffect(() => {
        if (!selectedSalesMonthKey && monthlySalesGroups.length > 0) {
            setSelectedSalesMonthKey(monthlySalesGroups[0].key);
        }
        if (selectedSalesMonthKey && !monthlySalesGroups.some((group) => group.key === selectedSalesMonthKey)) {
            setSelectedSalesMonthKey(monthlySalesGroups[0]?.key ?? null);
        }
        if (selectedSalesYear == null && salesYears.length > 0) {
            setSelectedSalesYear(salesYears[0]);
        }
        if (selectedSalesYear != null && !salesYears.includes(selectedSalesYear)) {
            setSelectedSalesYear(salesYears[0] ?? null);
        }
    }, [monthlySalesGroups, selectedSalesMonthKey, selectedSalesYear, salesYears]);

    useEffect(() => {
        if (
            selectedExpenseYearMonthKey !== 'all'
            && !expenseYearGroups.some((group) => group.key === selectedExpenseYearMonthKey)
        ) {
            setSelectedExpenseYearMonthKey('all');
        }
    }, [expenseYearGroups, selectedExpenseYearMonthKey]);

    useEffect(() => {
        if (
            selectedSalesYearMonthKey !== 'all'
            && !salesYearGroups.some((group) => group.key === selectedSalesYearMonthKey)
        ) {
            setSelectedSalesYearMonthKey('all');
        }
    }, [salesYearGroups, selectedSalesYearMonthKey]);

    const visibleExpenseGroups = React.useMemo(() => {
        if (expenseReviewMode === 'month') {
            return monthlyExpenseGroups.filter((group) => group.key === selectedExpenseMonthKey);
        }
        if (expenseReviewMode === 'year') {
            if (selectedExpenseYearMonthKey !== 'all') {
                return expenseYearGroups.filter((group) => group.key === selectedExpenseYearMonthKey);
            }
            return expenseYearGroups;
        }
        return [];
    }, [expenseReviewMode, monthlyExpenseGroups, selectedExpenseMonthKey, expenseYearGroups, selectedExpenseYearMonthKey]);

    const visibleSalesGroups = React.useMemo(() => {
        if (salesReviewMode === 'month') {
            return monthlySalesGroups.filter((group) => group.key === selectedSalesMonthKey);
        }
        if (salesReviewMode === 'year') {
            if (selectedSalesYearMonthKey !== 'all') {
                return salesYearGroups.filter((group) => group.key === selectedSalesYearMonthKey);
            }
            return salesYearGroups;
        }
        return [];
    }, [salesReviewMode, monthlySalesGroups, selectedSalesMonthKey, salesYearGroups, selectedSalesYearMonthKey]);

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
    // Product performance: top 8 by revenue
    const topProducts = stats.product_performance
        .filter((p: any) => p.revenue > 0)
        .sort((a: any, b: any) => b.revenue - a.revenue)
        .slice(0, 8);

    const marginPct = stats.revenue > 0 ? ((stats.gross_profit / stats.revenue) * 100) : 0;
    const reloadAccounting = () => loadData(useCustomRange ? startDate : undefined, useCustomRange ? endDate : undefined);

    const openOpeningCash = () => {
        const position = stats.cash_position;
        setOpeningCashAmount(position ? String(Math.round(position.opening_amount)) : '');
        setOpeningCashDate((position?.opening_date || new Date().toISOString()).slice(0, 10));
        setShowOpeningCash(true);
    };

    const saveOpeningCash = async () => {
        const amount = Number(openingCashAmount.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
        if (!openingCashAmount.trim() || !Number.isFinite(amount) || amount < 0) {
            notify('Montant invalide.', 'error');
            return;
        }
        setSavingOpeningCash(true);
        try {
            await accountingApi.setOpeningCash(amount, openingCashDate || undefined);
            setShowOpeningCash(false);
            await reloadAccounting();
        } catch (err: any) {
            notify(err?.message || "Le solde de départ n'a pas pu être enregistré.", 'error');
        } finally {
            setSavingOpeningCash(false);
        }
    };

    const deleteOpeningCash = async () => {
        const ok = await confirmDialog({
            title: 'Supprimer le solde de départ',
            message: "L'argent disponible ne sera plus estimé tant qu'un nouveau solde de départ n'est pas saisi.",
            confirmLabel: 'Supprimer',
        });
        if (!ok) return;
        try {
            await accountingApi.deleteOpeningCash();
            setShowOpeningCash(false);
            await reloadAccounting();
        } catch (err: any) {
            notify(err?.message || "Le solde de départ n'a pas pu être supprimé.", 'error');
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
            content: t('guide.accounting.filters_content', "Toutes les données s'adaptent à la période sélectionnée."),
            details: [
                { label: t('guide.accounting.filter_periods', "Boutons de période"), description: t('guide.accounting.filter_periods_desc', "7 jours, 30 jours, 90 jours ou 1 an. Cliquez pour changer la période d'analyse."), type: 'filter' },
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
                { label: t('guide.accounting.btn_export', "Exporter XLS / PDF"), description: t('guide.accounting.btn_export_desc', "Exporte les données comptables de la période en tableur ou en rapport PDF pour archivage et contrôle."), type: 'button' },
            ],
        },
        {
            title: t('guide.accounting.expenses_title', "Gestion des dépenses"),
            content: t('guide.accounting.expenses_content', "La colonne gauche liste les dépenses enregistrées par catégorie et les regroupe désormais par mois pour relire rapidement chaque période comptable."),
            details: [
                { label: t('guide.accounting.btn_add_expense', "Ajouter une dépense"), description: t('guide.accounting.btn_add_expense_desc', "Saisissez une dépense avec sa catégorie, son montant, sa date et son contexte pour améliorer la lecture comptable."), type: 'button' },
                { label: t('guide.accounting.expense_tip', "Astuce"), description: t('guide.accounting.expense_tip_desc', "Enregistrez vos dépenses récurrentes chaque mois pour éviter de surestimer artificiellement votre résultat net."), type: 'tip' },
                { label: t('guide.accounting.monthly_reading', "Filtre de période"), description: t('guide.accounting.monthly_reading_desc', "Passez de Voir tout à Mois ou Année pour lire la bonne période. En mode année, vous pouvez aussi choisir directement un mois lié à l'année affichée."), type: 'info' },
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
                { label: t('guide.accounting.tab_invoices', "Onglet Factures"), description: t('guide.accounting.tab_invoices_desc', "Créez et consultez des factures clients, puis téléchargez-les en PDF ou imprimez-les."), type: 'info' },
            ],
        },
        {
            title: "Utilisation de l'IA",
            content: "L'IA en comptabilité sert à vous faire gagner du temps de lecture et de saisie. Elle ne remplace pas la validation métier avant décision ou export.",
            details: [
                { label: 'Rapport mensuel IA', description: "Ce rapport se lance sur clic et produit une lecture rédigée de la période. Il ne se génère pas tout seul.", type: 'button' },
                { label: 'Diagnostic IA', description: "Ce diagnostic donne une lecture courte et actionnable du P&L. Il est distinct du rapport mensuel plus complet.", type: 'button' },
                { label: 'Catégorie suggérée', description: "Dans la modale de dépense, une suggestion peut apparaître sous la description après votre saisie. Elle doit être confirmée manuellement.", type: 'info' },
            ],
        },
    ];

    const renderReviewFilterCard = (
        mode: ReviewMode,
        setMode: (mode: ReviewMode) => void,
        monthGroups: MonthlyGroup<any>[],
        selectedMonthKey: string | null,
        setSelectedMonthKey: (key: string | null) => void,
        years: number[],
        selectedYear: number | null,
        setSelectedYear: (year: number | null) => void,
        selectedYearMonthKey: string,
        setSelectedYearMonthKey: (key: string) => void,
    ) => {
        const currentMonthIndex = monthGroups.findIndex((group) => group.key === selectedMonthKey);
        const monthCanGoOlder = currentMonthIndex >= 0 && currentMonthIndex < monthGroups.length - 1;
        const monthCanGoNewer = currentMonthIndex > 0;
        const currentYearGroups = selectedYear == null ? [] : getMonthGroupsForYear(monthGroups, selectedYear);
        const currentYearIndex = selectedYear == null ? -1 : years.findIndex((year) => year === selectedYear);
        const yearCanGoOlder = currentYearIndex >= 0 && currentYearIndex < years.length - 1;
        const yearCanGoNewer = currentYearIndex > 0;

        return (
            <div className="mb-4 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500">
                    {t('accounting.period_review_title', { defaultValue: 'Lecture par période' })}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                    {(['all', 'month', 'year'] as ReviewMode[]).map((option) => {
                        const isActive = mode === option;
                        const label = option === 'all'
                            ? t('accounting.review_mode_all', { defaultValue: 'Voir tout' })
                            : option === 'month'
                                ? t('accounting.review_mode_month', { defaultValue: 'Mois' })
                                : t('accounting.review_mode_year', { defaultValue: 'Année' });
                        return (
                            <button
                                key={option}
                                type="button"
                                onClick={() => setMode(option)}
                                className={`rounded-full border px-4 py-2 text-xs font-black transition-all ${isActive ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'}`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>

                {mode === 'month' && monthGroups.length > 0 && (
                    <>
                        <div className="mt-4 flex items-center gap-3">
                            <button
                                type="button"
                                disabled={!monthCanGoOlder}
                                onClick={() => {
                                    if (!monthCanGoOlder || currentMonthIndex < 0) return;
                                    setSelectedMonthKey(monthGroups[currentMonthIndex + 1].key);
                                }}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border ${monthCanGoOlder ? 'border-white/10 bg-white/[0.03] text-white' : 'border-white/5 bg-white/[0.02] text-slate-600'}`}
                            >
                                <ChevronLeft />
                            </button>
                            <div className="flex-1 rounded-2xl border border-white/10 bg-slate-950/30 px-4 py-3 text-center text-sm font-black text-white">
                                {monthGroups.find((group) => group.key === selectedMonthKey)?.label || monthGroups[0]?.label}
                            </div>
                            <button
                                type="button"
                                disabled={!monthCanGoNewer}
                                onClick={() => {
                                    if (!monthCanGoNewer || currentMonthIndex <= 0) return;
                                    setSelectedMonthKey(monthGroups[currentMonthIndex - 1].key);
                                }}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border ${monthCanGoNewer ? 'border-white/10 bg-white/[0.03] text-white' : 'border-white/5 bg-white/[0.02] text-slate-600'}`}
                            >
                                <ChevronRight />
                            </button>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {monthGroups.map((group) => {
                                const isActive = group.key === selectedMonthKey;
                                return (
                                    <button
                                        key={group.key}
                                        type="button"
                                        onClick={() => setSelectedMonthKey(group.key)}
                                        className={`rounded-full border px-4 py-2 text-xs font-bold transition-all ${isActive ? 'border-primary bg-primary/12 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'}`}
                                    >
                                        {group.label}
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}

                {mode === 'year' && years.length > 0 && (
                    <>
                        <div className="mt-4 flex items-center gap-3">
                            <button
                                type="button"
                                disabled={!yearCanGoOlder}
                                onClick={() => {
                                    if (!yearCanGoOlder || currentYearIndex < 0) return;
                                    setSelectedYear(years[currentYearIndex + 1]);
                                    setSelectedYearMonthKey('all');
                                }}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border ${yearCanGoOlder ? 'border-white/10 bg-white/[0.03] text-white' : 'border-white/5 bg-white/[0.02] text-slate-600'}`}
                            >
                                <ChevronLeft />
                            </button>
                            <div className="flex-1 rounded-2xl border border-white/10 bg-slate-950/30 px-4 py-3 text-center text-sm font-black text-white">
                                {selectedYear ?? years[0]}
                            </div>
                            <button
                                type="button"
                                disabled={!yearCanGoNewer}
                                onClick={() => {
                                    if (!yearCanGoNewer || currentYearIndex <= 0) return;
                                    setSelectedYear(years[currentYearIndex - 1]);
                                    setSelectedYearMonthKey('all');
                                }}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border ${yearCanGoNewer ? 'border-white/10 bg-white/[0.03] text-white' : 'border-white/5 bg-white/[0.02] text-slate-600'}`}
                            >
                                <ChevronRight />
                            </button>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => setSelectedYearMonthKey('all')}
                                className={`rounded-full border px-4 py-2 text-xs font-bold transition-all ${selectedYearMonthKey === 'all' ? 'border-primary bg-primary/12 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'}`}
                            >
                                {t('accounting.review_mode_all_months', { defaultValue: 'Tous les mois' })}
                            </button>
                            {currentYearGroups.map((group) => {
                                const isActive = selectedYearMonthKey === group.key;
                                return (
                                    <button
                                        key={group.key}
                                        type="button"
                                        onClick={() => setSelectedYearMonthKey(group.key)}
                                        className={`rounded-full border px-4 py-2 text-xs font-bold transition-all ${isActive ? 'border-primary bg-primary/12 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'}`}
                                    >
                                        {group.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        );
    };

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto bg-background custom-scrollbar">
            <ScreenGuide steps={accountingSteps} guideKey="accounting_tour" />
            {/* Header */}
            <header className="flex flex-col md:flex-row md:justify-between md:items-start gap-4 mb-10">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-2">Finance & Comptabilité</h1>
                    <p className="text-slate-400">Analyse P&L, dépenses et performance produits.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {/* Period selector */}
                    {!useCustomRange && (
                        <div className="bg-white/5 p-1 rounded-xl flex gap-1 border border-white/10">
                            {PERIODS.map((p) => (
                                <button
                                    key={p.value}
                                    onClick={() => setPeriod(p.value)}
                                    className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${period === p.value ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-slate-400 hover:text-white'}`}
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Custom date range toggle */}
                    <button
                        onClick={() => { setUseCustomRange(v => !v); }}
                        className={`p-2 rounded-xl border transition-all ${useCustomRange ? 'bg-primary/20 border-primary/40 text-primary' : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'}`}
                        title="Plage de dates personnalisée"
                    >
                        <Calendar size={18} />
                    </button>

                    {useCustomRange && (
                        <div className="flex items-center gap-2">
                            <input
                                type="date"
                                value={startDate}
                                onChange={e => setStartDate(e.target.value)}
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm outline-none focus:border-primary/50"
                            />
                            <span className="text-slate-500 text-sm">à</span>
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
                                OK
                            </button>
                        </div>
                    )}

                    <button
                        onClick={handleGenerateReport}
                        className="bg-purple-500/10 border border-purple-500/30 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-purple-300 hover:text-white hover:bg-purple-500/20 transition-all font-bold"
                    >
                        <BarChart2 size={18} className="text-purple-400" /> Rapport mensuel IA
                    </button>
                    <button
                        onClick={() => setShowReportModal(true)}
                        disabled={!canWriteAccounting}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <FileText size={18} className="text-primary" /> Rapports PDF
                    </button>
                    <button
                        onClick={handleScrollToInvoices}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <Files size={18} className="text-primary" /> Historique factures
                    </button>
                    <button
                        onClick={handleOpenFreeInvoice}
                        disabled={!canWriteAccounting}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <FileText size={18} className="text-emerald-400" /> Nouvelle facture
                    </button>
                    <button
                        onClick={handleOpenAddExpense}
                        disabled={!canWriteAccounting}
                        className="btn-primary rounded-xl px-4 py-2 flex items-center gap-2 text-sm shadow-lg shadow-primary/20"
                    >
                        <Plus size={18} /> Nouvelle dépense
                    </button>
                </div>
            </header>

            <FinanceViewTabs view={financeView} onViewChange={setFinanceView} />

            {/* Monthly Report Modal */}
            {showMonthlyReport && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowMonthlyReport(false)}>
                    <div className="bg-surface-raised rounded-2xl border border-white/10 w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-white/10">
                            <h2 className="text-white font-bold text-lg flex items-center gap-2"><BarChart2 size={20} className="text-purple-400" /> Rapport Mensuel IA</h2>
                            <div className="flex gap-2">
                                {monthlyReport && <button onClick={handleDownloadReport} className="text-xs text-primary hover:underline flex items-center gap-1"><Download size={14} /> Télécharger</button>}
                                <button onClick={() => setShowMonthlyReport(false)} className="text-slate-400 hover:text-white"><X size={20} /></button>
                            </div>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar">
                            {reportLoading ? (
                                <div className="flex items-center justify-center py-10 gap-3">
                                    <div className="w-6 h-6 border-2 border-purple-400/30 border-t-purple-400 rounded-full animate-spin"></div>
                                    <span className="text-slate-400 text-sm">Génération en cours...</span>
                                </div>
                            ) : (
                                <pre className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap font-sans">{monthlyReport}</pre>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <FinanceViewPanel view={financeView} stats={stats} formatCurrency={formatCurrency} />

            {/* KPI Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4 mb-8">
                <KpiCard
                    icon={DollarSign}
                    label="Chiffre d'affaires"
                    value={formatCurrency(stats.revenue || 0)}
                    hint={`${stats.sales_count || 0} ventes consolidées`}
                    onClick={() => handleOpenFinanceDetail('revenue')}
                />
                <KpiCard
                    icon={TrendingUp}
                    label="Marge brute"
                    value={formatCurrency(stats.gross_profit || 0)}
                    hint={`${marginPct.toFixed(1)}% du chiffre`}
                    onClick={() => handleOpenFinanceDetail('gross_profit')}
                />
                {!isChannelView && (
                    <KpiCard
                        label="Charges"
                        icon={Wallet}
                        value={formatCurrency(stats.expenses || 0)}
                        hint={`${formatPercent(stats.expense_ratio ?? 0)} du chiffre`}
                        onClick={() => handleOpenFinanceDetail('expenses')}
                    />
                )}
                {!isChannelView && (
                    <KpiCard
                        label="Résultat net"
                        icon={TrendingDown}
                        value={formatCurrency(stats.net_profit || 0)}
                        hint={`${netMarginPct.toFixed(1)}% de marge nette`}
                        onClick={() => handleOpenFinanceDetail('net_profit')}
                    />
                )}
                <KpiCard
                    label="Panier moyen"
                    icon={ShoppingCart}
                    value={formatCurrency(stats.avg_sale || 0)}
                    hint="Base des tickets de la période"
                    onClick={() => handleOpenFinanceDetail('avg_sale')}
                />
                {!isChannelView && (
                    <KpiCard
                        label="Pertes stock"
                        icon={AlertTriangle}
                        value={formatCurrency(stats.total_losses || 0)}
                        hint={`${formatPercent(stats.loss_ratio ?? 0)} du chiffre`}
                        onClick={() => handleOpenFinanceDetail('total_losses')}
                    />
                )}
                {(stats.tax_collected || 0) > 0 && (
                    <KpiCard
                        icon={Receipt}
                        label="TVA collectée"
                        value={formatCurrency(stats.tax_collected || 0)}
                    hint={`${formatPercent(stats.tax_ratio ?? 0)} du chiffre`}
                        onClick={() => handleOpenFinanceDetail('tax_collected')}
                    />
                )}
            </div>

            {/* Achats de marchandise : argent sorti de la caisse, non déduit du bénéfice (finance_report). */}
            {!isChannelView && ((stats.merchandise_purchases || 0) > 0 || (stats.missing_cost?.lines || 0) > 0) && (
                <div className="mb-6 space-y-2">
                    {(stats.merchandise_purchases || 0) > 0 && (
                        <p className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-slate-200">
                            Achats de marchandise de la période : <strong>{formatCurrency(stats.merchandise_purchases || 0)}</strong>. C'est de l'argent sorti de la caisse, mais il n'est pas déduit du résultat : leur coût est compté dans la marge, au moment où les produits sont vendus.
                        </p>
                    )}
                    {(stats.missing_cost?.lines || 0) > 0 && (
                        <p className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                            {formatCurrency(stats.missing_cost?.revenue || 0)} de ventes concernent des produits sans prix d'achat ({(stats.missing_cost?.products || []).slice(0, 3).join(', ')}) : elles comptent entièrement comme marge, ce qui gonfle le résultat. Renseignez leur prix d'achat dans la fiche produit.
                        </p>
                    )}
                </div>
            )}

            {/* Argent disponible estimé depuis le solde de départ de la boutique. */}
            {!isChannelView && (
                <div className="mb-6 rounded-2xl border border-primary/30 bg-primary/10 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold uppercase tracking-wide text-primary">Argent disponible (estimation)</p>
                            {stats.cash_position ? (
                                <>
                                    <p className="mt-1 text-2xl font-black text-white">{formatCurrency(stats.cash_position.estimate)}</p>
                                    <p className="mt-1 text-xs leading-5 text-slate-400">
                                        Départ : {formatCurrency(stats.cash_position.opening_amount)} le {formatDate(stats.cash_position.opening_date)} · encaissé depuis : {formatCurrency(stats.cash_position.collected)} · dépenses payées : {formatCurrency(stats.cash_position.expenses)} · commandes fournisseurs reçues : {formatCurrency(stats.cash_position.purchases)}
                                    </p>
                                    <p className="text-xs leading-5 text-slate-500">Estimation : elle suppose que toutes les dépenses et les commandes fournisseurs reçues ont été payées.</p>
                                </>
                            ) : (
                                <p className="mt-1 text-sm leading-6 text-slate-300">Indiquez l&apos;argent que vous aviez (caisse, Mobile Money, banque) le jour où vous commencez avec Stockman : l&apos;application estimera ensuite l&apos;argent disponible.</p>
                            )}
                        </div>
                        <button type="button" onClick={openOpeningCash} className="rounded-xl border border-primary/40 px-4 py-2 text-sm font-bold text-primary hover:bg-primary/10">
                            {stats.cash_position ? 'Modifier le solde de départ' : 'Définir le solde de départ'}
                        </button>
                    </div>
                </div>
            )}

            <Modal isOpen={showOpeningCash} onClose={() => setShowOpeningCash(false)} title="Solde de départ" maxWidth="md">
                <div className="space-y-4">
                    <label className="block text-sm font-semibold text-slate-300">
                        Argent disponible ce jour-là (caisse, Mobile Money, banque)
                        <input
                            type="text"
                            inputMode="decimal"
                            value={openingCashAmount}
                            onChange={(event) => setOpeningCashAmount(event.target.value)}
                            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white"
                        />
                    </label>
                    <label className="block text-sm font-semibold text-slate-300">
                        Date
                        <input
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
                                Supprimer le solde de départ
                            </button>
                        )}
                        <button type="button" onClick={() => setShowOpeningCash(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/10">Annuler</button>
                        <button type="button" disabled={savingOpeningCash} onClick={() => void saveOpeningCash()} className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">
                            {savingOpeningCash ? 'Enregistrement…' : 'Enregistrer'}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* Stock value row */}
            {(stats.stock_value > 0 || stats.stock_selling_value > 0) && (
                <div className="grid grid-cols-2 gap-4 mb-8">
                    <button
                        type="button"
                        onClick={() => handleOpenFinanceDetail('stock_value')}
                        className="glass-card p-4 flex items-center gap-4 text-left hover:border-primary/30 transition-all"
                    >
                        <div className="w-10 h-10 rounded-xl bg-violet-500/20 flex items-center justify-center">
                            <Package size={20} className="text-violet-400" />
                        </div>
                        <div>
                            <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">Valeur Stock (Cout)</p>
                            <p className="text-white font-black text-xl">{formatCurrency(stats.stock_value)}</p>
                            <p className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-primary">Voir le détail</p>
                        </div>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleOpenFinanceDetail('stock_selling_value')}
                        className="glass-card p-4 flex items-center gap-4 text-left hover:border-primary/30 transition-all"
                    >
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                            <BarChart2 size={20} className="text-emerald-400" />
                        </div>
                        <div>
                            <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">Valeur Stock (Vente)</p>
                            <p className="text-white font-black text-xl">{formatCurrency(stats.stock_selling_value)}</p>
                            <p className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-primary">Voir le détail</p>
                        </div>
                    </button>
                </div>
            )}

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
                                <span className="block text-xs text-slate-400">Comparaison avec la période précédente, objectifs et vue multi-magasins.</span>
                            </span>
                        </button>
                        <div className="flex flex-wrap items-center gap-2">
                            {[
                                { label: 'CA', value: comparison.revenueDelta },
                                { label: 'Résultat net', value: comparison.netDelta },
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
                                    Export de synthèse
                                </button>
                            )}
                        </div>
                    </div>

                    {showPilotage && (
                        <div className="mt-5">
                            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <Building2 size={18} className="text-primary" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Vue consolidée multi-magasins</p>
                                    </div>
                                    <p className="mt-4 text-2xl font-black text-white">{consolidatedStats?.stores?.length ?? storeList.length}</p>
                                    <p className="mt-1 text-xs text-slate-400">magasins suivis</p>
                                    <p className="mt-4 text-sm font-bold text-primary">{formatCurrency(consolidatedStats?.total_revenue || 0)}</p>
                                    <p className="text-xs text-slate-500">CA consolidé sur {consolidatedStats?.days || period} jours</p>
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <ArrowUpRight size={18} className="text-emerald-300" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Comparaison des périodes</p>
                                    </div>
                                    <div className="mt-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
                                        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Période affichée</p>
                                        <p className="mt-1 text-xs font-bold text-white">{formatRangeLabel(currentComparisonRange)}</p>
                                        <p className="mt-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Comparée à</p>
                                        <p className="mt-1 text-xs font-bold text-white">{formatRangeLabel(previousComparisonRange)}</p>
                                    </div>
                                    <div className="mt-4 space-y-3">
                                        {[
                                            { label: "Chiffre d'affaires", value: comparison.revenueDelta, current: stats?.revenue || 0, previous: comparisonStats?.revenue || 0 },
                                            { label: 'Résultat net', value: comparison.netDelta, current: stats?.net_profit || 0, previous: comparisonStats?.net_profit || 0 },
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
                                                    Actuel : {formatCurrency(item.current)} · précédent : {formatCurrency(item.previous)}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-5">
                                    <div className="flex items-center gap-3">
                                        <Target size={18} className="text-amber-300" />
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Objectifs de pilotage</p>
                                    </div>
                                    <p className="mt-3 text-xs leading-5 text-slate-500">
                                        Ces objectifs ne bloquent aucun flux. Ils servent uniquement à suivre le CA, la marge nette et le poids des charges.
                                    </p>
                                    <div className="mt-4 grid grid-cols-1 gap-2">
                                        <input
                                            value={goalDraft.revenue}
                                            onChange={(event) => setGoalDraft((prev) => ({ ...prev, revenue: event.target.value }))}
                                            type="number"
                                            min="0"
                                            placeholder="Objectif de CA"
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
                                            {savingGoals ? 'Enregistrement...' : 'Enregistrer les objectifs'}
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
                                                <p className="text-xs text-slate-500">{leadingStore.address || 'Adresse non renseignée'}</p>
                                            </div>
                                            <div className="text-left md:text-right">
                                                <p className="text-xl font-black text-primary">{formatCurrency(leadingStore.revenue || 0)}</p>
                                                <p className="text-xs text-slate-500">{leadingStore.orders || 0} ventes, {leadingStore.low_stock_count || 0} stocks bas</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="mt-4 text-sm text-slate-500">Aucune donnée multi-magasins disponible sur cette période.</p>
                                    )}
                                </div>

                                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                                    <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Progression des objectifs</p>
                                    <div className="mt-4 space-y-3">
                                        {[
                                            { label: 'CA cible', value: goalProgress.revenue, suffix: '%' },
                                            { label: 'Marge nette cible', value: goalProgress.netMargin, suffix: '%' },
                                            { label: 'Plafond de charges', value: goalProgress.expenseRatio, suffix: '%' },
                                        ].map((goal) => (
                                            <div key={goal.label}>
                                                <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                                                    <span className="text-slate-400">{goal.label}</span>
                                                    <span className="font-black text-white">{goal.value == null ? 'Non défini' : `${goal.value.toFixed(0)}${goal.suffix}`}</span>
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
                            <p className="text-xs font-bold text-purple-400 uppercase tracking-widest mb-1">Diagnostic IA</p>
                            <p className="text-slate-400 text-sm leading-relaxed">
                                Lecture rapide du P&L sur la période affichée. Rien ne se lance automatiquement et le contenu est plus court qu'un rapport mensuel IA.
                            </p>
                        </div>
                        <button
                            onClick={handleGenerateAnalysis}
                            disabled={aiLoading}
                            className="shrink-0 rounded-xl border border-purple-500/30 bg-purple-500/10 px-4 py-2 text-sm font-bold text-purple-300 transition-all hover:bg-purple-500/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {aiLoading ? 'Analyse en cours...' : aiAnalysis ? 'Relancer le diagnostic IA' : 'Lancer le diagnostic IA'}
                        </button>
                    </div>
                    {aiAnalysis ? (
                        <p className="mt-4 text-slate-300 text-sm leading-relaxed">{aiAnalysis}</p>
                    ) : (
                        <p className="mt-4 text-xs font-medium text-slate-500">
                            Cliquez sur le bouton pour générer un diagnostic IA court à partir des données de la période.
                        </p>
                    )}
                </div>
            </div>

            {stats && (
                <section className="mb-8 rounded-3xl border border-primary/20 bg-primary/5 p-6">
                    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.22em] text-primary">Finance avancée</p>
                            <h2 className="mt-2 text-2xl font-black text-white">Vue rentabilité et pilotage</h2>
                            {stats.scope_label ? (
                                <p className="mt-2 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                    {stats.scope_label}
                                </p>
                            ) : null}
                            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
                                {stats.summary || 'Lecture consolidée du chiffre, des marges, des charges et de la TVA sur la sélection active.'}
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                                {[
                                    { label: 'Marge brute', value: formatPercent(stats.gross_margin_pct ?? 0) },
                                    { label: 'Marge nette', value: formatPercent(stats.net_margin_pct ?? 0) },
                                    { label: 'Poids des charges', value: formatPercent(stats.expense_ratio ?? 0) },
                                    { label: 'Poids des pertes', value: formatPercent(stats.loss_ratio ?? 0) },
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
                            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Postes de charges dominants</p>
                            <div className="mt-4 space-y-3">
                                {stats.top_expense_categories.slice(0, 3).map((expense) => (
                                    <div key={expense.category} className="rounded-2xl border border-white/5 bg-white/5 px-4 py-3">
                                        <div className="flex items-center justify-between gap-3">
                                            <div>
                                                <p className="font-bold text-white">{expense.label}</p>
                                                <p className="text-[11px] uppercase tracking-[0.16em] text-slate-500">{expense.ratio.toFixed(1)}% des charges</p>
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
                        <h3 className="mt-2 text-lg font-black text-white">Comment lire le résultat net</h3>
                        <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-300">
                            Le résultat net correspond au chiffre d&apos;affaires, moins le coût d&apos;achat des produits vendus, moins les charges, moins les pertes de stock enregistrées.
                            La valeur du stock restant n&apos;est pas retirée de ce calcul.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => handleOpenFinanceDetail('net_profit')}
                        className="rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-black text-primary transition-all hover:bg-primary/20"
                    >
                        Ouvrir le détail du résultat net
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left: Chart + Expenses */}
                <div className="lg:col-span-2 flex flex-col gap-6">
                    {/* Evolution Chart */}
                    <div className="glass-card p-6">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-bold text-white flex items-center gap-2">
                                <TrendingUp size={18} className="text-primary" />
                                Evolution Financiere
                                <span className="text-xs text-slate-500 font-normal ml-1">{stats.period_label}</span>
                            </h3>
                            <div className="flex gap-4 text-xs">
                                <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-primary inline-block"></span>Revenus</span>
                                <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>Profit</span>
                            </div>
                        </div>
                        <div className="h-64">
                            {chartData.length > 0 ? (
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
                                <div className="h-full flex items-center justify-center text-slate-600 text-sm">Aucune donnée sur cette période</div>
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
                                                <p className="text-[10px] text-slate-500">{p.qty_sold} unités vendues</p>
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

                    {/* Expense History */}
                    <div className="glass-card p-6">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-bold text-white flex items-center gap-2">
                                <Wallet size={18} className="text-primary" />
                                Historique des Dépenses
                            </h3>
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
                                            Toutes catégories
                                        </button>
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
                        <div className="flex flex-col gap-2">
                            {pendingSummary.pendingTotal > 0 && (
                                <div className="mb-2 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                    {pendingSummary.pendingTotal === 1
                                        ? '1 écriture comptable est en attente de synchronisation.'
                                        : `${pendingSummary.pendingTotal} écritures comptables sont en attente de synchronisation.`}
                                </div>
                            )}
                            {renderReviewFilterCard(
                                expenseReviewMode,
                                setExpenseReviewMode,
                                monthlyExpenseGroups,
                                selectedExpenseMonthKey,
                                setSelectedExpenseMonthKey,
                                expenseYears,
                                selectedExpenseYear,
                                setSelectedExpenseYear,
                                selectedExpenseYearMonthKey,
                                setSelectedExpenseYearMonthKey,
                            )}
                            {expenseReviewMode === 'all' ? (
                                filteredExpenses.length === 0 ? (
                                    <div className="text-center py-10 text-slate-500 font-medium">Aucune dépense sur cette période.</div>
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
                                                        <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-amber-400">En attente de synchronisation</p>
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
                                )
                            ) : (
                                <div className="space-y-3">
                                    {visibleExpenseGroups.map((group) => {
                                        const expanded = !!expandedExpenseMonths[group.key];
                                        const visibleItems = expanded ? group.items : group.items.slice(0, 3);

                                        return (
                                            <div key={group.key} className="rounded-2xl border border-white/8 bg-slate-950/30 p-4">
                                                <button
                                                    type="button"
                                                    onClick={() => setExpandedExpenseMonths((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                                                    className="flex w-full items-start justify-between gap-3 text-left"
                                                >
                                                    <div>
                                                        <p className="text-sm font-black text-white">{group.label}</p>
                                                        <p className="mt-1 text-[11px] font-bold text-slate-400">
                                                            {t('accounting.expense_lines', { count: group.itemCount })} • {formatCurrency(group.total)}
                                                        </p>
                                                    </div>
                                                    <span className="text-xs font-black uppercase tracking-[0.18em] text-primary">
                                                        {expanded
                                                            ? t('common.see_less', { defaultValue: 'Voir moins' })
                                                            : t('accounting.monthly_show_all_entries', { defaultValue: 'Voir tout le mois' })}
                                                    </span>
                                                </button>
                                                <div className="mt-4 space-y-2">
                                                    {visibleItems.map((exp: any) => (
                                                        <div key={exp.expense_id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3">
                                                            <div className="min-w-0">
                                                                <p className="truncate text-sm font-bold text-white">
                                                                    {(() => {
                                                                        const category = EXPENSE_CATEGORY_KEYS.find((item) => item.value === exp.category);
                                                                        return category ? t(category.labelKey) : exp.category;
                                                                    })()}
                                                                </p>
                                                                <p className="mt-1 text-[11px] text-slate-500">
                                                                    {formatDate(exp.created_at)}
                                                                    {exp.description ? ` • ${exp.description}` : ''}
                                                                </p>
                                                            </div>
                                                            <span className="shrink-0 text-sm font-black text-rose-400">-{formatCurrency(exp.amount)}</span>
                                                        </div>
                                                    ))}
                                                    {visibleItems.length === 0 && (
                                                        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3 text-sm font-medium text-slate-500">Aucune dépense ce mois-ci.</div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="glass-card p-6">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-bold text-white flex items-center gap-2">
                                <FileClock size={18} className="text-primary" />
                                Historique des ventes
                            </h3>
                            <span className="text-xs font-black uppercase tracking-[0.18em] text-emerald-400">
                                {channelSales.length} vente(s)
                            </span>
                        </div>
                        {pendingSummary.pendingSaleCancellations > 0 && (
                            <div className="mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                {pendingSummary.pendingSaleCancellations === 1
                                    ? '1 annulation de vente est en attente de synchronisation.'
                                    : `${pendingSummary.pendingSaleCancellations} annulations de vente sont en attente de synchronisation.`}
                            </div>
                        )}
                        <div className="flex flex-col gap-2">
                            {renderReviewFilterCard(
                                salesReviewMode,
                                setSalesReviewMode,
                                monthlySalesGroups,
                                selectedSalesMonthKey,
                                setSelectedSalesMonthKey,
                                salesYears,
                                selectedSalesYear,
                                setSelectedSalesYear,
                                selectedSalesYearMonthKey,
                                setSelectedSalesYearMonthKey,
                            )}
                            {salesReviewMode === 'all' ? (
                                channelSales.length === 0 ? (
                                    <div className="text-center py-10 text-slate-500 font-medium">Aucune vente sur cette période.</div>
                                ) : (
                                    channelSales.map((sale) => (
                                        <div key={sale.sale_id} className="p-4 bg-white/5 rounded-2xl border border-white/5 hover:border-white/10 transition-all">
                                            <div className="flex items-start justify-between gap-4">
                                                <div className="min-w-0">
                                                    <p className="text-white font-bold truncate">{sale.customer_name || 'Client divers'}</p>
                                                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                        {formatDate(sale.created_at)} • {sale.item_count} article(s){sale.source === 'ecommerce' ? ' • E-com' : ''}
                                                    </p>
                                                    <p className="text-xs text-slate-400 mt-2 truncate">
                                                        {sale.items.map((item) => item.product_name).filter(Boolean).join(', ') || 'Vente'}
                                                    </p>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p className="text-white font-black text-lg">{formatCurrency(sale.total_amount)}</p>
                                                    <div className="mt-2 flex flex-col items-end gap-2">
                                                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black">
                                                            {sale.payment_method.replace('_', ' ')}
                                                        </p>
                                                        <span className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-[0.18em] ${getSaleStatusClassName(sale)}`}>
                                                            {getSaleStatusLabel(sale)}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex gap-2 mt-4">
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
                                                        {invoiceBusyId === sale.sale_id ? 'Création...' : 'Créer une facture'}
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
                                )
                            ) : (
                                <div className="space-y-3">
                                    {visibleSalesGroups.map((group) => {
                                        const expanded = !!expandedSalesMonths[group.key];
                                        const visibleItems = expanded ? group.items : group.items.slice(0, 3);

                                        return (
                                            <div key={group.key} className="rounded-2xl border border-white/8 bg-slate-950/30 p-4">
                                                <button
                                                    type="button"
                                                    onClick={() => setExpandedSalesMonths((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                                                    className="flex w-full items-start justify-between gap-3 text-left"
                                                >
                                                    <div>
                                                        <p className="text-sm font-black text-white">{group.label}</p>
                                                        <p className="mt-1 text-[11px] font-bold text-slate-400">
                                                            {t('accounting.sales_count_value', { count: group.itemCount })} • {formatCurrency(group.total)}
                                                        </p>
                                                    </div>
                                                    <span className="text-xs font-black uppercase tracking-[0.18em] text-primary">
                                                        {expanded
                                                            ? t('common.see_less', { defaultValue: 'Voir moins' })
                                                            : t('accounting.monthly_show_all_entries', { defaultValue: 'Voir tout le mois' })}
                                                    </span>
                                                </button>
                                                <div className="mt-4 space-y-2">
                                                    {visibleItems.map((sale) => (
                                                        <div key={sale.sale_id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3">
                                                            <div className="min-w-0">
                                                                <p className="truncate text-sm font-bold text-white">{sale.customer_name || t('accounting.client_diverse')}</p>
                                                                <p className="mt-1 text-[11px] text-slate-500">
                                                                    {formatDate(sale.created_at)} • {t('accounting.articles_short', { count: sale.item_count || sale.items.length })}
                                                                </p>
                                                            </div>
                                                            <span className="shrink-0 text-sm font-black text-emerald-400">{formatCurrency(sale.total_amount)}</span>
                                                        </div>
                                                    ))}
                                                    {visibleItems.length === 0 && (
                                                        <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3 text-sm font-medium text-slate-500">Aucune vente ce mois-ci.</div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {visibleSalesGroups.length === 0 && (
                                        <div className="text-center py-10 text-slate-500 font-medium">Aucune vente sur cette période.</div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Panel: tabs */}
                <div ref={rightPanelRef} className="flex flex-col gap-6">
                    {/* Tab selector */}
                    <div className="glass-card p-1.5 flex gap-1">
                        {([
                            { key: 'profitability', label: 'P&L' },
                            { key: 'payments', label: 'Paiements' },
                            { key: 'losses', label: 'Pertes' },
                            { key: 'products', label: 'Charges' },
                            { key: 'sales', label: 'Ventes' },
                            { key: 'invoices', label: 'Factures' },
                        ] as const).map(tab => (
                            <button key={tab.key} onClick={() => setRightTab(tab.key)}
                                className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${rightTab === tab.key ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}>
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* P&L Tab */}
                    {rightTab === 'profitability' && (
                        <div className="glass-card p-6 flex flex-col items-center">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest self-start mb-6">Rentabilité opérationnelle</h3>
                            {/* Marge brute circular */}
                            <div className="relative w-44 h-44 mb-6">
                                <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#ffffff05" strokeWidth="3" />
                                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#3B82F6" strokeWidth="3"
                                        strokeDasharray={`${Math.max(0, Math.min(marginPct, 100))} ${100 - Math.max(0, Math.min(marginPct, 100))}`} />
                                </svg>
                                <div className="absolute inset-0 flex flex-col items-center justify-center">
                                    <span className="text-3xl font-black text-white">{marginPct.toFixed(0)}%</span>
                                    <span className="text-[9px] text-slate-500 font-black uppercase tracking-widest">Marge brute</span>
                                </div>
                            </div>
                            <div className="w-full space-y-3">
                                {[
                                    { label: 'Chiffre d\'affaires', value: stats.revenue || 0, color: 'bg-emerald-500', pct: 100 },
                                    { label: "Coût d'achat des produits vendus", value: stats.cogs || 0, color: 'bg-blue-500', pct: stats.revenue > 0 ? (stats.cogs / stats.revenue) * 100 : 0 },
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
                                        <span className="text-xs font-black text-primary uppercase tracking-widest">Résultat net</span>
                                        <span className={`text-sm font-black ${(stats.net_profit || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {formatCurrency(stats.net_profit || 0)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Payments Tab */}
                    {rightTab === 'payments' && (
                        <div className="glass-card p-6">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6">Méthodes de paiement</h3>
                            <div className="space-y-4">
                                {Object.keys(stats.payment_breakdown || {}).length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-4">Aucune vente sur cette période.</p>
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
                    )}

                    {/* Losses Tab */}
                    {rightTab === 'losses' && (
                        <div className="glass-card p-6">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                                <TrendingDown size={16} className="text-rose-400" /> Analyse des Pertes
                            </h3>
                            <div className="space-y-3">
                                {Object.keys(stats.loss_breakdown || {}).length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-6">Aucune perte enregistr?e. ??</p>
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
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6">Répartition des charges</h3>
                            <div className="space-y-3">
                                {Object.keys(stats.expenses_breakdown || {}).length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-6">Aucune dépense sur cette période.</p>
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
                    {rightTab === 'sales' && (
                        <div className="glass-card p-6">
                            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                                <FileClock size={16} className="text-primary" /> Historique des ventes
                            </h3>
                            {pendingSummary.pendingSaleCancellations > 0 && (
                                <div className="mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                    {pendingSummary.pendingSaleCancellations === 1
                                        ? '1 annulation de vente est en attente de synchronisation.'
                                        : `${pendingSummary.pendingSaleCancellations} annulations de vente sont en attente de synchronisation.`}
                                </div>
                            )}
                            <div className="space-y-3">
                                {renderReviewFilterCard(
                                    salesReviewMode,
                                    setSalesReviewMode,
                                    monthlySalesGroups,
                                    selectedSalesMonthKey,
                                    setSelectedSalesMonthKey,
                                    salesYears,
                                    selectedSalesYear,
                                    setSelectedSalesYear,
                                    selectedSalesYearMonthKey,
                                    setSelectedSalesYearMonthKey,
                                )}
                                {salesReviewMode === 'all' ? (
                                    channelSales.length === 0 ? (
                                        <p className="text-xs text-slate-500 italic text-center py-6">Aucune vente sur cette periode.</p>
                                    ) : (
                                        channelSales.map((sale) => (
                                            <div key={sale.sale_id} className="p-4 bg-white/5 rounded-2xl border border-white/5">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="text-white font-bold truncate">{sale.customer_name || 'Client divers'}</p>
                                                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                            {formatDate(sale.created_at)} • {sale.item_count} article(s){sale.source === 'ecommerce' ? ' • E-com' : ''}
                                                        </p>
                                                        <p className="text-xs text-slate-400 mt-2 truncate">
                                                            {sale.items.map((item) => item.product_name).filter(Boolean).join(', ') || 'Vente'}
                                                        </p>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <p className="text-white font-black">{formatCurrency(sale.total_amount)}</p>
                                                        <div className="mt-1 flex flex-col items-end gap-2">
                                                            <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black">
                                                                {sale.payment_method.replace('_', ' ')}
                                                            </p>
                                                            <span className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-[0.18em] ${getSaleStatusClassName(sale)}`}>
                                                                {getSaleStatusLabel(sale)}
                                                            </span>
                                                            {(sale as any).offline_pending_invoice || (sale as any).offline_pending_cancellation ? (
                                                                <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-amber-300">
                                                                    En attente
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex gap-2 mt-4">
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
                                                            {invoiceBusyId === sale.sale_id ? 'Creation...' : 'Creer facture'}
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
                                                            defaultValue: 'Annulee le {{date}}',
                                                            date: formatDate(sale.cancelled_at),
                                                        })}
                                                    </p>
                                                ) : null}
                                            </div>
                                        ))
                                    )
                                ) : (
                                    <div className="space-y-3">
                                        {visibleSalesGroups.map((group) => {
                                            const expanded = !!expandedSalesMonths[group.key];
                                            const visibleItems = expanded ? group.items : group.items.slice(0, 3);

                                            return (
                                                <div key={group.key} className="rounded-2xl border border-white/8 bg-slate-950/30 p-4">
                                                    <button
                                                        type="button"
                                                        onClick={() => setExpandedSalesMonths((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                                                        className="flex w-full items-start justify-between gap-3 text-left"
                                                    >
                                                        <div>
                                                            <p className="text-sm font-black text-white">{group.label}</p>
                                                            <p className="mt-1 text-[11px] font-bold text-slate-400">
                                                                {t('accounting.sales_count_value', { count: group.itemCount })} • {formatCurrency(group.total)}
                                                            </p>
                                                        </div>
                                                        <span className="text-xs font-black uppercase tracking-[0.18em] text-primary">
                                                            {expanded
                                                                ? t('common.see_less', { defaultValue: 'Voir moins' })
                                                                : t('accounting.monthly_show_all_entries', { defaultValue: 'Voir tout le mois' })}
                                                        </span>
                                                    </button>
                                                    <div className="mt-4 space-y-2">
                                                        {visibleItems.map((sale) => (
                                                            <div key={sale.sale_id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3">
                                                                <div className="min-w-0">
                                                                    <p className="truncate text-sm font-bold text-white">{sale.customer_name || t('accounting.client_diverse')}</p>
                                                                    <p className="mt-1 text-[11px] text-slate-500">
                                                                        {formatDate(sale.created_at)} • {t('accounting.articles_short', { count: sale.item_count || sale.items.length })}
                                                                    </p>
                                                                </div>
                                                                <span className="shrink-0 text-sm font-black text-emerald-400">{formatCurrency(sale.total_amount)}</span>
                                                            </div>
                                                        ))}
                                                        {visibleItems.length === 0 && (
                                                            <div className="rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3 text-sm font-medium text-slate-500">Aucune vente ce mois-ci.</div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {rightTab === 'invoices' && (
                        <div className="glass-card p-6">
                            <div className="flex items-center justify-between mb-6">
                                <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                    <Files size={16} className="text-primary" /> Historique des factures
                                </h3>
                                <button
                                    onClick={handleOpenFreeInvoice}
                                    className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                                >
                                    <Plus size={14} /> Nouvelle
                                </button>
                            </div>
                            <div className="space-y-3">
                                {pendingSummary.pendingInvoices > 0 && (
                                    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                                        {pendingSummary.pendingInvoices === 1
                                            ? '1 facture est en attente de synchronisation.'
                                            : `${pendingSummary.pendingInvoices} factures sont en attente de synchronisation.`}
                                    </div>
                                )}
                                {invoiceHistory.length === 0 ? (
                                    <p className="text-xs text-slate-500 italic text-center py-6">Aucune facture sur cette periode.</p>
                                ) : (
                                    invoiceHistory.map((invoice) => (
                                        <div key={invoice.invoice_id} className="p-4 bg-white/5 rounded-2xl border border-white/5">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="text-white font-bold truncate">{invoice.invoice_number}</p>
                                                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                        {(invoice.invoice_label || 'Facture').toUpperCase()} ? {formatDate(invoice.issued_at)}
                                                    </p>
                                                    <p className="text-xs text-slate-400 mt-2 truncate">{invoice.customer_name || 'Client divers'}</p>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p className="text-white font-black">{formatCurrency(invoice.total_amount)}</p>
                                                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-black mt-1">
                                                        {(invoice as any).offline_pending ? 'EN ATTENTE' : invoice.status}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex gap-2 mt-4">
                                                <button
                                                    onClick={() => handleOpenInvoice(invoice.invoice_id, invoice)}
                                                    className="flex-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 py-2 rounded-xl text-xs font-bold transition-all"
                                                >
                                                    Ouvrir
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <FiscalLedgerCard formatCurrency={formatCurrency} />

            {/* Modals */}
            <AccountingReportModal isOpen={showReportModal} onClose={() => setShowReportModal(false)} stats={stats} expenses={expenses} period={period} startDate={startDate} endDate={endDate} />
            <InvoiceModal isOpen={!!selectedInvoice} onClose={() => setSelectedInvoice(null)} invoice={selectedInvoice} />

            {/* Free Invoice Creation Modal */}
            {showFreeInvoiceModal && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={requestCloseFreeInvoiceModal}>
                    <div className="bg-surface-raised rounded-2xl border border-white/10 w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-6 border-b border-white/10">
                            <h2 className="text-white font-bold text-lg flex items-center gap-2">
                                <FileText size={20} className="text-emerald-400" /> Nouvelle facture libre
                            </h2>
                            <button onClick={requestCloseFreeInvoiceModal} className="text-slate-400 hover:text-white"><X size={20} /></button>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar space-y-5">
                            {/* Client */}
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Client</label>
                                <input
                                    type="text"
                                    value={freeInvCustomerName}
                                    onChange={e => setFreeInvCustomerName(e.target.value)}
                                    placeholder="Nom du client (optionnel)"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                />
                            </div>

                            {/* Items */}
                            <div>
                                <div className="flex items-center justify-between mb-3">
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Articles</label>
                                    <button onClick={handleAddFreeInvItem} className="text-xs text-primary hover:text-primary/80 font-bold flex items-center gap-1">
                                        <Plus size={14} /> Ajouter une ligne
                                    </button>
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
                                                    <label className="text-[10px] text-slate-500 mb-1 block">Quantité</label>
                                                    <input
                                                        type="number"
                                                        value={item.quantity}
                                                        onChange={e => handleFreeInvItemChange(idx, 'quantity', e.target.value)}
                                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:border-primary focus:outline-none"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] text-slate-500 mb-1 block">Prix unitaire</label>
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
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Remise</label>
                                    <input
                                        type="number"
                                        value={freeInvDiscount}
                                        onChange={e => setFreeInvDiscount(e.target.value)}
                                        placeholder="0"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Conditions de paiement</label>
                                    <input
                                        type="text"
                                        value={freeInvPaymentTerms}
                                        onChange={e => setFreeInvPaymentTerms(e.target.value)}
                                        placeholder="Ex : paiement à 30 jours"
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Notes */}
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Notes</label>
                                <textarea
                                    value={freeInvNotes}
                                    onChange={e => setFreeInvNotes(e.target.value)}
                                    placeholder="Notes ou remarques..."
                                    rows={2}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:border-primary focus:outline-none resize-none"
                                />
                            </div>

                            {/* Total preview */}
                            <div className="flex justify-between items-center bg-primary/10 rounded-xl p-4 border border-primary/20">
                                <span className="text-sm font-bold text-slate-300">Total estimé</span>
                                <span className="text-xl font-black text-primary">{freeInvTotal.toLocaleString('fr-FR')} F</span>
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
                                        <FileText size={18} /> Créer la facture
                                    </>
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
                            <h2 className="text-2xl font-bold text-white">{editingExpense ? 'Modifier la dépense' : 'Nouvelle dépense'}</h2>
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
                                    {EXPENSE_CATEGORY_KEYS.map(cat => (
                                        <option key={cat.value} value={cat.value}>{t(cat.labelKey)}</option>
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
                            <div className="flex flex-col gap-2">
                                <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">Montant</label>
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
                                <label className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">Description</label>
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
                                        <span>Catégorie suggérée : <strong>{categorySuggestion.label}</strong> — Cliquer pour appliquer</span>
                                    </button>
                                )}
                            </div>
                            <div className="flex gap-4 pt-4">
                                <button type="button" onClick={requestCloseExpenseModal}
                                    className="flex-1 px-4 py-4 rounded-xl border border-white/10 text-white font-bold hover:bg-white/5 transition-all">
                                    Annuler
                                </button>
                                <button type="submit" disabled={saving}
                                    className="flex-1 btn-primary py-4 rounded-xl font-black shadow-xl shadow-primary/20 flex items-center justify-center gap-2">
                                    {saving ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : 'Enregistrer'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}


