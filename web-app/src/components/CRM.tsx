'use client';

import { useFeedback } from './ui/Feedback';
import EmptyState from './ui/EmptyState';
import Button from './ui/Button';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFormatter } from '../hooks/useDateFormatter';
import {
    Users,
    UserPlus,
    Search,
    Phone,
    Mail,
    CreditCard,
    MessageSquare,
    ChevronRight,
    MoreVertical,
    Filter,
    Shield,
    ShieldCheck,
    ShieldQuestion,
    ExternalLink,
    AlertCircle,
    History,
    TrendingUp,
    TrendingDown,
    Download,
    Megaphone,
    Settings,
    FileText,
    Zap,
    Cake,
    Calendar,
    ArrowUpDown,
    ShoppingBag,
    X,
    Undo2,
    FileUp
} from 'lucide-react';
import {
    ai as aiApi,
    crmAnalytics as crmAnalyticsApi,
    customers as customersApi,
    promotions as promotionsApi,
    type AnalyticsKpiDetail,
    type CrmAnalyticsOverview,
    type Promotion,
    type User,
} from '../services/api';
import Modal from './Modal';
import LoyaltySettingsModal from './LoyaltySettingsModal';
import CampaignModal from './CampaignModal';
import DataMigrationModal from './DataMigrationModal';
import { exportCRM } from '../utils/ExportService';
import { getAccessContext } from '../utils/access';
import KpiCard from './analytics/KpiCard';
import AnalyticsKpiDetailsModal from './analytics/AnalyticsKpiDetailsModal';
import {
    applyPendingDebtToCustomer,
    buildPendingDebtEntry,
    getPendingDebtEntries,
    mergeCustomersOfflineState,
} from '../services/offlineState';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb, getWebLocale } from '../lib/webText';

type CRMProps = {
    user?: User | null;
};

const CRM_PERIODS = [
    { get label() { return trWeb('web_text.30j_30690e', '30j'); }, value: 30 },
    { get label() { return trWeb('web_text.90j_5a5cda', '90j'); }, value: 90 },
    { label: '1an', value: 365 },
];

const SEGMENT_STYLES: Record<string, string> = {
    amber: 'border-amber-500/20 bg-amber-500/10 text-amber-300',
    emerald: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300',
    blue: 'border-blue-500/20 bg-blue-500/10 text-blue-300',
    violet: 'border-violet-500/20 bg-violet-500/10 text-violet-300',
    rose: 'border-rose-500/20 bg-rose-500/10 text-rose-300',
    slate: 'border-white/10 bg-white/5 text-slate-300',
};

// Tri sur tout le fichier client : le serveur ne trie que page par page.
function sortCustomerRows(list: any[], sortBy: string): any[] {
    const sorted = list.slice();
    if (sortBy === 'total_spent') sorted.sort((a, b) => (b.total_spent || 0) - (a.total_spent || 0));
    else if (sortBy === 'visits') sorted.sort((a, b) => (b.visit_count || 0) - (a.visit_count || 0));
    else if (sortBy === 'last_purchase') sorted.sort((a, b) => String(b.last_purchase_date || '').localeCompare(String(a.last_purchase_date || '')));
    else sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr', { sensitivity: 'base' }));
    return sorted;
}

export default function CRM({ user }: CRMProps) {
    const { confirm: confirmDialog, notify } = useFeedback();
    const { t, i18n } = useTranslation();
    const { formatDate, formatCurrency } = useDateFormatter();
    const access = getAccessContext(user);
    const canManageLoyalty = access.isOrgAdmin;
    const canManagePromotions = access.isOrgAdmin || access.effectivePermissions.crm === 'write';
    const [customers, setCustomers] = useState<any[]>([]);
    const [promotions, setPromotions] = useState<Promotion[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);

    // Modal & Detail State
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
    const [isLoyaltyModalOpen, setIsLoyaltyModalOpen] = useState(false);
    const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
    const [isMigrationModalOpen, setIsMigrationModalOpen] = useState(false);
    const isAccountOwner = !user?.parent_user_id;
    const [isPromotionModalOpen, setIsPromotionModalOpen] = useState(false);
    const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
    const [editingPromotion, setEditingPromotion] = useState<Promotion | null>(null);
    const [detailTab, setDetailTab] = useState<'info' | 'history' | 'purchases' | 'contact'>('info');
    // Vague 7: AI customer summary + message generator
    const [customerSummaryText, setCustomerSummaryText] = useState<string | null>(null);
    const [customerSummaryLoading, setCustomerSummaryLoading] = useState(false);
    const [generatedMessage, setGeneratedMessage] = useState<string | null>(null);
    const [messageLoading, setMessageLoading] = useState(false);
    const [messageType, setMessageType] = useState<string>('promo');
    const [messageCopied, setMessageCopied] = useState(false);
    const [debtHistory, setDebtHistory] = useState<any[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [isEditingCustomerNotes, setIsEditingCustomerNotes] = useState(false);
    const [customerNotesDraft, setCustomerNotesDraft] = useState('');
    const [customerNotesSaving, setCustomerNotesSaving] = useState(false);
    const [customerNoteStatus, setCustomerNoteStatus] = useState<string | null>(null);
    const [customerForm, setCustomerForm] = useState({
        name: '',
        phone: '',
        email: '',
        notes: '',
        category: 'particulier',
        birthday: ''
    });
    const [saving, setSaving] = useState(false);
    const [promotionSaving, setPromotionSaving] = useState(false);
    const [promotionsLoading, setPromotionsLoading] = useState(false);
    const [promotionForm, setPromotionForm] = useState({
        title: '',
        description: '',
        discount_percentage: '',
        points_required: '',
        is_active: true,
    });

    // Debt Management State
    const [isDebtModalOpen, setIsDebtModalOpen] = useState(false);
    const [debtForm, setDebtForm] = useState({ amount: '', type: 'addition', reason: '' });

    // Filter & Sort State
    const [filterCategory, setFilterCategory] = useState<string>('all');
    const [filterTier, setFilterTier] = useState<string>('all');
    const [filterSource, setFilterSource] = useState<'all' | 'physical' | 'ecommerce' | 'mixed'>('all');
    const [sortBy, setSortBy] = useState<string>('name');
    const [isFilterOpen, setIsFilterOpen] = useState(false);

    // Birthdays & Sales
    const [birthdays, setBirthdays] = useState<any[]>([]);
    const [customerSales, setCustomerSales] = useState<any[]>([]);

    // AI Churn Prediction
    const [churnData, setChurnData] = useState<{ at_risk: any[]; total_at_risk: number; summary: string } | null>(null);
    const [showChurn, setShowChurn] = useState(true);
    const [loadingSales, setLoadingSales] = useState(false);
    const [analyticsPeriod, setAnalyticsPeriod] = useState<number>(90);
    const [useCustomRange, setUseCustomRange] = useState(false);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [analyticsOverview, setAnalyticsOverview] = useState<CrmAnalyticsOverview | null>(null);
    const [analyticsLoading, setAnalyticsLoading] = useState(false);
    const [detailOpen, setDetailOpen] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detail, setDetail] = useState<AnalyticsKpiDetail | null>(null);
    const [pendingCrmSummary, setPendingCrmSummary] = useState({ pendingCustomers: 0, pendingDebtChanges: 0, pendingTotal: 0 });

    const CATEGORIES = [
        { id: 'particulier', label: trWeb('web_text.particulier_281680', 'Particulier'), color: 'bg-slate-500/10 text-slate-500' },
        { id: 'revendeur', label: trWeb('web_text.revendeur_6e935c', 'Revendeur'), color: 'bg-blue-500/10 text-blue-500' },
        { id: 'pro', label: 'Professionnel', color: 'bg-indigo-500/10 text-indigo-500' },
        { id: 'elite', label: 'Elite / VIP', color: 'bg-amber-500/10 text-amber-500' },
    ];

    const TIER_CONFIG: Record<string, { color: string; icon: any; label: string }> = {
        bronze: { color: 'text-amber-700', icon: Shield, label: trWeb('web_text.bronze_af3102', 'Bronze') },
        argent: { color: 'text-slate-400', icon: ShieldCheck, label: trWeb('web_text.argent_9423f6', 'Argent') },
        or: { color: 'text-amber-400', icon: ShieldCheck, label: trWeb('web_text.or_e72184', 'Or') },
        platine: { color: 'text-blue-200', icon: ShieldCheck, label: trWeb('web_text.platine_919466', 'Platine') },
    };

    const getTier = (customer: any) => {
        const spent = customer.total_spent || 0;
        if (spent > 1000000) return 'platine';
        if (spent > 500000) return 'or';
        if (spent > 100000) return 'argent';
        return 'bronze';
    };

    useEffect(() => {
        // La liste des clients est chargée par l'effet du tri ci-dessous, qui s'exécute aussi à l'ouverture.
        loadBirthdays();
        loadPromotions();
        // Prédiction de départ (appel IA) : une seule fois par ouverture de l'écran, pas à chaque tri ni actualisation.
        aiApi.churnPrediction(i18n.language).then(res => setChurnData(res)).catch(() => { });
    }, []);

    useEffect(() => {
        loadCustomers();
    }, [sortBy]);

    useEffect(() => {
        const customerId = window.sessionStorage.getItem('stockman_crm_customer_id');
        if (!customerId || customers.length === 0) return;
        const customer = customers.find((item: any) => String(item.customer_id) === customerId);
        if (!customer) return;
        const targetTab = window.sessionStorage.getItem('stockman_crm_customer_tab');
        window.sessionStorage.removeItem('stockman_crm_customer_id');
        window.sessionStorage.removeItem('stockman_crm_customer_tab');
        void handleOpenDetail(customer).then(() => {
            if (targetTab === 'contact') {
                setDetailTab('contact');
            } else if (targetTab === 'purchases') {
                setDetailTab('purchases');
            } else if (targetTab === 'history') {
                setDetailTab('history');
            }
        });
    }, [customers]);

    useEffect(() => {
        if (!useCustomRange) {
            loadAnalytics();
        }
    }, [analyticsPeriod, useCustomRange]);

    const loadCustomers = async () => {
        setLoading(true);
        try {
            // Tout le fichier client, page par page ; le tri se fait ensuite sur l'ensemble.
            const res = await customersApi.listAll(sortBy);
            const merged = mergeCustomersOfflineState(res.items);
            setCustomers(sortCustomerRows(merged.customers, sortBy));
            setPendingCrmSummary(merged.summary);
        } catch (err) {
            console.error("CRM load error", err);
        } finally {
            setLoading(false);
        }
    };

    const loadPromotions = async () => {
        setPromotionsLoading(true);
        try {
            const res = await promotionsApi.list();
            setPromotions(Array.isArray(res) ? res : []);
        } catch (err) {
            console.error('CRM promotions load error', err);
            setPromotions([]);
        } finally {
            setPromotionsLoading(false);
        }
    };

    const loadAnalytics = async () => {
        setAnalyticsLoading(true);
        try {
            const res = await crmAnalyticsApi.getOverview(
                useCustomRange ? undefined : analyticsPeriod,
                useCustomRange ? startDate : undefined,
                useCustomRange ? endDate : undefined,
            );
            setAnalyticsOverview(res);
        } catch (err) {
            console.error("CRM analytics load error", err);
            setAnalyticsOverview(null);
        } finally {
            setAnalyticsLoading(false);
        }
    };

    const loadBirthdays = async () => {
        try {
            const res = await customersApi.getBirthdays(7);
            setBirthdays(Array.isArray(res) ? res : []);
        } catch { /* silent */ }
    };

    const openPromotionModal = (promotion?: Promotion) => {
        if (promotion) {
            setEditingPromotion(promotion);
            setPromotionForm({
                title: promotion.title || '',
                description: promotion.description || '',
                discount_percentage: promotion.discount_percentage?.toString() || '',
                points_required: promotion.points_required?.toString() || '',
                is_active: promotion.is_active ?? true,
            });
        } else {
            setEditingPromotion(null);
            setPromotionForm({
                title: '',
                description: '',
                discount_percentage: '',
                points_required: '',
                is_active: true,
            });
        }
        setIsPromotionModalOpen(true);
    };

    const handleOpenAddModal = () => {
        setCustomerForm({ name: '', phone: '', email: '', notes: '', category: 'particulier', birthday: '' });
        setIsAddModalOpen(true);
    };

    const handleExportExcel = () => exportCRM(filteredCustomers, 'F', 'excel');
    const handleExportPDF = () => exportCRM(filteredCustomers, 'F', 'pdf');

    const handleOpenCrmDetail = async (metric: string) => {
        setDetailOpen(true);
        setDetailLoading(true);
        setDetail(null);
        try {
            const res = await crmAnalyticsApi.getKpiDetails(
                metric,
                useCustomRange ? undefined : analyticsPeriod,
                useCustomRange ? startDate : undefined,
                useCustomRange ? endDate : undefined,
            );
            setDetail(res);
        } catch (err) {
            console.error("CRM KPI detail error", err);
            setDetail(null);
        } finally {
            setDetailLoading(false);
        }
    };

    const handleApplyCustomRange = () => {
        if (!startDate || !endDate) return;
        loadAnalytics();
    };

    const handleSaveCustomer = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!customerForm.name) return;
        setSaving(true);
        try {
            await customersApi.create(customerForm);
            setIsAddModalOpen(false);
            loadCustomers();
            loadAnalytics();
        } catch (err) {
            console.error("Create customer error", err);
        } finally {
            setSaving(false);
        }
    };

    const handleSavePromotion = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!promotionForm.title.trim()) return;
        setPromotionSaving(true);
        try {
            const payload = {
                title: promotionForm.title.trim(),
                description: promotionForm.description.trim(),
                discount_percentage: promotionForm.discount_percentage ? Number(promotionForm.discount_percentage) : undefined,
                points_required: promotionForm.points_required ? Number(promotionForm.points_required) : undefined,
                is_active: promotionForm.is_active,
            };
            if (editingPromotion) {
                await promotionsApi.update(editingPromotion.promotion_id, payload);
            } else {
                await promotionsApi.create(payload);
            }
            setIsPromotionModalOpen(false);
            setEditingPromotion(null);
            await loadPromotions();
        } catch (err) {
            console.error('Save promotion error', err);
        } finally {
            setPromotionSaving(false);
        }
    };

    const handleDeletePromotion = async (promotionId: string) => {
        if (!(await confirmDialog('Supprimer cette promotion ?'))) return;
        try {
            await promotionsApi.delete(promotionId);
            await loadPromotions();
        } catch (err) {
            console.error('Delete promotion error', err);
        }
    };

    const handleTogglePromotion = async (promotion: Promotion) => {
        try {
            await promotionsApi.update(promotion.promotion_id, {
                title: promotion.title,
                description: promotion.description || '',
                discount_percentage: promotion.discount_percentage,
                points_required: promotion.points_required,
                is_active: !promotion.is_active,
            });
            await loadPromotions();
        } catch (err) {
            console.error('Toggle promotion error', err);
        }
    };

    const handleOpenDetail = async (customer: any) => {
        setSelectedCustomer(customer);
        setDetailTab('info');
        setIsDetailModalOpen(true);
        setIsEditingCustomerNotes(false);
        setCustomerNotesDraft(customer.notes || '');
        setCustomerNoteStatus(null);
        setLoadingHistory(true);
        setCustomerSales([]);
        setCustomerSummaryText(null);
        setGeneratedMessage(null);
        setMessageType('promo');
        setMessageCopied(false);
        if (String(customer.customer_id || '').startsWith('offline-customer-')) {
            setDebtHistory([]);
            setLoadingHistory(false);
            return;
        }
        try {
            const [debtsRes, salesRes] = await Promise.all([
                customersApi.getDebts(customer.customer_id),
                customersApi.getSales(customer.customer_id)
            ]);
            const baseHistory = Array.isArray(debtsRes?.items) ? debtsRes.items : (Array.isArray(debtsRes) ? debtsRes : []);
            setDebtHistory([...getPendingDebtEntries(customer.customer_id), ...baseHistory]);
            setCustomerSales(salesRes?.sales || []);
        } catch (err) {
            console.error("Error loading customer detail", err);
            setDebtHistory(getPendingDebtEntries(customer.customer_id));
        } finally {
            setLoadingHistory(false);
        }
    };

    const handleCancelPayment = async (paymentId: string, amount: number) => {
        if (!selectedCustomer) return;
        if (!(await confirmDialog(t('crm.confirm_cancel_payment', { amount: formatCurrency(Math.abs(amount)) })))) return;
        try {
            await customersApi.cancelPayment(selectedCustomer.customer_id, paymentId);
            const [debtsRes] = await Promise.all([customersApi.getDebts(selectedCustomer.customer_id)]);
            const baseHistory = Array.isArray(debtsRes?.items) ? debtsRes.items : (Array.isArray(debtsRes) ? debtsRes : []);
            setDebtHistory(baseHistory);
            await loadCustomers();
            const updated = customers.find((c: any) => c.customer_id === selectedCustomer.customer_id);
            if (updated) setSelectedCustomer(updated);
        } catch {
            notify(t('crm.cancel_payment_error'), 'error');
        }
    };

    const handleWhatsApp = (phone: string) => {
        if (!phone) return;
        const cleanPhone = phone.replace(/\D/g, '');
        window.open(`https://wa.me/${cleanPhone}`, '_blank');
    };

    const handleSaveCustomerNotes = async () => {
        if (!selectedCustomer?.customer_id) return;
        setCustomerNotesSaving(true);
        setCustomerNoteStatus(null);
        try {
            const noteContent = customerNotesDraft.trim();
            const previousNote = String(selectedCustomer.notes || '').trim();
            const updated = await customersApi.saveNotes(selectedCustomer.customer_id, {
                content: noteContent,
            });
            setSelectedCustomer((current: any) => ({ ...current, ...updated, notes: updated.notes || '' }));
            setCustomers((current) => current.map((customer) =>
                customer.customer_id === selectedCustomer.customer_id ? { ...customer, ...updated } : customer
            ));
            setIsEditingCustomerNotes(false);
            setCustomerNoteStatus(
                noteContent && noteContent !== previousNote
                    ? 'Note client enregistrée et ajoutée dans Notes et rappels.'
                    : 'Note client enregistrée.'
            );
        } catch (err) {
            console.error('Save customer notes error', err);
            setCustomerNoteStatus("Impossible d'enregistrer la note client.");
        } finally {
            setCustomerNotesSaving(false);
        }
    };

    if (loading && customers.length === 0) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
            </div>
        );
    }

    const filteredCustomers = (Array.isArray(customers) ? customers : []).filter(c => {
        const matchSearch = (c.name || '').toLowerCase().includes(search.toLowerCase()) || c.phone?.includes(search);
        const matchCategory = filterCategory === 'all' || (c.category || 'particulier') === filterCategory;
        const matchTier = filterTier === 'all' || getTier(c) === filterTier;
        const matchSource = filterSource === 'all' || (c.customer_source || 'physical') === filterSource;
        return matchSearch && matchCategory && matchTier && matchSource;
    });

    const getCustomerSourceMeta = (customer: any) => {
        if (customer?.customer_source === 'ecommerce') {
            return { label: trWeb('web_text.e_com_e38d5e', 'E-com'), style: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-300' };
        }
        if (customer?.customer_source === 'mixed') {
            return { label: trWeb('web_text.mixte_d45e85', 'Mixte'), style: 'border-amber-500/20 bg-amber-500/10 text-amber-300' };
        }
        return { label: trWeb('web_text.physique_393bc0', 'Physique'), style: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300' };
    };

    const debtHistoryWithBalance = (() => {
        let runningBalance = Number(selectedCustomer?.current_debt || 0);
        return (Array.isArray(debtHistory) ? debtHistory : []).map((entry) => {
            const amount = Number(entry.amount || 0);
            const isDebtIncrease = entry.type === 'credit_sale' || (entry.type === 'payment' && amount < 0);
            const row = {
                ...entry,
                isDebtIncrease,
                balance_after: runningBalance,
            };
            runningBalance = isDebtIncrease ? runningBalance - Math.abs(amount) : runningBalance + Math.abs(amount);
            return row;
        });
    })();

    const crmSteps: GuideStep[] = [
        {
            title: t('guide.crm.role_title', "Rôle du CRM"),
            content: t('guide.crm.role_content', "Le CRM centralise vos clients, leur historique d'achats, leurs points de fidélité, leurs dettes et vos actions marketing. Tout client créé ici est disponible au POS lors d'une vente."),
        },
        {
            title: t('guide.crm.clients_title', "Onglet Clients"),
            content: t('guide.crm.clients_content', "Liste de tous vos clients avec filtres et actions."),
            details: [
                { label: t('guide.crm.btn_new', "Bouton + Nouveau Client"), description: t('guide.crm.btn_new_desc', "Crée une fiche client : nom, téléphone, email, catégorie (particulier, professionnel, VIP), date d'anniversaire."), type: 'button' as const },
                { label: t('guide.crm.search', "Barre de recherche"), description: t('guide.crm.search_desc', "Recherche par nom, téléphone ou email."), type: 'filter' as const },
                { label: t('guide.crm.filter_category', "Filtre catégorie"), description: t('guide.crm.filter_category_desc', "Particulier, professionnel, VIP, etc."), type: 'filter' as const },
                { label: t('guide.crm.filter_tier', "Filtre niveau"), description: t('guide.crm.filter_tier_desc', "Gold, Silver, Bronze, Standard — basé sur les points de fidélité."), type: 'filter' as const },
                { label: t('guide.crm.card_client', "Carte client"), description: t('guide.crm.card_client_desc', "Affiche nom, points, niveau, indicateur de dette. Cliquez pour ouvrir la fiche complète."), type: 'card' as const },
                { label: t('guide.crm.btn_whatsapp', "Icône WhatsApp"), description: t('guide.crm.btn_whatsapp_desc', "Ouvre WhatsApp avec le numéro du client pré-rempli."), type: 'button' as const },
            ],
        },
        {
            title: t('guide.crm.detail_title', "Fiche client"),
            content: t('guide.crm.detail_content', "Ouvrez une fiche client pour accéder à l'historique complet et gérer la relation."),
            details: [
                { label: t('guide.crm.tab_info', "Onglet Info"), description: t('guide.crm.tab_info_desc', "Coordonnées, catégorie, points accumulés, solde de dette, niveau de fidélité."), type: 'info' as const },
                { label: t('guide.crm.tab_history', "Onglet Historique"), description: t('guide.crm.tab_history_desc', "Toutes les transactions et paiements du client classés par date."), type: 'info' as const },
                { label: t('guide.crm.tab_purchases', "Onglet Achats"), description: t('guide.crm.tab_purchases_desc', "Liste des ventes associées à ce client avec montant et articles."), type: 'info' as const },
                { label: t('guide.crm.btn_debt', "Gérer la dette"), description: t('guide.crm.btn_debt_desc', "Ajoutez ou enregistrez un remboursement de dette. Le solde se met à jour en temps réel."), type: 'button' as const },
            ],
        },
        {
            title: t('guide.crm.segments_title', "Onglet Segments"),
            content: t('guide.crm.segments_content', "L'IA segmente automatiquement vos clients en groupes selon leur comportement d'achat : VIP, fidèles, inactifs, à risque de churn. Utilisez ces segments pour cibler vos actions marketing."),
        },
        {
            title: t('guide.crm.promos_title', "Onglet Promotions"),
            content: t('guide.crm.promos_content', "Créez et gérez vos offres promotionnelles."),
            details: [
                { label: t('guide.crm.btn_new_promo', "Créer une promotion"), description: t('guide.crm.btn_new_promo_desc', "Définissez le nom, le type de remise (%), les produits concernés, la période de validité et les clients éligibles."), type: 'button' as const },
                { label: t('guide.crm.promo_toggle', "Activer / désactiver"), description: t('guide.crm.promo_toggle_desc', "Activez ou mettez en pause une promotion sans la supprimer."), type: 'button' as const },
            ],
        },
        {
            title: t('guide.crm.birthdays_title', "Onglet Anniversaires"),
            content: t('guide.crm.birthdays_content', "Liste des clients dont l'anniversaire approche. Envoyez un message WhatsApp personnalisé directement depuis cet onglet pour renforcer la relation client."),
        },
        {
            title: t('guide.crm.campaigns_title', "Onglet Campagnes"),
            content: t('guide.crm.campaigns_content', "Créez des campagnes de communication ciblées. Chaque campagne peut être envoyée via WhatsApp à un segment ou à l'ensemble de vos clients."),
        },
        {
            title: trWeb('web_text.utilisation_de_l_ia_e1b549', 'Utilisation de l\'IA'),
            content: trWeb('web_text.l_ia_sur_le_crm_sert_9b2190', 'L\'IA sur le CRM sert à mieux comprendre un client puis à préparer une prise de contact plus pertinente. Elle s\'utilise depuis la fiche client.'),
            details: [
                { label: trWeb('web_text.resume_ia_cf9e30', 'Résumé IA'), description: trWeb('web_text.le_resume_apparait_dans_l_onglet_63413c', 'Le résumé apparaît dans l\'onglet Infos d\'une fiche client après clic sur Analyser.'), type: 'card' as const },
                { label: 'Message IA', description: trWeb('web_text.le_message_est_genere_sur_clic_72597a', 'Le message est généré sur clic selon le type choisi : promotion, réactivation, rappel de dette ou anniversaire.'), type: 'button' as const },
                { label: 'Validation humaine', description: trWeb('web_text.le_texte_genere_est_une_base_4cd167', 'Le texte généré est une base de travail. Relisez-le toujours avant envoi, surtout pour une dette ou une relance sensible.'), type: 'tip' as const },
            ],
        },
    ];

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto custom-scrollbar">
            <ScreenGuide steps={crmSteps} guideKey="crm_tour" />
            <header className="flex flex-wrap justify-between items-start gap-4 mb-10">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-2">{t('crm.title') || 'Gestion Clients (CRM)'}</h1>
                    <p className="text-slate-400">{t('crm.subtitle')}</p>
                </div>
                {pendingCrmSummary.pendingTotal > 0 && (
                    <div className="max-w-2xl rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200">
                        <div className="flex flex-wrap items-center gap-2">
                            <AlertCircle size={14} />
                            <span>
                                {pendingCrmSummary.pendingCustomers} {trWeb('web_text.client_s_et_f7920b', 'client(s) et')} {pendingCrmSummary.pendingDebtChanges} {trWeb('web_text.operation_s_de_dette_sont_encore_d38a98', 'opération(s) de dette sont encore en attente de synchronisation.')} </span>
                        </div>
                    </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                    {isAccountOwner && (
                        <button
                            onClick={() => setIsMigrationModalOpen(true)}
                            className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                        >
                            <FileUp size={18} className="text-primary" /> Reprendre clients &amp; dettes
                        </button>
                    )}
                    <button
                        onClick={() => setIsCampaignModalOpen(true)}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <Megaphone size={20} className="text-primary" /> Campagne
                    </button>
                    {canManageLoyalty && (<button
                        onClick={() => setIsLoyaltyModalOpen(true)}
                        className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-2 text-sm text-slate-300 hover:text-white hover:bg-white/10 transition-all font-bold"
                    >
                        <Settings size={20} className="text-primary" /> {trWeb('web_text.fidelite_7bd24f', 'Fidélité')} </button>)}
                    <div className="h-10 w-[1px] bg-white/10 mx-1"></div>
                    <div className="flex bg-white/5 border border-white/10 rounded-xl overflow-hidden">
                        <button
                            onClick={handleExportExcel}
                            className="px-4 py-3 hover:bg-white/5 text-emerald-400 hover:text-emerald-300 transition-all border-r border-white/10"
                            title="Exporter Excel (.xlsx)"
                        >
                            <Download size={18} />
                        </button>
                        <button
                            onClick={handleExportPDF}
                            className="px-4 py-3 hover:bg-white/5 text-red-400 hover:text-red-300 transition-all"
                            title={trWeb('web_text.exporter_pdf_9a2c39', 'Exporter PDF')}
                        >
                            <FileText size={18} />
                        </button>
                    </div>
                    <button
                        onClick={handleOpenAddModal}
                        className="btn-primary rounded-xl px-5 py-3 flex items-center gap-2 shadow-lg shadow-primary/20 transition-all hover:scale-105"
                    >
                        <UserPlus size={20} /> {t('crm.add_customer') || trWeb('web_text.nouveau_client_b397e5', 'Nouveau Client')}
                    </button>
                </div>
            </header>

            <div className="mb-8 glass-card p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-[0.22em] text-primary">{trWeb('web_text.promotions_086e09', 'Promotions')}</p>
                        <h2 className="mt-2 text-2xl font-black text-white">{trWeb('web_text.offres_de_fidelisation_54c4e5', 'Offres de fidélisation')}</h2>
                        <p className="mt-2 max-w-3xl text-sm text-slate-400">
                            {trWeb('web_text.prepare_les_avantages_visibles_dans_le_8b2dc9', 'Prépare les avantages visibles dans le CRM pour animer les campagnes, récompenser la fidélité et cadrer les offres en boutique.')} </p>
                    </div>
                    {canManagePromotions && (
                        <Button variant="primary" size="md"
                            type="button"
                            onClick={() => openPromotionModal()}
                            className="text-sm"
                        >
                            {trWeb('web_text.nouvelle_promotion_32d111', 'Nouvelle promotion')} </Button>
                    )}
                </div>
                {promotionsLoading ? (
                    <div className="flex items-center justify-center py-12">
                        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
                    </div>
                ) : promotions.length === 0 ? (
                    <EmptyState
                        className="mt-6"
                        icon={Megaphone}
                        title={trWeb('web_text.aucune_promotion_active_8ed78e', 'Aucune promotion active')}
                        message="Crée une offre pour préparer tes campagnes et tes récompenses de fidélité."
                    />
                ) : (
                    <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {promotions.map((promotion) => (
                            <div key={promotion.promotion_id} className={`rounded-3xl border p-5 transition-all ${promotion.is_active ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-white/10 bg-white/[0.03]'}`}>
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3 className="text-lg font-black text-white">{promotion.title}</h3>
                                            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${promotion.is_active ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300' : 'border-slate-500/20 bg-slate-500/10 text-slate-300'}`}>
                                                {promotion.is_active ? trWeb('web_text.active_a733b8', 'Active') : 'Inactive'}
                                            </span>
                                        </div>
                                        <p className="mt-2 text-sm leading-relaxed text-slate-400">{promotion.description || trWeb('web_text.sans_description_99561c', 'Sans description.')}</p>
                                    </div>
                                </div>
                                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.remise_ce12d9', 'Remise')}</p>
                                        <p className="mt-1 text-lg font-black text-white">
                                            {promotion.discount_percentage ? `${promotion.discount_percentage}%` : '—'}
                                        </p>
                                    </div>
                                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                                        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.points_4b2a6a', 'Points')}</p>
                                        <p className="mt-1 text-lg font-black text-white">
                                            {promotion.points_required ?? '—'}
                                        </p>
                                    </div>
                                </div>
                                <div className="mt-4 flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => handleTogglePromotion(promotion)}
                                        disabled={!canManagePromotions}
                                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-black uppercase tracking-[0.18em] text-slate-300 transition-all hover:border-primary/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {promotion.is_active ? trWeb('web_text.desactiver_d28397', 'Désactiver') : trWeb('web_text.activer_b96fa7', 'Activer')}
                                    </button>
                                    <Button variant="soft" size="sm"
                                        type="button"
                                        onClick={() => openPromotionModal(promotion)}
                                        disabled={!canManagePromotions}
                                        className="border border-primary/20 text-xs uppercase tracking-[0.18em]"
                                    >
                                        {trWeb('web_text.modifier_f260e7', 'Modifier')} </Button>
                                    <button
                                        type="button"
                                        onClick={() => handleDeletePromotion(promotion.promotion_id)}
                                        disabled={!canManagePromotions}
                                        className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-black uppercase tracking-[0.18em] text-rose-300 transition-all hover:bg-rose-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {trWeb('web_text.supprimer_1acfc1', 'Supprimer')} </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Birthday banner */}
            {birthdays.length > 0 && (
                <div className="mb-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center gap-4">
                    <Cake size={20} className="text-amber-400 shrink-0" />
                    <div className="flex-1">
                        <span className="text-amber-400 font-bold text-sm">
                            {birthdays.length === 1
                                ? trWeb('web_text.anniversaire_dans_7_jours_a01eae', '🎂 Anniversaire dans 7 jours : {{v0}}', { v0: (birthdays[0].name) })
                                : trWeb('web_text.anniversaires_a_venir_ef91b0', '🎂 {{v0}} anniversaires à venir : {{v1}}{{v2}}', { v0: (birthdays.length), v1: (birthdays.filter(Boolean).slice(0, 3).map((b: any) => b.name || '—').join(', ')), v2: (birthdays.length > 3 ? '…' : '') })
                            }
                        </span>
                    </div>
                    <button
                        onClick={() => {
                            setIsCampaignModalOpen(true);
                        }}
                        className="text-xs font-black text-amber-400 border border-amber-500/30 px-3 py-1.5 rounded-xl hover:bg-amber-500/20 transition-all shrink-0"
                    >
                        {trWeb('web_text.envoyer_v_ux_949360', 'Envoyer vœux')} </button>
                </div>
            )}

            {/* AI Churn Prediction Banner */}
            {churnData && showChurn && churnData.total_at_risk > 0 && (
                <div className="mb-6 p-4 bg-violet-500/10 border border-violet-500/30 rounded-2xl">
                    <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3 flex-1">
                            <Zap size={20} className="text-violet-400 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <p className="text-violet-300 font-bold text-sm mb-1">
                                    IA — {churnData.total_at_risk} {trWeb('web_text.clients_a_risque_de_churn_6be3c3', 'clients à risque de churn')} </p>
                                <p className="text-slate-300 text-sm leading-relaxed">{churnData.summary}</p>
                                {churnData.at_risk.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {churnData.at_risk.slice(0, 5).map((c: any) => (
                                            <span key={c.customer_id} className="text-xs bg-violet-500/20 text-violet-300 px-2 py-0.5 rounded-lg font-medium">
                                                {c.name}
                                            </span>
                                        ))}
                                        {churnData.at_risk.length > 5 && (
                                            <span className="text-xs text-slate-500">+{churnData.at_risk.length - 5} autres</span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                        <button onClick={() => setShowChurn(false)} className="text-slate-500 hover:text-slate-300 transition-colors shrink-0">
                            <X size={16} />
                        </button>
                    </div>
                </div>
            )}

            <div className="mb-8 grid gap-5 xl:grid-cols-[1.2fr,0.8fr]">
                <div className="glass-card p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-primary">CRM Analytics</p>
                            <h2 className="mt-2 text-2xl font-black text-white">Vue d'ensemble client</h2>
                            <p className="mt-2 max-w-3xl text-sm text-slate-400">
                                {analyticsOverview?.summary || trWeb('web_text.suivez_l_activation_la_retention_les_f3b184', 'Suivez l\'activation, la retention, les dettes et les clients a relancer sur le compte.')}
                            </p>
                            <p className="mt-3 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                {useCustomRange && startDate && endDate
                                    ? trWeb('web_text.periode_personnalisee_du_au_8a3d91', 'Periode personnalisee du {{v0}} au {{v1}}', { v0: (formatDate(startDate)), v1: (formatDate(endDate)) })
                                    : trWeb('web_text.donnees_mutualisees_a_l_echelle_du_486f4a', 'Donnees mutualisees a l\'echelle du compte • {{v0}} jours', { v0: (analyticsPeriod) })}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {!useCustomRange && CRM_PERIODS.map((period) => (
                                <button
                                    key={period.value}
                                    type="button"
                                    onClick={() => setAnalyticsPeriod(period.value)}
                                    className={`rounded-full border px-3 py-2 text-xs font-black uppercase tracking-[0.18em] transition-all ${analyticsPeriod === period.value
                                        ? 'border-primary bg-primary text-white'
                                        : 'border-white/10 bg-white/5 text-slate-400 hover:border-primary/30 hover:text-white'
                                        }`}
                                >
                                    {period.label}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => setUseCustomRange((value) => !value)}
                                className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-black uppercase tracking-[0.18em] transition-all ${useCustomRange
                                    ? 'border-primary/40 bg-primary/15 text-primary'
                                    : 'border-white/10 bg-white/5 text-slate-400 hover:border-primary/30 hover:text-white'
                                    }`}
                            >
                                <Calendar size={14} />
                                {trWeb('web_text.dates_842b7b', 'Dates')} </button>
                            {useCustomRange ? (
                                <div className="flex flex-wrap items-center gap-2">
                                    <input
                                        type="date"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none transition-all focus:border-primary/40"
                                    />
                                    <span className="text-sm text-slate-500">→</span>
                                    <input
                                        type="date"
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none transition-all focus:border-primary/40"
                                    />
                                    <Button variant="primary" size="sm"
                                        type="button"
                                        onClick={handleApplyCustomRange}
                                        disabled={!startDate || !endDate}
                                        className="text-xs uppercase tracking-[0.18em]"
                                    >
                                        {trWeb('web_text.appliquer_a4d661', 'Appliquer')} </Button>
                                </div>
                            ) : null}
                        </div>
                    </div>

                    {analyticsLoading && !analyticsOverview ? (
                        <div className="flex items-center justify-center py-16">
                            <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
                        </div>
                    ) : (
                        <div className="mt-6 grid gap-3 md:grid-cols-2">
                            {(analyticsOverview?.recommendations?.length
                                ? analyticsOverview.recommendations
                                : [
                                    trWeb('web_text.identifiez_les_clients_qui_n_ont_88903e', 'Identifiez les clients qui n\'ont pas achete recemment pour lancer une relance ciblee.'),
                                    trWeb('web_text.surveillez_les_anniversaires_les_dettes_ouvertes_4ceaeb', 'Surveillez les anniversaires, les dettes ouvertes et les clients a risque pour prioriser les actions commerciales.'),
                                ]
                            ).map((recommendation, index) => (
                                <div
                                    key={`${recommendation}-${index}`}
                                    className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-4"
                                >
                                    <p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                        Recommandation {index + 1}
                                    </p>
                                    <p className="mt-2 text-sm leading-relaxed text-slate-200">{recommendation}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="glass-card p-6">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-primary">Segments</p>
                            <h3 className="mt-2 text-xl font-black text-white">Clientele a cibler</h3>
                        </div>
                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-slate-400">
                            {analyticsOverview?.segments?.length || 0} groupes
                        </span>
                    </div>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                        {(analyticsOverview?.segments || []).map((segment) => {
                            const metricBySegment: Record<string, string> = {
                                vip: 'vip_customers',
                                loyal: 'loyal_customers',
                                occasional: 'occasional_customers',
                                new: 'new_customers',
                                at_risk: 'at_risk_customers',
                                inactive: 'inactive_customers',
                            };
                            const metric = metricBySegment[segment.id];
                            return (
                                <button
                                    key={segment.id}
                                    type="button"
                                    onClick={() => metric && handleOpenCrmDetail(metric)}
                                    className={`rounded-2xl border px-4 py-4 text-left transition hover:border-primary/30 hover:bg-white/[0.06] ${SEGMENT_STYLES[segment.accent] || SEGMENT_STYLES.slate}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-black uppercase tracking-[0.18em]">{segment.label}</p>
                                            <p className="mt-2 text-sm leading-relaxed text-slate-100">{segment.description}</p>
                                        </div>
                                        <span className="rounded-full border border-current/15 px-2.5 py-1 text-sm font-black">
                                            {segment.count}
                                        </span>
                                    </div>
                                    {segment.examples.length > 0 ? (
                                        <p className="mt-3 text-xs text-slate-200/90">
                                            Exemples : {segment.examples.join(', ')}
                                        </p>
                                    ) : (
                                        <span className="mt-3 inline-flex rounded-full border border-current/30 bg-white/80 px-3 py-1 text-[11px] font-black uppercase tracking-[0.16em] shadow-sm">
                                            {trWeb('web_text.voir_le_detail_c6565c', 'Voir le détail')} </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 mb-8">
                <KpiCard
                    icon={Users}
                    label="Base clients"
                    value={(analyticsOverview?.kpis.total_customers || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.tous_les_clients_du_compte_db48a9', 'Tous les clients du compte')}
                    onClick={() => handleOpenCrmDetail('total_customers')}
                />
                <KpiCard
                    icon={TrendingUp}
                    label={trWeb('web_text.clients_actifs_c6ec33', 'Clients actifs')}
                    value={(analyticsOverview?.kpis.active_customers || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.clients_actifs_sur_jours_6202da', 'Clients actifs sur {{v0}} jours', { v0: (analyticsPeriod) })}
                    onClick={() => handleOpenCrmDetail('active_customers')}
                />
                <KpiCard
                    icon={UserPlus}
                    label={trWeb('web_text.nouveaux_clients_d19aa7', 'Nouveaux clients')}
                    value={(analyticsOverview?.kpis.new_customers || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.crees_sur_jours_cf0642', 'Crees sur {{v0}} jours', { v0: (analyticsPeriod) })}
                    onClick={() => handleOpenCrmDetail('new_customers')}
                />
                <KpiCard
                    icon={AlertCircle}
                    label="Clients inactifs"
                    value={(analyticsOverview?.kpis.inactive_customers || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.sans_achat_recent_4a312d', 'Sans achat recent')}
                    onClick={() => handleOpenCrmDetail('inactive_customers')}
                />
                <KpiCard
                    icon={ShoppingBag}
                    label={trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen')}
                    value={formatCurrency(analyticsOverview?.kpis.average_basket || 0)}
                    hint={trWeb('web_text.panier_moyen_sur_jours_eae5cb', 'Panier moyen sur {{v0}} jours', { v0: (analyticsPeriod) })}
                    onClick={() => handleOpenCrmDetail('average_basket')}
                />
                <KpiCard
                    icon={TrendingUp}
                    label={trWeb('web_text.taux_de_reachat_0f9063', 'Taux de reachat')}
                    value={`${(analyticsOverview?.kpis.repeat_rate || 0).toFixed(1)}%`}
                    hint={trWeb('web_text.clients_avec_2_achats_ou_plus_5ea950', 'Clients avec 2 achats ou plus')}
                    onClick={() => handleOpenCrmDetail('repeat_rate')}
                />
                <KpiCard
                    icon={CreditCard}
                    label="Encours clients"
                    value={formatCurrency(analyticsOverview?.kpis.debt_balance || 0)}
                    hint={trWeb('web_text.clients_en_dette_d94818', '{{v0}} clients en dette', { v0: ((analyticsOverview?.kpis.debt_customers || 0).toLocaleString(getWebLocale())) })}
                    onClick={() => handleOpenCrmDetail('debt_balance')}
                />
                <KpiCard
                    icon={Zap}
                    label="Clients a risque"
                    value={(analyticsOverview?.kpis.at_risk_customers || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.clients_a_relancer_en_priorite_41989b', 'Clients a relancer en priorite')}
                    onClick={() => handleOpenCrmDetail('at_risk_customers')}
                />
                <KpiCard
                    icon={Cake}
                    label={trWeb('web_text.anniversaires_feb0df', 'Anniversaires')}
                    value={(analyticsOverview?.kpis.birthdays_soon || 0).toLocaleString(getWebLocale())}
                    hint={trWeb('web_text.dans_les_7_prochains_jours_923e17', 'Dans les 7 prochains jours')}
                    onClick={() => handleOpenCrmDetail('birthdays_soon')}
                />
                <KpiCard
                    icon={ShieldCheck}
                    label={trWeb('web_text.clients_vip_d5532a', 'Clients VIP')}
                    value={(analyticsOverview?.kpis.vip_customers || 0).toLocaleString(getWebLocale())}
                    hint="Clients a forte valeur"
                    onClick={() => handleOpenCrmDetail('vip_customers')}
                />
            </div>

            {/* Tier & Sort chips */}
            <div className="flex flex-wrap gap-2 mb-4">
                {/* Tier filter */}
                {[
                    { key: 'all', label: trWeb('web_text.tous_b97ae3', 'Tous') },
                    { key: 'bronze', label: '🥉 Bronze' },
                    { key: 'argent', label: '🥈 Argent' },
                    { key: 'or', label: '🥇 Or' },
                    { key: 'platine', label: '💎 Platine' },
                ].map(t => (
                    <button key={t.key} onClick={() => setFilterTier(t.key)}
                        className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-all ${filterTier === t.key ? 'bg-primary text-white border-primary' : 'bg-white/5 text-slate-400 border-white/10 hover:text-white hover:border-primary/40'}`}>
                        {t.label}
                    </button>
                ))}
                <div className="h-6 w-px bg-white/10 mx-1 self-center" />
                {[
                    { key: 'all', label: trWeb('web_text.tous_b97ae3', 'Tous') },
                    { key: 'physical', label: trWeb('web_text.physiques_5fbc29', 'Physiques') },
                    { key: 'ecommerce', label: trWeb('web_text.e_com_e38d5e', 'E-com') },
                    { key: 'mixed', label: trWeb('web_text.mixtes_58b42a', 'Mixtes') },
                ].map(source => (
                    <button
                        key={source.key}
                        onClick={() => setFilterSource(source.key as any)}
                        className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-all ${filterSource === source.key ? 'bg-primary text-white border-primary' : 'bg-white/5 text-slate-400 border-white/10 hover:text-white hover:border-primary/40'}`}
                    >
                        {source.label}
                    </button>
                ))}
                <div className="h-6 w-px bg-white/10 mx-1 self-center" />
                {/* Sort */}
                {[
                    { key: 'name', label: 'A→Z' },
                    { key: 'total_spent', label: trWeb('web_text.plus_depense_8c62be', 'Plus dépensé') },
                    { key: 'visits', label: trWeb('web_text.plus_visites_535580', 'Plus visités') },
                    { key: 'last_purchase', label: trWeb('web_text.recents_8f9183', 'Récents') },
                ].map(s => (
                    <button key={s.key} onClick={() => setSortBy(s.key)}
                        className={`flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-full border transition-all ${sortBy === s.key ? 'bg-white/20 text-white border-white/30' : 'bg-white/5 text-slate-500 border-white/10 hover:text-slate-300'}`}>
                        <ArrowUpDown size={10} /> {s.label}
                    </button>
                ))}
            </div>

            {/* Search and Filters */}
            <div className="flex flex-col md:flex-row gap-4 mb-6">
                <div className="flex-1 relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input
                        type="text"
                        placeholder={t('crm.search_placeholder') || trWeb('web_text.rechercher_un_client_378807', 'Rechercher un client...')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-white/5 border border-white/10 rounded-xl py-3 pl-12 pr-4 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                    />
                </div>
                <div className="flex gap-2 relative">
                    <button
                        onClick={() => setIsFilterOpen(prev => !prev)}
                        className={`p-3 rounded-xl border transition-all flex items-center gap-2 ${filterCategory !== 'all'
                            ? 'bg-primary/10 border-primary/30 text-primary'
                            : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                            }`}
                    >
                        <Filter size={20} />
                        <span className="hidden md:inline">{t('common.filter') || trWeb('web_text.filtrer_a7a02e', 'Filtrer')}</span>
                    </button>
                    {isFilterOpen && (
                        <div className="absolute top-full left-0 mt-2 w-48 bg-surface-raised border border-white/10 rounded-2xl shadow-2xl z-50 p-2 animate-in fade-in slide-in-from-top-2">
                            <button
                                onClick={() => { setFilterCategory('all'); setIsFilterOpen(false); }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-sm font-bold transition-all ${filterCategory === 'all' ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                            >
                                {trWeb('web_text.tous_les_clients_56f509', 'Tous les clients')} </button>
                            {CATEGORIES.map(cat => (
                                <button
                                    key={cat.id}
                                    onClick={() => { setFilterCategory(cat.id); setIsFilterOpen(false); }}
                                    className={`w-full text-left px-3 py-2 rounded-xl text-sm font-bold transition-all ${filterCategory === cat.id ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                                >
                                    {cat.label}
                                </button>
                            ))}
                        </div>
                    )}
                    <button
                        onClick={() => {
                            if (selectedCustomer) {
                                setDetailTab('history');
                                setIsDetailModalOpen(true);
                            }
                        }}
                        title={trWeb('web_text.historique_selectionnez_d_abord_un_client_93b68e', 'Historique (sélectionnez d\'abord un client)')}
                        className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all"
                    >
                        <History size={20} />
                    </button>
                </div>
            </div>

            {/* Client List */}
            <div className="glass-card overflow-hidden">
                {filteredCustomers.length === 0 ? (
                    <div className="p-20 text-center text-slate-500 flex flex-col items-center gap-4">
                        <Users size={48} className="opacity-20" />
                        <p>{t('crm.no_customers_found')}</p>
                        {isAccountOwner && (
                            <button
                                onClick={() => setIsMigrationModalOpen(true)}
                                className="inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-bold text-primary hover:bg-primary/20"
                            >
                                <FileUp size={16} /> Reprendre clients &amp; dettes
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-white/5 text-slate-500 uppercase text-[10px] tracking-widest bg-white/5">
                                    <th className="px-6 py-4 font-semibold">{trWeb('web_text.client_1bdd79', 'Client')}</th>
                                    <th className="px-6 py-4 font-semibold">Rang</th>
                                    <th className="px-6 py-4 font-semibold text-right">Panier moy.</th>
                                    <th className="px-6 py-4 font-semibold">{trWeb('web_text.derniere_visite_0ecc5b', 'Dernière visite')}</th>
                                    <th className="px-6 py-4 font-semibold text-right">Encours</th>
                                    <th className="px-6 py-4"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                                {filteredCustomers.map((c) => {
                                    const tier = getTier(c);
                                    const tc = TIER_CONFIG[tier];
                                    const TierIcon = tc.icon;
                                    const sourceMeta = getCustomerSourceMeta(c);

                                    return (
                                        <tr key={c.customer_id} className="hover:bg-white/5 transition-colors group">
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold border-2 border-primary/10">
                                                        {(c.name || '?').charAt(0)}
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-white font-bold flex items-center gap-2">
                                                            {c.name}
                                                            <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] ${sourceMeta.style}`}>
                                                                {sourceMeta.label}
                                                            </span>
                                                            {c.offline_pending && (
                                                                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-amber-300">
                                                                    {trWeb('web_text.hors_ligne_2b3e7d', 'Hors ligne')} </span>
                                                            )}
                                                        </span>
                                                        <span className="text-xs text-slate-500">{c.phone || t('crm.no_phone')}</span>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className={`flex items-center gap-2 ${tc.color} font-bold text-xs uppercase tracking-tighter`}>
                                                    <TierIcon size={14} />
                                                    {tc.label}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <span className="text-white font-bold text-sm">{formatCurrency(c.average_basket || 0)}</span>
                                                <p className="text-[10px] text-slate-500">{c.visit_count || 0} visites</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                {c.last_purchase_date ? (
                                                    <span className="text-xs text-slate-400">{formatDate(c.last_purchase_date)}</span>
                                                ) : (
                                                    <span className="text-xs text-slate-600 italic">{trWeb('web_text.jamais_f405e1', 'Jamais')}</span>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <span className={`font-bold ${(c.current_debt || 0) > 0 ? 'text-rose-500' : 'text-slate-400'}`}>
                                                    {formatCurrency(c.current_debt || 0)}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <button
                                                    onClick={() => handleOpenDetail(c)}
                                                    className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-all"
                                                >
                                                    <ChevronRight size={18} />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Add Customer Modal */}
            <Modal
                isOpen={isAddModalOpen}
                onClose={() => setIsAddModalOpen(false)}
                title={t('crm.add_customer') || trWeb('web_text.ajouter_un_client_a7cc8b', 'Ajouter un Client')}
            >
                <form onSubmit={handleSaveCustomer} className="space-y-4">
                    <div className="space-y-4">
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{t('common.name') || trWeb('web_text.nom_7ff203', 'Nom')}</label>
                            <input
                                required
                                type="text"
                                placeholder="Jean Dupont"
                                value={customerForm.name}
                                onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{t('common.phone')}</label>
                            <input
                                type="tel"
                                placeholder="+225 ..."
                                value={customerForm.phone}
                                onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{t('common.email')}</label>
                            <input
                                type="email"
                                placeholder="client@email.com"
                                value={customerForm.email}
                                onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.categorie_6b3830', 'Catégorie')}</label>
                            <select
                                value={customerForm.category}
                                onChange={(e) => setCustomerForm({ ...customerForm, category: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium appearance-none"
                            >
                                {CATEGORIES.map(cat => (
                                    <option key={cat.id} value={cat.id} className="bg-background">{cat.label}</option>
                                ))}
                            </select>
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.date_de_naissance_optionnel_38ffaa', 'Date de Naissance (Optionnel)')}</label>
                            <input
                                type="date"
                                value={customerForm.birthday}
                                onChange={(e) => setCustomerForm({ ...customerForm, birthday: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                            />
                        </div>
                    </div>
                    <div className="flex gap-4 pt-6 mt-6 border-t border-white/10">
                        <button
                            type="button"
                            onClick={() => setIsAddModalOpen(false)}
                            className="flex-1 px-4 py-2 text-slate-400 hover:text-white transition-colors font-bold"
                        >
                            {t('common.cancel') || trWeb('web_text.annuler_49ba32', 'Annuler')}
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="flex-1 btn-primary py-2 rounded-lg font-bold shadow-lg shadow-primary/20 disabled:opacity-50"
                        >
                            {saving ? '...' : (t('common.save') || trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer'))}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Customer Detail Modal */}
            <Modal
                isOpen={isDetailModalOpen}
                onClose={() => setIsDetailModalOpen(false)}
                title={selectedCustomer?.name || ''}
                maxWidth="xl"
            >
                {selectedCustomer && (
                    <div className="space-y-6">
                        {/* Profile Header & Tabs */}
                        <div className="flex flex-col items-center gap-6 border-b border-white/10 pb-6">
                            <div className="flex flex-col items-center gap-3 text-center">
                                <div className="w-20 h-20 rounded-full bg-primary/20 flex items-center justify-center text-3xl font-bold text-primary border-4 border-primary/10">
                                    {(selectedCustomer?.name || '?').charAt(0)}
                                </div>
                                <div>
                                    <div className="flex gap-2 justify-center mt-1">
                                        <div className={`flex items-center gap-2 ${TIER_CONFIG[getTier(selectedCustomer)].color} font-bold text-[10px] uppercase tracking-widest`}>
                                            {React.createElement(TIER_CONFIG[getTier(selectedCustomer)].icon, { size: 14 })}
                                            {TIER_CONFIG[getTier(selectedCustomer)].label}
                                        </div>
                                        {selectedCustomer.category && selectedCustomer.category !== 'particulier' && (
                                            <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase ${CATEGORIES.find(cat => cat.id === selectedCustomer.category)?.color || 'bg-white/10 text-slate-400'}`}>
                                                {CATEGORIES.find(cat => cat.id === selectedCustomer.category)?.label}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="flex p-1 bg-white/5 rounded-xl border border-white/5">
                                <button
                                    onClick={() => setDetailTab('info')}
                                    className={`px-5 py-2 rounded-lg text-xs font-bold transition-all ${detailTab === 'info' ? 'bg-primary text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}
                                >
                                    {trWeb('web_text.infos_df9161', 'Infos')} </button>
                                <button
                                    onClick={() => setDetailTab('history')}
                                    className={`px-5 py-2 rounded-lg text-xs font-bold transition-all ${detailTab === 'history' ? 'bg-primary text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}
                                >
                                    {trWeb('web_text.dettes_3f0da6', 'Dettes')} </button>
                                <button
                                    onClick={() => setDetailTab('purchases')}
                                    className={`px-5 py-2 rounded-lg text-xs font-bold transition-all ${detailTab === 'purchases' ? 'bg-primary text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}
                                >
                                    Achats ({customerSales.length})
                                </button>
                            </div>
                        </div>

                        {detailTab === 'info' ? (
                            <div className="animate-in fade-in duration-300 space-y-8">
                                {/* Contact Quick Actions */}
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <button
                                        onClick={() => handleWhatsApp(selectedCustomer.phone)}
                                        className="flex flex-col items-center gap-2 p-4 glass-card hover:bg-emerald-500/10 hover:border-emerald-500/30 transition-all text-emerald-400 border border-emerald-500/10"
                                    >
                                        <MessageSquare size={20} />
                                        <span className="text-[10px] font-bold uppercase">{trWeb('web_text.whatsapp_b336fc', 'WhatsApp')}</span>
                                    </button>
                                    <button
                                        onClick={() => selectedCustomer.phone && window.open(`tel:${selectedCustomer.phone}`, '_self')}
                                        disabled={!selectedCustomer.phone}
                                        className="flex flex-col items-center gap-2 p-4 glass-card hover:bg-blue-500/10 hover:border-blue-500/30 transition-all text-blue-400 border border-blue-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Phone size={20} />
                                        <span className="text-[10px] font-bold uppercase">{trWeb('web_text.appeler_de49ee', 'Appeler')}</span>
                                    </button>
                                    <button
                                        onClick={() => selectedCustomer.email && window.open(`mailto:${selectedCustomer.email}`, '_blank')}
                                        disabled={!selectedCustomer.email}
                                        className="flex flex-col items-center gap-2 p-4 glass-card hover:bg-purple-500/10 hover:border-purple-500/30 transition-all text-purple-400 border border-purple-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Mail size={20} />
                                        <span className="text-[10px] font-bold uppercase">{trWeb('web_text.email_84add5', 'Email')}</span>
                                    </button>
                                    <div className="flex flex-col items-center gap-2 p-4 glass-card bg-primary/5 border-primary/20 text-primary">
                                        <Zap size={20} />
                                        <div className="flex flex-col items-center">
                                            <span className="text-sm font-black">{selectedCustomer.loyalty_points || 0}</span>
                                            <span className="text-[9px] font-bold uppercase tracking-tighter">{trWeb('web_text.points_4b2a6a', 'Points')}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Stats & Category */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    <div className="p-5 bg-white/5 border border-white/5 rounded-3xl space-y-1">
                                        <p className="text-[10px] font-black text-slate-500 uppercase">{trWeb('web_text.categorie_6b3830', 'Catégorie')}</p>
                                        <div className="flex items-center gap-2 text-white font-bold">
                                            <Shield size={16} className="text-primary" />
                                            {selectedCustomer.category || trWeb('web_text.particulier_281680', 'Particulier')}
                                        </div>
                                    </div>
                                    <div className="p-5 bg-white/5 border border-white/5 rounded-3xl space-y-1">
                                        <p className="text-[10px] font-black text-slate-500 uppercase">{trWeb('web_text.total_depense_c75183', 'Total Dépensé')}</p>
                                        <p className="text-xl font-black text-white">{formatCurrency(selectedCustomer.total_spent || 0)}</p>
                                    </div>
                                    <div className="p-5 bg-rose-500/5 border border-rose-500/20 rounded-3xl space-y-1">
                                        <p className="text-[10px] font-black text-rose-500/50 uppercase">Dette Actuelle</p>
                                        <p className="text-xl font-black text-rose-500 flex items-center gap-2">
                                            <span>{formatCurrency(selectedCustomer.current_debt || 0)}</span>
                                            {selectedCustomer.offline_pending_debt && (
                                                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-amber-300">
                                                    {trWeb('web_text.en_attente_523115', 'En attente')} </span>
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {/* AI Customer Summary */}
                                <div className="p-5 bg-violet-500/5 border border-violet-500/20 rounded-3xl space-y-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-[10px] font-black text-violet-400 uppercase tracking-widest flex items-center gap-1.5">
                                            <Zap size={12} className="text-violet-400" />
                                            {trWeb('web_text.resume_ia_cf9e30', 'Résumé IA')} </p>
                                        <button
                                            onClick={async () => {
                                                setCustomerSummaryLoading(true);
                                                setCustomerSummaryText(null);
                                                try {
                                                    const res = await aiApi.customerSummary(selectedCustomer.customer_id, i18n.language);
                                                    setCustomerSummaryText(res?.summary || null);
                                                } catch {
                                                    setCustomerSummaryText(null);
                                                } finally {
                                                    setCustomerSummaryLoading(false);
                                                }
                                            }}
                                            disabled={customerSummaryLoading}
                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 text-[10px] font-black uppercase tracking-wider transition-all disabled:opacity-50"
                                        >
                                            {customerSummaryLoading ? (
                                                <div className="w-3 h-3 border border-violet-400/40 border-t-violet-400 rounded-full animate-spin" />
                                            ) : (
                                                <Zap size={11} />
                                            )}
                                            Analyser
                                        </button>
                                    </div>
                                    {customerSummaryLoading && (
                                        <p className="text-xs text-slate-500 italic">{trWeb('web_text.generation_en_cours_46fb6b', 'Génération en cours…')}</p>
                                    )}
                                    {customerSummaryText && (
                                        <p className="text-sm text-slate-300 leading-relaxed">{customerSummaryText}</p>
                                    )}
                                    {!customerSummaryLoading && !customerSummaryText && (
                                        <p className="text-xs text-slate-600 italic">{trWeb('web_text.cliquez_sur_analyser_pour_generer_un_115821', 'Cliquez sur Analyser pour générer un résumé IA de ce client.')}</p>
                                    )}
                                </div>

                                {/* AI Message Generator */}
                                <div className="p-5 bg-emerald-500/5 border border-emerald-500/20 rounded-3xl space-y-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-[10px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                                            <MessageSquare size={12} className="text-emerald-400" />
                                            Message IA
                                        </p>
                                        <div className="flex items-center gap-2">
                                            <select
                                                value={messageType}
                                                onChange={e => { setMessageType(e.target.value); setGeneratedMessage(null); }}
                                                className="text-[10px] font-bold bg-white/10 border border-white/10 text-slate-300 rounded-lg px-2 py-1 outline-none"
                                            >
                                                <option value="promo">Promotion</option>
                                                <option value="reengagement">{trWeb('web_text.reactivation_4f0934', 'Réactivation')}</option>
                                                <option value="debt_reminder">Rappel dette</option>
                                                <option value="birthday">{trWeb('web_text.anniversaire_04f35e', 'Anniversaire')}</option>
                                            </select>
                                            <button
                                                onClick={async () => {
                                                    setMessageLoading(true);
                                                    setGeneratedMessage(null);
                                                    setMessageCopied(false);
                                                    try {
                                                        const res = await aiApi.generateCustomerMessage(selectedCustomer.customer_id, messageType, i18n.language);
                                                        setGeneratedMessage(res?.message || null);
                                                    } catch {
                                                        setGeneratedMessage(null);
                                                    } finally {
                                                        setMessageLoading(false);
                                                    }
                                                }}
                                                disabled={messageLoading}
                                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-black uppercase tracking-wider transition-all disabled:opacity-50"
                                            >
                                                {messageLoading ? (
                                                    <div className="w-3 h-3 border border-emerald-400/40 border-t-emerald-400 rounded-full animate-spin" />
                                                ) : (
                                                    <Zap size={11} />
                                                )}
                                                {trWeb('web_text.generer_bd221c', 'Générer')} </button>
                                        </div>
                                    </div>
                                    {messageLoading && (
                                        <p className="text-xs text-slate-500 italic">{trWeb('web_text.redaction_en_cours_a6e30a', 'Rédaction en cours…')}</p>
                                    )}
                                    {generatedMessage && (
                                        <div className="space-y-2">
                                            <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{generatedMessage}</p>
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => { navigator.clipboard.writeText(generatedMessage); setMessageCopied(true); setTimeout(() => setMessageCopied(false), 2000); }}
                                                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 text-[10px] font-bold transition-all"
                                                >
                                                    {messageCopied ? trWeb('web_text.copie_b420e8', '✓ Copié') : trWeb('web_text.copier_cdd28e', 'Copier')}
                                                </button>
                                                <button
                                                    onClick={() => selectedCustomer.phone && window.open(`https://wa.me/${selectedCustomer.phone.replace(/\D/g, '')}?text=${encodeURIComponent(generatedMessage)}`, '_blank')}
                                                    disabled={!selectedCustomer.phone}
                                                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-[10px] font-bold transition-all disabled:opacity-40"
                                                >
                                                    {trWeb('web_text.whatsapp_b336fc', 'WhatsApp')} </button>
                                            </div>
                                        </div>
                                    )}
                                    {!messageLoading && !generatedMessage && (
                                        <p className="text-xs text-slate-600 italic">{trWeb('web_text.choisissez_un_type_et_cliquez_sur_d1cb21', 'Choisissez un type et cliquez sur Générer.')}</p>
                                    )}
                                </div>
                            </div>
                        ) : detailTab === 'history' ? (
                            <div className="animate-in fade-in duration-300 space-y-4">
                                <div className="flex justify-between items-center mb-2">
                                    <h4 className="text-sm font-black text-white uppercase tracking-widest px-1 border-l-4 border-primary">{trWeb('web_text.dernieres_operations_d8f063', 'Dernières Opérations')}</h4>
                                    <span className="text-[10px] bg-primary/20 text-primary px-2 py-0.5 rounded font-bold">{debtHistory.length} {trWeb('web_text.operations_09865a', 'opérations')}</span>
                                </div>

                                {loadingHistory ? (
                                    <div className="py-10 flex justify-center">
                                        <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin"></div>
                                    </div>
                                ) : debtHistory.length === 0 ? (
                                    <EmptyState icon={History} title={trWeb('web_text.aucun_historique_trouve_42ab2c', 'Aucun historique trouvé')} />
                                ) : (
                                    <div className="space-y-3 max-h-[400px] overflow-y-auto custom-scrollbar pr-2">
                                        {debtHistoryWithBalance.map((rawDebt, idx) => {
                                            const debt = {
                                                ...rawDebt,
                                                is_payment: !rawDebt.isDebtIncrease,
                                                description: rawDebt.details || (rawDebt.isDebtIncrease ? trWeb('web_text.achat_a_credit_aaa7a4', 'Achat à crédit') : 'Remboursement'),
                                                remaining: rawDebt.balance_after,
                                                amount: Math.abs(rawDebt.amount || 0),
                                            };
                                            return (
                                            <div key={idx} className="bg-white/5 border border-white/5 p-4 rounded-2xl flex justify-between items-center group hover:bg-white/10 transition-all">
                                                <div className="flex items-center gap-4">
                                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${debt.isDebtIncrease ? 'bg-rose-500/10 text-rose-500' : 'bg-emerald-500/10 text-emerald-500'}`}>
                                                        {debt.isDebtIncrease ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-bold text-white">{debt.description || (debt.is_payment ? 'Remboursement' : trWeb('web_text.achat_a_credit_aaa7a4', 'Achat à crédit'))}</p>
                                                        <p className="text-[10px] text-slate-500 font-medium">{formatDate(debt.date)} • {debt.reference || '-'}{debt.pending ? ' • Hors ligne' : ''}</p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <div className="text-right">
                                                        <p className={`text-sm font-black ${debt.is_payment ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                            {debt.is_payment ? '-' : '+'}{formatCurrency(debt.amount || 0)}
                                                        </p>
                                                        <p className="text-[9px] text-slate-600 font-bold uppercase">Solde: {formatCurrency(debt.remaining || 0)}</p>
                                                    </div>
                                                    {rawDebt.type === 'payment' && rawDebt.payment_id && (
                                                        <button
                                                            onClick={() => handleCancelPayment(rawDebt.payment_id, rawDebt.amount)}
                                                            className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400"
                                                            title={t('crm.cancel_payment')}
                                                        >
                                                            <Undo2 size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        ) : null}

                        {/* Purchases tab */}
                        {detailTab === 'purchases' && (
                            <div className="animate-in fade-in duration-300 space-y-3">
                                <div className="flex justify-between items-center mb-2">
                                    <h4 className="text-sm font-black text-white uppercase tracking-widest px-1 border-l-4 border-emerald-500">{trWeb('web_text.historique_des_achats_047614', 'Historique des Achats')}</h4>
                                    <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded font-bold">{customerSales.length} transactions</span>
                                </div>
                                {loadingHistory ? (
                                    <div className="py-10 flex justify-center">
                                        <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                                    </div>
                                ) : customerSales.length === 0 ? (
                                    <EmptyState icon={ShoppingBag} title={trWeb('web_text.aucun_achat_enregistre_c5b0d3', 'Aucun achat enregistré')} />
                                ) : (
                                    <div className="space-y-2 max-h-[400px] overflow-y-auto custom-scrollbar pr-2">
                                        {customerSales.map((sale: any, idx: number) => (
                                            <div key={idx} className="bg-white/5 border border-white/5 p-4 rounded-2xl hover:bg-white/10 transition-all">
                                                <div className="flex items-start justify-between gap-4">
                                                    <div className="flex items-center gap-3">
                                                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                                                        <ShoppingBag size={16} />
                                                    </div>
                                                    <div>
                                                        <p className="flex items-center gap-2 text-xs font-bold text-white">
                                                            #{String(sale.order_number || sale.sale_id || '').substring(0, 8).toUpperCase()}
                                                            {sale.source === 'ecommerce' && (
                                                                <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-cyan-300">
                                                                    {trWeb('web_text.e_com_e38d5e', 'E-com')} </span>
                                                            )}
                                                        </p>
                                                        <p className="text-[10px] text-slate-500">{formatDate(sale.created_at)} · {(sale.items || []).length} article(s)</p>
                                                        {sale.customer_address && (
                                                            <p className="mt-1 text-[10px] text-slate-500">{sale.customer_address}</p>
                                                        )}
                                                    </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <p className="text-sm font-black text-emerald-400">{formatCurrency(sale.total_amount || 0)}</p>
                                                        <p className="text-[10px] text-slate-600 uppercase">{sale.source === 'ecommerce' ? sale.status || 'pending' : sale.payment_method || 'cash'}</p>
                                                    </div>
                                                </div>
                                                <div className="mt-3 space-y-1 border-t border-white/5 pt-3">
                                                    {(sale.items || []).map((item: any, itemIndex: number) => (
                                                        <div key={`${sale.sale_id || idx}-${itemIndex}`} className="flex items-center justify-between gap-3 text-xs">
                                                            <span className="text-slate-300">{item.product_name || trWeb('web_text.produit_ff673d', 'Produit')}</span>
                                                            <span className="text-slate-500">x {item.quantity}</span>
                                                            <span className="font-bold text-white">{formatCurrency(item.total || 0)}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Financial Stats */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="glass-card p-6 bg-rose-500/5 border-rose-500/10">
                                <span className="text-rose-400 text-sm font-medium">Encours Actuel</span>
                                <div className="text-3xl font-bold text-rose-500 mt-1">{formatCurrency(selectedCustomer.current_debt || 0)}</div>
                                <button
                                    onClick={() => setIsDebtModalOpen(true)}
                                    className="mt-4 w-full py-2 bg-rose-500 text-white rounded-lg font-bold text-sm hover:bg-rose-600 transition-colors shadow-lg shadow-rose-500/20"
                                >
                                    {trWeb('web_text.gerer_la_dette_manuel_52401f', 'Gérer la Dette (Manuel)')} </button>
                            </div>
                            <div className="glass-card p-6 bg-emerald-500/5 border-emerald-500/10">
                                <span className="text-emerald-400 text-sm font-medium">Total Achats</span>
                                <div className="text-3xl font-bold text-emerald-500 mt-1">{formatCurrency(selectedCustomer.total_spent || 0)}</div>
                                <div className="mt-4 flex items-center justify-between text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                                    <span>{selectedCustomer.visit_count || 0} visites</span>
                                    <span>Dernier: {selectedCustomer.last_purchase_date ? formatDate(selectedCustomer.last_purchase_date) : trWeb('web_text.jamais_f405e1', 'Jamais')}</span>
                                </div>
                            </div>
                        </div>

                        {/* Notes */}
                        <div className="glass-card p-6">
                            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <h4 className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-slate-300">
                                        <MoreVertical size={14} /> {trWeb('web_text.note_client_7a324e', 'Note client')} </h4>
                                    <p className="mt-2 text-xs leading-5 text-slate-500">
                                        {trWeb('web_text.cette_note_reste_dans_la_fiche_1c80fa', 'Cette note reste dans la fiche CRM. Le bouton Notes crée une copie dans Notes et Rappels pour la retrouver dans l\'agenda.')} </p>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCustomerNotesDraft(selectedCustomer.notes || '');
                                            setIsEditingCustomerNotes(true);
                                            setCustomerNoteStatus(null);
                                        }}
                                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-black uppercase tracking-[0.16em] text-slate-300 transition-all hover:border-primary/30 hover:text-white"
                                    >
                                        {trWeb('web_text.modifier_f260e7', 'Modifier')} </button>
                                </div>
                            </div>

                            {isEditingCustomerNotes ? (
                                <div className="space-y-3">
                                    <textarea
                                        value={customerNotesDraft}
                                        onChange={(e) => setCustomerNotesDraft(e.target.value)}
                                        rows={5}
                                        className="w-full resize-none rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-white outline-none transition-all placeholder:text-slate-600 focus:border-primary/50"
                                        placeholder={trWeb('web_text.ex_prefere_etre_contacte_par_whatsapp_804445', 'Ex : préfère être contacté par WhatsApp le matin, demande toujours la facture, allergie à noter...')}
                                    />
                                    <div className="flex flex-wrap justify-end gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsEditingCustomerNotes(false);
                                                setCustomerNotesDraft(selectedCustomer.notes || '');
                                            }}
                                            className="rounded-xl px-4 py-2 text-sm font-bold text-slate-400 transition-all hover:text-white"
                                        >
                                            {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                        <Button variant="primary" size="sm"
                                            type="button"
                                            onClick={handleSaveCustomerNotes}
                                            disabled={customerNotesSaving}
                                            className="text-sm">
                                            {customerNotesSaving ? trWeb('web_text.enregistrement_9bf105', 'Enregistrement...') : trWeb('web_text.enregistrer_la_note_f03300', 'Enregistrer la note')}
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-300">
                                    {selectedCustomer.notes || trWeb('web_text.aucune_note_client_enregistree_cliquez_sur_7022c7', 'Aucune note client enregistrée. Cliquez sur Modifier pour ajouter une préférence, une consigne de livraison, un contexte de dette ou une habitude d\'achat.')}
                                </p>
                            )}
                            {customerNoteStatus && (
                                <p className="mt-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-300">
                                    {customerNoteStatus}
                                </p>
                            )}
                            {Array.isArray(selectedCustomer.note_history) && selectedCustomer.note_history.length > 0 && (
                                <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <div className="mb-3 flex items-center justify-between gap-3">
                                        <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">
                                            {trWeb('web_text.historique_des_notes_1d68a2', 'Historique des notes')} </p>
                                        <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1 text-[11px] font-bold text-slate-300">
                                            {selectedCustomer.note_history.length}
                                        </span>
                                    </div>
                                    <div className="max-h-64 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                                        {[...selectedCustomer.note_history]
                                            .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
                                            .map((entry: any) => (
                                                <div key={entry.entry_id || entry.created_at} className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                                                    <div className="mb-2 flex items-center justify-between gap-3">
                                                        <span className="text-xs font-bold text-primary">
                                                            {formatDate(entry.created_at)}
                                                        </span>
                                                        {entry.linked_planner_item_id && (
                                                            <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.14em] text-primary">
                                                                {trWeb('web_text.dans_notes_30a9a8', 'Dans Notes')} </span>
                                                        )}
                                                    </div>
                                                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                                                        {entry.content}
                                                    </p>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {detailTab === 'contact' && selectedCustomer?.notes && (
                            <div className="glass-card p-5">
                                <h4 className="text-sm font-black uppercase tracking-widest text-slate-300">{trWeb('web_text.dernier_message_d1e0c4', 'Dernier message')}</h4>
                                <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{selectedCustomer.notes}</p>
                            </div>
                        )}
                    </div>
                )}
            </Modal >

            {/* Loyalty Settings Modal */}
            {canManageLoyalty && (
                <LoyaltySettingsModal
                    isOpen={isLoyaltyModalOpen}
                    onClose={() => setIsLoyaltyModalOpen(false)}
                />
            )}

            {/* Marketing Campaign Modal */}
            <CampaignModal
                isOpen={isCampaignModalOpen}
                onClose={() => setIsCampaignModalOpen(false)}
            />

            {isAccountOwner && (
                <DataMigrationModal
                    isOpen={isMigrationModalOpen}
                    onClose={() => setIsMigrationModalOpen(false)}
                    onImported={() => { void loadCustomers(); }}
                />
            )}
            <Modal
                isOpen={isPromotionModalOpen}
                onClose={() => {
                    setIsPromotionModalOpen(false);
                    setEditingPromotion(null);
                }}
                title={editingPromotion ? trWeb('web_text.modifier_la_promotion_b296fc', 'Modifier la promotion') : trWeb('web_text.nouvelle_promotion_32d111', 'Nouvelle promotion')}
            >
                <form className="space-y-4" onSubmit={handleSavePromotion}>
                    <div className="flex flex-col gap-2">
                        <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.titre_eb9789', 'Titre')}</label>
                        <input
                            type="text"
                            value={promotionForm.title}
                            onChange={(e) => setPromotionForm((current) => ({ ...current, title: e.target.value }))}
                            className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all"
                            placeholder={trWeb('web_text.ex_10_de_remise_vip_5e4603', 'Ex : 10 % de remise VIP')}
                        />
                    </div>
                    <div className="flex flex-col gap-2">
                        <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.description_55f8eb', 'Description')}</label>
                        <textarea
                            value={promotionForm.description}
                            onChange={(e) => setPromotionForm((current) => ({ ...current, description: e.target.value }))}
                            rows={4}
                            className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all resize-none"
                            placeholder={trWeb('web_text.explique_les_conditions_ou_l_usage_cf32c3', 'Explique les conditions ou l’usage conseillé de cette promotion.')}
                        />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.remise_35bc2c', 'Remise (%)')}</label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={promotionForm.discount_percentage}
                                onChange={(e) => setPromotionForm((current) => ({ ...current, discount_percentage: e.target.value }))}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all"
                                placeholder="0"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.points_requis_dda15e', 'Points requis')}</label>
                            <input
                                type="number"
                                min="0"
                                value={promotionForm.points_required}
                                onChange={(e) => setPromotionForm((current) => ({ ...current, points_required: e.target.value }))}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all"
                                placeholder="0"
                            />
                        </div>
                    </div>
                    <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                        <input
                            type="checkbox"
                            checked={promotionForm.is_active}
                            onChange={(e) => setPromotionForm((current) => ({ ...current, is_active: e.target.checked }))}
                            className="h-4 w-4 rounded border-white/10 bg-white/5 text-primary focus:ring-primary/40"
                        />
                        <div>
                            <p className="text-sm font-bold text-white">Promotion active</p>
                            <p className="text-xs text-slate-500">{trWeb('web_text.la_promotion_pourra_etre_visible_immediatement_bf089f', 'La promotion pourra être visible immédiatement dans le CRM.')}</p>
                        </div>
                    </label>
                    <div className="flex gap-4 pt-4 border-t border-white/10">
                        <button
                            type="button"
                            onClick={() => {
                                setIsPromotionModalOpen(false);
                                setEditingPromotion(null);
                            }}
                            className="flex-1 px-4 py-3 text-slate-400 hover:text-white transition-colors font-bold"
                        >
                            {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                        <Button variant="primary" size="md"
                            type="submit"
                            disabled={promotionSaving || !promotionForm.title.trim()}
                            className="flex-1"
                        >
                            {promotionSaving ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : editingPromotion ? trWeb('web_text.mettre_a_jour_e97e6c', 'Mettre à jour') : trWeb('web_text.creer_la_promotion_f7f8eb', 'Créer la promotion')}
                        </Button>
                    </div>
                </form>
            </Modal>
            {/* Manual Debt Modal */}
            <Modal
                isOpen={isDebtModalOpen}
                onClose={() => setIsDebtModalOpen(false)}
                title={trWeb('web_text.gerer_dette_26edb0', 'Gérer Dette: {{v0}}', { v0: (selectedCustomer?.name) })}
            >
                <div className="space-y-4">
                    <div className="flex p-1 bg-white/5 rounded-xl border border-white/5 mb-4">
                        <button
                            onClick={() => setDebtForm({ ...debtForm, type: 'addition' })}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${debtForm.type === 'addition' ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/20' : 'text-slate-500 hover:text-white'}`}
                        >
                            Ajouter Dette
                        </button>
                        <button
                            onClick={() => setDebtForm({ ...debtForm, type: 'payment' })}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${debtForm.type === 'payment' ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'text-slate-500 hover:text-white'}`}
                        >
                            Encaisser Paiement
                        </button>
                    </div>

                    <div className="space-y-4">
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">{trWeb('web_text.montant_4adcd9', 'Montant')}</label>
                            <input
                                type="number"
                                placeholder="0.00"
                                value={debtForm.amount}
                                onChange={(e) => setDebtForm({ ...debtForm, amount: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-bold text-xl"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm text-slate-400 font-medium">Motif / Commentaire</label>
                            <input
                                type="text"
                                placeholder={trWeb('web_text.paiement_partiel_achat_a_credit_c64594', 'Paiement partiel, Achat à crédit...')}
                                value={debtForm.reason}
                                onChange={(e) => setDebtForm({ ...debtForm, reason: e.target.value })}
                                className="bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-primary/50 transition-all font-medium"
                            />
                        </div>
                    </div>

                    <div className="flex gap-4 pt-6 mt-6 border-t border-white/10">
                        <button
                            type="button"
                            onClick={() => setIsDebtModalOpen(false)}
                            className="flex-1 px-4 py-2 text-slate-400 hover:text-white transition-colors font-bold"
                        >
                            {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                        <button
                            onClick={async () => {
                                if (!debtForm.amount || !selectedCustomer) return;
                                setSaving(true);
                                try {
                                    const rawAmount = parseFloat(debtForm.amount);
                                    const signedAmount = debtForm.type === 'payment' ? rawAmount : -rawAmount;
                                    const response = await customersApi.addDebt(selectedCustomer.customer_id, {
                                        amount: signedAmount,
                                        is_payment: debtForm.type === 'payment',
                                        description: debtForm.reason || undefined,
                                    });
                                    setIsDebtModalOpen(false);
                                    setDebtForm({ amount: '', type: 'addition', reason: '' });
                                    if ((response as any)?.offline_pending) {
                                        setSelectedCustomer(applyPendingDebtToCustomer(selectedCustomer, signedAmount));
                                        setCustomers((prev) => prev.map((customer) =>
                                            customer.customer_id === selectedCustomer.customer_id
                                                ? applyPendingDebtToCustomer(customer, signedAmount)
                                                : customer,
                                        ));
                                        setDebtHistory((prev) => [
                                            buildPendingDebtEntry(selectedCustomer.customer_id, signedAmount, debtForm.reason || undefined),
                                            ...prev,
                                        ]);
                                        setPendingCrmSummary((prev) => ({
                                            ...prev,
                                            pendingDebtChanges: prev.pendingDebtChanges + 1,
                                            pendingTotal: prev.pendingTotal + 1,
                                        }));
                                        return;
                                    }
                                    const [updatedCustomer, debtRes] = await Promise.all([
                                        customersApi.get(selectedCustomer.customer_id),
                                        customersApi.getDebts(selectedCustomer.customer_id),
                                    ]);
                                    const mergedCustomer = mergeCustomersOfflineState([updatedCustomer]).customers[0] || updatedCustomer;
                                    setSelectedCustomer(mergedCustomer);
                                    const baseHistory = Array.isArray(debtRes?.items) ? debtRes.items : (Array.isArray(debtRes) ? debtRes : []);
                                    setDebtHistory([...getPendingDebtEntries(selectedCustomer.customer_id), ...baseHistory]);
                                    loadCustomers();
                                    loadAnalytics();
                                } catch (err) {
                                    console.error(err);
                                } finally {
                                    setSaving(false);
                                }
                            }}
                            disabled={saving}
                            className={`flex-1 py-2 rounded-lg font-bold shadow-lg disabled:opacity-50 ${debtForm.type === 'addition' ? 'bg-rose-500 shadow-rose-500/20' : 'bg-emerald-500 shadow-emerald-500/20'} text-white`}
                        >
                            {saving ? '...' : trWeb('web_text.confirmer_80a664', 'Confirmer')}
                        </button>
                    </div>
                </div>
            </Modal>
            <AnalyticsKpiDetailsModal
                open={detailOpen}
                detail={detail}
                loading={detailLoading}
                onClose={() => setDetailOpen(false)}
            />
        </div>
    );
}
