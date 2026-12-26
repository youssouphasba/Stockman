'use client';

import Modal from './Modal';
import { textareaClass } from './ui/Field';
import { useFeedback } from './ui/Feedback';
import EmptyState from './ui/EmptyState';
import KpiCard from './analytics/KpiCard';
import Button from './ui/Button';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Shield, Activity, Users, Store, AlertCircle, CheckCircle2,
    RefreshCw, TrendingUp, Globe, Search, MessageSquare,
    Lock, Unlock, Trash2, Crown, Clock, Package, Download, Filter,
    BarChart2, Zap, Bell, ChevronDown, X, CreditCard, Wallet, AlertTriangle, Mail, Newspaper, Brain, Rocket, Link2, ExternalLink, ScrollText, UserCog, GraduationCap
} from 'lucide-react';
import { admin as adminApi, setRefreshToken, setToken, type AdminAccessView, type AdminMessageActionLink } from '../services/api';
import { ADMIN_MESSAGE_ACTION_LABEL_LIMIT, ADMIN_MESSAGE_ACTION_URL_LIMIT, isAdminMessageActionUrl } from '../lib/adminMessageActionLink';
import AdminProductsPanel from './admin/AdminProductsPanel';
import AdminCatalogPanel from './admin/AdminCatalogPanel';
import AdminModulesPanel, { AccountModulesCard } from './admin/AdminModulesPanel';
import AdminStripeMethodsPanel from './admin/AdminStripeMethodsPanel';
import AdminTapToPayPanel from './admin/AdminTapToPayPanel';
import AdminTapToPayPilotCard from './admin/AdminTapToPayPilotCard';
import AdminDataMigrationCard from './admin/AdminDataMigrationCard';
import AdminMobileMoneyPanel from './admin/AdminMobileMoneyPanel';
import AdminBoxtalOffersPanel from './admin/AdminBoxtalOffersPanel';
import AdminAiConnectionsPanel from './admin/AdminAiConnectionsPanel';
import AdminStudioModelsPanel from './admin/AdminStudioModelsPanel';
import AdminNetimDomainsPanel from './admin/AdminNetimDomainsPanel';
import AdminWhatsAppPanel from './admin/AdminWhatsAppPanel';
import AdminAlertsPanel from './admin/AdminAlertsPanel';
import AdminActivationStatsPanel from './admin/AdminActivationStatsPanel';
import AdminAiHealthCard from './admin/AdminAiHealthCard';
import AdminStoreOverviewPanel from './admin/AdminStoreOverviewPanel';
import AppUpdateNotificationsPanel from './admin/AppUpdateNotificationsPanel';
import AdminTodayPanel from './admin/AdminTodayPanel';
import AdminGlobalSearch from './admin/AdminGlobalSearch';
import AdminAuditPanel from './admin/AdminAuditPanel';
import AdminUserHistory from './admin/AdminUserHistory';
import AdminAccessCard from './admin/AdminAccessCard';
import AdminTeamPanel from './admin/AdminTeamPanel';
import AdminTrialExtensionCard from './admin/AdminTrialExtensionCard';
import AdminPlanCard from './admin/AdminPlanCard';
import AdminBoxtalPilotCard from './admin/AdminBoxtalPilotCard';
import AdminStripePilotCard from './admin/AdminStripePilotCard';
import AdminSignupTrialCard from './admin/AdminSignupTrialCard';
import AdminAcademyPanel from './admin/AdminAcademyPanel';

function ActionCard({ title, value, detail, tone, onClick }: { title: string; value: any; detail: string; tone: string; onClick: () => void }) {
    return (
        <button onClick={onClick} className={`rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:bg-white/10 ${tone}`}>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-80">{title}</p>
            <p className="mt-2 text-3xl font-black text-white">{value}</p>
            <p className="mt-2 text-xs text-slate-300">{detail}</p>
        </button>
    );
}

function MiniDetail({ label, value }: { label: string; value: any }) {
    return (
        <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-500">{label}</p>
            <p className="mt-1 text-xs font-bold text-white">{value}</p>
        </div>
    );
}

function Toast({ message, type, onClose }: { message: string; type: 'success' | 'error'; onClose: () => void }) {
    useEffect(() => {
        const t = setTimeout(onClose, 3500);
        return () => clearTimeout(t);
    }, [onClose]);
    return (
        <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-2xl border shadow-2xl animate-in slide-in-from-bottom-4 duration-300 ${type === 'success' ? 'bg-emerald-950 border-emerald-500/30 text-emerald-300' : 'bg-rose-950 border-rose-500/30 text-rose-300'}`}>
            {type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span className="text-sm font-semibold">{message}</span>
            <button onClick={onClose} className="ml-2 opacity-60 hover:opacity-100"><X size={14} /></button>
        </div>
    );
}

const PLAN_COLORS: Record<string, string> = {
    enterprise: 'text-purple-400 bg-purple-500/10 border-purple-500/20',
    pro: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    starter: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    trial: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
};

type AdminChannel = 'in_app' | 'push' | 'email';
type AdminMessageTarget = 'all' | 'shopkeeper' | 'supplier' | 'staff' | 'specific' | 'anonymous_installations';
type AdminMessageDestination = { id: string; label: string; deeplink?: Record<string, string> };

const ADMIN_INSTALLATION_LANGUAGES = [
    { code: 'all', label: 'Toutes les langues' },
    { code: 'fr', label: 'Français' },
    { code: 'en', label: 'English' },
    { code: 'wo', label: 'Wolof' },
    { code: 'ff', label: 'Pulaar' },
    { code: 'ar', label: 'Arabe' },
    { code: 'es', label: 'Espagnol' },
    { code: 'pt', label: 'Portugais' },
];

const ADMIN_INSTALLATION_COUNTRIES = [
    { code: 'all', label: 'Tous les pays' },
    { code: 'SN', label: 'Sénégal (SN)' },
    { code: 'CI', label: "Côte d'Ivoire (CI)" },
    { code: 'ML', label: 'Mali (ML)' },
    { code: 'BF', label: 'Burkina Faso (BF)' },
    { code: 'TG', label: 'Togo (TG)' },
    { code: 'BJ', label: 'Bénin (BJ)' },
    { code: 'NE', label: 'Niger (NE)' },
    { code: 'GN', label: 'Guinée (GN)' },
    { code: 'CM', label: 'Cameroun (CM)' },
    { code: 'FR', label: 'France (FR)' },
    { code: 'US', label: 'USA (US)' },
    { code: 'MA', label: 'Maroc (MA)' },
    { code: 'TN', label: 'Tunisie (TN)' },
    { code: 'DZ', label: 'Algérie (DZ)' },
    { code: 'GA', label: 'Gabon (GA)' },
    { code: 'CG', label: 'Congo (CG)' },
    { code: 'CD', label: 'RDC (CD)' },
];

const ADMIN_INSTALLATION_PLATFORMS = [
    { code: 'all', label: 'Toutes les plateformes' },
    { code: 'android', label: 'Android' },
    { code: 'ios', label: 'iOS' },
];

const ADMIN_MESSAGE_DESTINATIONS: AdminMessageDestination[] = [
    { id: 'none', label: 'Aucune destination' },
    { id: 'home', label: 'Accueil', deeplink: { screen: 'home' } },
    { id: 'products', label: 'Produits', deeplink: { screen: 'products' } },
    { id: 'products_create', label: 'Produits · Ajouter un produit', deeplink: { screen: 'products', action: 'create' } },
    { id: 'alerts', label: 'Alertes', deeplink: { screen: 'alerts' } },
    { id: 'assistance', label: 'Assistance', deeplink: { screen: 'settings', section: 'support' } },
    { id: 'orders', label: 'Commandes', deeplink: { screen: 'orders' } },
    { id: 'pos', label: 'Caisse', deeplink: { screen: 'pos' } },
    { id: 'crm', label: 'CRM', deeplink: { screen: 'crm' } },
    { id: 'accounting', label: 'Comptabilité', deeplink: { screen: 'accounting' } },
    { id: 'subscription', label: 'Abonnement', deeplink: { screen: 'subscription' } },
    { id: 'settings', label: 'Paramètres', deeplink: { screen: 'settings' } },
    { id: 'settings_account', label: 'Paramètres · Compte et application', deeplink: { screen: 'settings', section: 'accountAppGroup' } },
    { id: 'settings_billing', label: 'Paramètres · Abonnement et facturation', deeplink: { screen: 'settings', section: 'billing' } },
    { id: 'settings_profile', label: 'Paramètres · Profil et apparence', deeplink: { screen: 'settings', section: 'profile' } },
    { id: 'settings_sync', label: 'Paramètres · Synchronisation', deeplink: { screen: 'settings', section: 'sync' } },
    { id: 'settings_org', label: 'Paramètres · Organisation et pilotage', deeplink: { screen: 'settings', section: 'organizationGroup' } },
    { id: 'settings_team', label: 'Paramètres · Équipe et accès', deeplink: { screen: 'settings', section: 'team' } },
    { id: 'settings_modules', label: 'Paramètres · Modules visibles', deeplink: { screen: 'settings', section: 'organization' } },
    { id: 'settings_store', label: 'Paramètres · Boutique active', deeplink: { screen: 'settings', section: 'storeGroup' } },
    { id: 'settings_store_identity', label: 'Paramètres · Boutique · Identité', deeplink: { screen: 'settings', section: 'storeIdentity' } },
    { id: 'settings_store_docs', label: 'Paramètres · Boutique · Documents', deeplink: { screen: 'settings', section: 'storeDocuments' } },
    { id: 'settings_tax', label: 'Paramètres · Fiscalité', deeplink: { screen: 'settings', section: 'tax' } },
    { id: 'settings_alerts', label: 'Paramètres · Alertes et notifications', deeplink: { screen: 'settings', section: 'alertsGroup' } },
    { id: 'settings_channels', label: 'Paramètres · Canaux de réception', deeplink: { screen: 'settings', section: 'notifications' } },
    { id: 'settings_account_recipients', label: 'Paramètres · Destinataires du compte', deeplink: { screen: 'settings', section: 'accountAlerts' } },
    { id: 'settings_store_recipients', label: 'Paramètres · Destinataires de la boutique', deeplink: { screen: 'settings', section: 'storeAlerts' } },
    { id: 'settings_support', label: 'Paramètres · Support et incidents', deeplink: { screen: 'settings', section: 'supportGroup' } },
    { id: 'settings_assistance', label: 'Paramètres · Assistance', deeplink: { screen: 'settings', section: 'support' } },
    { id: 'settings_incident', label: 'Paramètres · Déclarer un incident', deeplink: { screen: 'settings', section: 'incident' } },
    { id: 'settings_security_group', label: 'Paramètres · Sécurité, légal et données', deeplink: { screen: 'settings', section: 'securityGroup' } },
    { id: 'settings_security', label: 'Paramètres · Sécurité du compte', deeplink: { screen: 'settings', section: 'security' } },
    { id: 'settings_legal', label: 'Paramètres · Informations légales', deeplink: { screen: 'settings', section: 'legal' } },
    { id: 'settings_data', label: 'Paramètres · Données et suppression', deeplink: { screen: 'settings', section: 'data' } },
];

function formatAdminMoney(amount: any, currency: string) {
    if (amount === null || amount === undefined || amount === '') return '—';
    const numeric = Number(amount);
    if (!Number.isFinite(numeric)) return `${amount} ${currency || ''}`.trim();
    if (currency === 'EUR') return `${numeric.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const suffix = currency === 'XOF' || currency === 'XAF' ? 'FCFA' : (currency || '');
    return `${numeric.toLocaleString('fr-FR')} ${suffix}`.trim();
}

// Demandes d'aide envoyées depuis la fin du guide de démarrage mobile.
const ONBOARDING_GUIDE_SURFACE = 'onboarding_guide';
const formatSupportSurface = (surface?: string | null) => (surface === ONBOARDING_GUIDE_SURFACE ? 'Guide de démarrage' : surface || '—');

function formatAdminDate(value: string | Date | null) {
    if (!value) return '—';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function getUserLastLogin(user: any) {
    return user?.last_login_at || user?.last_login || null;
}

function getUserAppVersion(user: any, platform: 'android' | 'ios') {
    const value = user?.app_versions?.[platform];
    return value && typeof value.version === 'string'
        ? { version: value.version, reportedAt: value.reported_at || null }
        : null;
}

function getAdminUserLabel(entity: any) {
    return entity?.user_name || entity?.owner_name || entity?.name || entity?.user_email || entity?.owner_email || entity?.email || entity?.user_id || 'Utilisateur inconnu';
}

function getAdminUserSubLabel(entity: any) {
    const email = entity?.user_email || entity?.owner_email || entity?.email;
    const userId = entity?.user_id || entity?.owner_user_id;
    if (email && userId) return `${email} · ${userId}`;
    return email || userId || 'Identifiant indisponible';
}

function formatAdminMessageTarget(target: string | null | undefined) {
    if (!target || target === 'all') return 'Tous les utilisateurs';
    if (target === 'shopkeeper') return 'Commerçants';
    if (target === 'supplier') return 'Fournisseurs';
    if (target === 'staff') return 'Staff';
    if (target === 'anonymous_installations') return 'Installations sans compte';
    if (target.startsWith('selected_users:')) return `${target.split(':')[1] || 0} utilisateur(s) sélectionné(s)`;
    return target;
}

function formatSupportTicketStatus(status: string | null | undefined) {
    if (status === 'open') return 'Ouvert';
    if (status === 'in_progress') return 'En cours';
    if (status === 'pending') return 'Répondu';
    if (status === 'closed' || status === 'resolved') return 'Clôturé';
    return status || 'Inconnu';
}

function formatAccessPhaseLabel(phase: string | null) {
    switch (phase) {
        case 'active':
            return 'Actif';
        case 'grace':
            return 'Grâce';
        case 'restricted':
            return 'Restreint';
        case 'read_only':
            return 'Lecture seule';
        default:
            return phase || '—';
    }
}

function formatSubscriptionEventType(eventType: string | null) {
    switch (eventType) {
        case 'manual_grace_granted':
            return 'Grâce manuelle accordée';
        case 'manual_read_only_enabled':
            return 'Lecture seule activée';
        case 'manual_read_only_disabled':
            return 'Lecture seule retirée';
        case 'checkout_created':
            return 'Checkout créé';
        case 'payment_succeeded':
            return 'Paiement réussi';
        case 'payment_failed':
            return 'Paiement échoué';
        case 'subscription_renewed':
            return 'Abonnement renouvelé';
        case 'subscription_expired':
            return 'Abonnement expiré';
        case 'subscription_cancelled':
            return 'Abonnement annulé';
        default:
            return eventType || '—';
    }
}

function formatDemoTypeLabel(demoType: string | null) {
    switch (demoType) {
        case 'retail':
            return 'Commerce';
        case 'restaurant':
            return 'Restaurant';
        case 'enterprise':
            return 'Enterprise';
        default:
            return demoType || '—';
    }
}

function formatDemoSessionStatus(status: string | null) {
    switch (status) {
        case 'active':
            return 'Active';
        case 'expired':
            return 'Expirée';
        case 'cleaned':
            return 'Nettoyée';
        default:
            return status || '—';
    }
}

function formatAdminNotificationSection(section: string | null | undefined) {
    switch (section) {
        case 'users':
            return 'Utilisateurs';
        case 'support':
            return 'Support';
        case 'disputes':
            return 'Litiges';
        case 'stores':
            return 'Boutiques';
        case 'demos':
            return 'Démos';
        case 'broadcast':
            return 'Broadcast';
        default:
            return 'Admin';
    }
}

function adminNotificationTone(severity: string | null | undefined) {
    if (severity === 'warning') return 'border-amber-500/20 bg-amber-500/10 text-amber-300';
    if (severity === 'success') return 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300';
    if (severity === 'danger') return 'border-rose-500/20 bg-rose-500/10 text-rose-300';
    return 'border-blue-500/20 bg-blue-500/10 text-blue-300';
}

function formatRemainingDuration(seconds: number | null) {
    if (seconds === null || seconds === undefined) return '—';
    if (seconds <= 0) return 'Expirée';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours <= 0) return `${minutes} min`;
    return `${hours}h ${minutes}m`;
}

type AdminSection = 'overview' | 'modules' | 'notifications' | 'app_updates' | 'finance' | 'subscriptions' | 'demos' | 'users' | 'stores' | 'products' | 'catalog' | 'disputes' | 'security' | 'broadcast' | 'support' | 'crm' | 'leads' | 'legal' | 'ai_usage' | 'logs' | 'anomalies' | 'mrr' | 'retention' | 'catalog_adoption' | 'activation_stats' | 'monitoring' | 'audit' | 'team' | 'academy';

export default function AdminDashboard() {
    const { confirm: confirmDialog } = useFeedback();
    const { t } = useTranslation();
    const [activeSection, setActiveSection] = useState<AdminSection>('overview');
    const [modulesSubTab, setModulesSubTab] = useState<'modules' | 'stripe' | 'mobile_money' | 'boxtal' | 'ai' | 'studio' | 'netim'>('modules');
    const [notificationsSubTab, setNotificationsSubTab] = useState<'feed' | 'alerts'>('feed');
    const [supportSubTab, setSupportSubTab] = useState<'tickets' | 'whatsapp'>('tickets');
    const [health, setHealth] = useState<any>(null);
    const [stats, setStats] = useState<any>(null);
    const [onboardingStats, setOnboardingStats] = useState<any>(null);
    const [otpStats, setOtpStats] = useState<any>(null);
    const [enterpriseStats, setEnterpriseStats] = useState<any>(null);
    const [conversionStats, setConversionStats] = useState<any>(null);
    const [subscriptionOverview, setSubscriptionOverview] = useState<any>({});
    const [subscriptionAccounts, setSubscriptionAccounts] = useState<any[]>([]);
    const [subscriptionAccountsTotal, setSubscriptionAccountsTotal] = useState(0);
    const [subscriptionEvents, setSubscriptionEvents] = useState<any[]>([]);
    const [subscriptionAlerts, setSubscriptionAlerts] = useState<any>(null);
    const [demoOverview, setDemoOverview] = useState<any>({});
    const [demoSessions, setDemoSessions] = useState<any[]>([]);
    const [demoSessionsTotal, setDemoSessionsTotal] = useState(0);
    const [users, setUsers] = useState<any[]>([]);
    const [deletedUsers, setDeletedUsers] = useState<any[]>([]);
    const [stores, setStores] = useState<any[]>([]);
    const [storesWithoutProductsTotal, setStoresWithoutProductsTotal] = useState<number | null>(null);
    const [disputes, setDisputes] = useState<any[]>([]);
    const [disputeFilter, setDisputeFilter] = useState<'all' | 'open' | 'resolved'>('all');
    const [securityEvents, setSecurityEvents] = useState<any[]>([]);
    const [securityStats, setSecurityStats] = useState<any>(null);
    const [verificationEvents, setVerificationEvents] = useState<any[]>([]);
    const [verificationEventsTotal, setVerificationEventsTotal] = useState(0);
    const [activeSessions, setActiveSessions] = useState<any[]>([]);
    const [tickets, setTickets] = useState<any[]>([]);
    const [guideTicketsOnly, setGuideTicketsOnly] = useState(false);
    const [messageHistory, setMessageHistory] = useState<any[]>([]);
    const [messageHistoryTotal, setMessageHistoryTotal] = useState(0);
    const [broadcastActionLink, setBroadcastActionLink] = useState<AdminMessageActionLink | null>(null);
    const [broadcastForm, setBroadcastForm] = useState<{
        title: string;
        message: string;
        target: AdminMessageTarget;
        targetUserIds: string[];
        channels: AdminChannel[];
        destination: string;
        installationLanguage: string;
        installationCountry: string;
        installationPlatform: string;
    }>({
        title: '',
        message: '',
        target: 'all',
        targetUserIds: [],
        channels: ['in_app', 'push'],
        destination: 'none',
        installationLanguage: 'all',
        installationCountry: 'all',
        installationPlatform: 'all',
    });
    const [messageUserSearch, setMessageUserSearch] = useState('');
    const [messageUserPlanFilter, setMessageUserPlanFilter] = useState('');
    const [messageUserCountryFilter, setMessageUserCountryFilter] = useState('');
    const [broadcastAiObjective, setBroadcastAiObjective] = useState('');
    const [broadcastAiRationale, setBroadcastAiRationale] = useState('');
    const [broadcastAiGenerating, setBroadcastAiGenerating] = useState(false);
    const [leadContacts, setLeadContacts] = useState<any[]>([]);
    const [leadSubscribers, setLeadSubscribers] = useState<any[]>([]);
    const [leadsLoading, setLeadsLoading] = useState(false);
    const [adminCustomers, setAdminCustomers] = useState<any[]>([]);
    const [adminCustomersTotal, setAdminCustomersTotal] = useState(0);
    const [crmSearch, setCrmSearch] = useState('');
    const [crmLoading, setCrmLoading] = useState(false);
    const [legalLoading, setLegalLoading] = useState(false);
    const [legalSaving, setLegalSaving] = useState<'cgu' | 'privacy' | null>(null);
    const [cguContent, setCguContent] = useState('');
    const [privacyContent, setPrivacyContent] = useState('');
    const [cguUpdatedAt, setCguUpdatedAt] = useState<string | null>(null);
    const [privacyUpdatedAt, setPrivacyUpdatedAt] = useState<string | null>(null);
    const [fiscalSettings, setFiscalSettings] = useState<any>(null);
    const [fiscalEditorForm, setFiscalEditorForm] = useState({
        editor_name: '',
        editor_legal_form: '',
        editor_siret: '',
        editor_address: '',
        signatory_name: '',
        signatory_role: '',
        software_version: '',
    });
    const [fiscalSaving, setFiscalSaving] = useState(false);
    const [fiscalPreviewLoading, setFiscalPreviewLoading] = useState(false);
    const [fiscalVerifyingUser, setFiscalVerifyingUser] = useState(false);
    const [fiscalVerifyResult, setFiscalVerifyResult] = useState<{ userId: string; data: any } | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [replyTicketId, setReplyTicketId] = useState<string | null>(null);
    const [replyContent, setReplyContent] = useState('');
    const [replying, setReplying] = useState(false);
    const [assistingTicketId, setAssistingTicketId] = useState<string | null>(null);
    const [userSearch, setUserSearch] = useState('');
    const [userPlanFilter, setUserPlanFilter] = useState('');
    const [userStatusFilter, setUserStatusFilter] = useState('');
    const [userActivityFilter, setUserActivityFilter] = useState('');
    const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
    const [bulkPlan, setBulkPlan] = useState('');
    const [bulkActionLoading, setBulkActionLoading] = useState(false);
    const [noteModalUser, setNoteModalUser] = useState<any>(null);
    const [noteText, setNoteText] = useState('');
    const [detailUser, setDetailUser] = useState<any>(null);
    const [detailData, setDetailData] = useState<any>(null);
    const [guideRelaunching, setGuideRelaunching] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [userTimeline, setUserTimeline] = useState<any[]>([]);
    const [userTimelineLoading, setUserTimelineLoading] = useState(false);
    const [drawerTab, setDrawerTab] = useState<'info' | 'history' | 'flags' | 'limits'>('info');
    const [flagsSaving, setFlagsSaving] = useState(false);
    const [limitsSaving, setLimitsSaving] = useState(false);
    const [localFlags, setLocalFlags] = useState<Record<string, boolean>>({});
    const [localLimits, setLocalLimits] = useState<Record<string, string>>({});
    const [mrrStats, setMrrStats] = useState<any>(null);
    const [mrrLoading, setMrrLoading] = useState(false);
    const [retentionStats, setRetentionStats] = useState<any>(null);
    const [retentionLoading, setRetentionLoading] = useState(false);
    const [apiHealth, setApiHealth] = useState<any>(null);
    const [apiHealthLoading, setApiHealthLoading] = useState(false);
    const [apiHealthDays, setApiHealthDays] = useState(7);
    const [logs, setLogs] = useState<any[]>([]);
    const [logsLoading, setLogsLoading] = useState(false);
    const [logsModule, setLogsModule] = useState('');
    const [subscriptionSearch, setSubscriptionSearch] = useState('');
    const [subscriptionStatusFilter, setSubscriptionStatusFilter] = useState<'all' | 'active' | 'expired' | 'cancelled'>('all');
    const [subscriptionProviderFilter, setSubscriptionProviderFilter] = useState<'all' | 'stripe' | 'revenuecat' | 'none'>('all');
    const [demoSearch, setDemoSearch] = useState('');
    const [demoStatusFilter, setDemoStatusFilter] = useState<'all' | 'active' | 'expired' | 'cleaned'>('all');
    const [demoTypeFilter, setDemoTypeFilter] = useState<'all' | 'retail' | 'restaurant' | 'enterprise'>('all');
    const [demoSurfaceFilter, setDemoSurfaceFilter] = useState<'all' | 'mobile' | 'web'>('all');
    const [verificationProviderFilter, setVerificationProviderFilter] = useState<'all' | 'firebase' | 'resend'>('all');
    const [verificationChannelFilter, setVerificationChannelFilter] = useState<'all' | 'phone' | 'email'>('all');
    const [securitySearch, setSecuritySearch] = useState('');
    const [securityView, setSecurityView] = useState<'all' | 'failed_logins' | 'successful_logins' | 'password_changes' | 'verifications' | 'sessions'>('all');
    const [messageTypeFilter, setMessageTypeFilter] = useState<'all' | 'broadcast' | 'announcement' | 'individual'>('all');
    const [grantingGraceAction, setGrantingGraceAction] = useState<string | null>(null);
    const [togglingReadOnlyAccountId, setTogglingReadOnlyAccountId] = useState<string | null>(null);
    const [refreshingPaymentLinksAccountId, setRefreshingPaymentLinksAccountId] = useState<string | null>(null);
    const [sendingReminderAccountId, setSendingReminderAccountId] = useState<string | null>(null);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    const [sectionRefreshTick, setSectionRefreshTick] = useState(0);
    const [togglingUser, setTogglingUser] = useState<string | null>(null);
    const [deletingUser, setDeletingUser] = useState<string | null>(null);
    const [confirmDeleteUser, setConfirmDeleteUser] = useState<{ user_id: string; email: string; name: string } | null>(null);
    const [aiUsageStats, setAiUsageStats] = useState<any>(null);
    const [aiUsageLoading, setAiUsageLoading] = useState(false);
    const [adminNotifications, setAdminNotifications] = useState<{ items: any[]; total: number; unread: number; badges: Record<string, number>; totals: Record<string, number> }>({ items: [], total: 0, unread: 0, badges: {}, totals: {} });
    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const [notificationsLoading, setNotificationsLoading] = useState(false);

    const healthSummary = health || {};
    const statsSummary = stats || { users_by_role: {}, users_by_plan: {}, users_by_country: {}, top_stores: [] };
    const onboardingSummary = onboardingStats || { funnel: {}, by_plan: {}, by_surface: {}, by_country: {}, by_business_type: {} };
    const otpSummary = otpStats || { providers: {} };
    const enterpriseSummary = enterpriseStats || {};
    const conversionSummary = conversionStats || {};

    const loadAiUsage = async () => {
        setAiUsageLoading(true);
        try {
            const data = await adminApi.getAiUsageStats(30);
            setAiUsageStats(data);
        } catch { /* ignore */ }
        finally { setAiUsageLoading(false); }
    };

    const showToast = (message: string, type: 'success' | 'error' = 'success') => {
        setToast({ message, type });
    };

    const toggleBroadcastChannel = (channel: AdminChannel) => {
        if (channel === 'in_app') return;
        setBroadcastForm(current => ({
            ...current,
            channels: current.channels.includes(channel)
                ? current.channels.filter(item => item !== channel)
                : [...current.channels, channel],
        }));
    };

    const openUserCommunication = (user: any) => {
        setBroadcastActionLink(null);
        setBroadcastForm({
            title: '',
            message: '',
            target: 'specific',
            targetUserIds: [user.user_id],
            channels: ['in_app', 'push'],
            destination: 'none',
            installationLanguage: 'all',
            installationCountry: 'all',
            installationPlatform: 'all',
        });
        setBroadcastAiObjective('');
        setBroadcastAiRationale('');
        setActiveSection('broadcast');
        setDetailUser(null);
        setDetailData(null);
    };

    const loadAdminNotifications = async () => {
        setNotificationsLoading(true);
        try {
            const data = await adminApi.listNotifications(100);
            setAdminNotifications({
                items: data.items || [],
                total: data.total || 0,
                unread: data.unread || 0,
                badges: data.badges || {},
                totals: data.totals || {},
            });
        } catch {
            setAdminNotifications(current => current);
        } finally {
            setNotificationsLoading(false);
        }
    };

    const markAdminNotificationsRead = async (section = 'all') => {
        await adminApi.markNotificationsRead(section);
        await loadAdminNotifications();
    };

    const toggleMessageRecipient = (userId: string) => {
        setBroadcastForm(current => {
            const nextIds = current.targetUserIds.includes(userId)
                ? current.targetUserIds.filter(id => id !== userId)
                : [...current.targetUserIds, userId];
            return { ...current, targetUserIds: nextIds };
        });
    };

    const generateBroadcastWithAi = async () => {
        const objective = broadcastAiObjective.trim() || broadcastForm.message.trim();
        if (!objective) {
            showToast("Indiquez l'objectif de la notification.", 'error');
            return;
        }
        setBroadcastAiGenerating(true);
        try {
            const suggestion = await adminApi.suggestNotificationMessage({
                objective,
                target: broadcastForm.target,
                language: broadcastForm.installationLanguage !== 'all' ? broadcastForm.installationLanguage : 'fr',
                country_code: broadcastForm.installationCountry !== 'all' ? broadcastForm.installationCountry : undefined,
                tone: 'clair',
                current_title: broadcastForm.title,
                current_content: broadcastForm.message,
            });
            setBroadcastForm(current => ({
                ...current,
                title: suggestion.title || current.title,
                message: suggestion.content || current.message,
                destination: ADMIN_MESSAGE_DESTINATIONS.some(destination => destination.id === suggestion.destination)
                    ? suggestion.destination
                    : current.destination,
            }));
            setBroadcastAiRationale(suggestion.rationale || '');
        } catch {
            showToast("Impossible de générer une proposition pour le moment.", 'error');
        } finally {
            setBroadcastAiGenerating(false);
        }
    };

    // Sections visibles : toutes pour le superadmin, seulement ses périmètres pour un membre de l'équipe.
    const [myAccess, setMyAccess] = useState<AdminAccessView | null>(null);
    const [accessError, setAccessError] = useState(false);
    const loadMyAccess = useCallback(() => {
        setAccessError(false);
        adminApi.getMyAccess().then(setMyAccess).catch(() => { setMyAccess(null); setAccessError(true); });
    }, []);
    useEffect(() => {
        loadInitialData();
        loadMyAccess();
    }, [loadMyAccess]);
    useEffect(() => {
        const sections = myAccess?.sections;
        if (sections && sections.length && !sections.includes(activeSection)) setActiveSection(sections[0] as AdminSection);
    }, [myAccess, activeSection]);

    const loadInitialData = async () => {
        setLoading(true);
        try {
            const results = await Promise.allSettled([
                adminApi.getHealth(),
                adminApi.getDetailedStats(),
                adminApi.getOnboardingStats(),
                adminApi.getOtpStats(),
                adminApi.getEnterpriseSignupStats(),
                adminApi.getConversionStats(),
                adminApi.listNotifications(100),
            ]);
            const [healthRes, statsRes, onboardingRes, otpRes, enterpriseRes, conversionRes, notificationsRes] = results;
            setHealth(healthRes.status === 'fulfilled' ? healthRes.value : {});
            setStats(statsRes.status === 'fulfilled' ? statsRes.value : { users_by_role: {}, users_by_plan: {}, users_by_country: {}, top_stores: [] });
            setOnboardingStats(onboardingRes.status === 'fulfilled' ? onboardingRes.value : { funnel: {}, by_plan: {}, by_surface: {}, by_country: {}, by_business_type: {} });
            setOtpStats(otpRes.status === 'fulfilled' ? otpRes.value : { providers: {} });
            setEnterpriseStats(enterpriseRes.status === 'fulfilled' ? enterpriseRes.value : {});
            setConversionStats(conversionRes.status === 'fulfilled' ? conversionRes.value : {});
            setAdminNotifications(notificationsRes.status === 'fulfilled' ? {
                items: notificationsRes.value.items || [],
                total: notificationsRes.value.total || 0,
                unread: notificationsRes.value.unread || 0,
                badges: notificationsRes.value.badges || {},
                totals: notificationsRes.value.totals || {},
            } : { items: [], total: 0, unread: 0, badges: {}, totals: {} });
            const rejectedCount = results.filter((item) => item.status === 'rejected').length;
            if (rejectedCount > 0) {
                console.error('Admin data load partial error', results);
            }
        } catch (err) {
            console.error('Admin data load error', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const timer = window.setInterval(() => {
            loadAdminNotifications();
        }, 60000);
        return () => window.clearInterval(timer);
    }, []);

    const loadUsers = async () => {
        setRefreshing(true);
        try {
            const [activeUsers, removedUsers] = await Promise.all([
                adminApi.listUsers(0, 500),
                adminApi.listDeletedUsers(500).catch(() => []),
            ]);
            setUsers(activeUsers);
            setDeletedUsers(removedUsers);
        }
        finally { setRefreshing(false); }
    };

    const handleGrantGrace = async (accountId: string, days = 7) => {
        const noteInput = window.prompt(`Note interne optionnelle pour ${days} jours de grâce`, '');
        if (noteInput === null) return;
        const actionKey = `${accountId}:${days}`;
        setGrantingGraceAction(actionKey);
        try {
            await adminApi.grantSubscriptionGrace(accountId, days, noteInput.trim() || undefined);
            await loadSubscriptions();
            showToast(`Grâce de ${days} jours accordée.`);
        } catch {
            showToast("Impossible d'accorder la grâce.", 'error');
        } finally {
            setGrantingGraceAction(null);
        }
    };

    const handleToggleReadOnly = async (accountId: string, enabled: boolean) => {
        const noteInput = window.prompt(
            enabled
                ? 'Note interne optionnelle pour passer ce compte en lecture seule'
                : 'Note interne optionnelle pour retirer la lecture seule',
            '',
        );
        if (noteInput === null) return;
        setTogglingReadOnlyAccountId(accountId);
        try {
            if (enabled) {
                await adminApi.enableSubscriptionReadOnly(accountId, noteInput.trim() || undefined);
                showToast('Compte passe en lecture seule.');
            } else {
                await adminApi.disableSubscriptionReadOnly(accountId, noteInput.trim() || undefined);
                showToast('Lecture seule retirée.');
            }
            await loadSubscriptions();
        } catch {
            showToast("Impossible de modifier l'etat lecture seule.", 'error');
        } finally {
            setTogglingReadOnlyAccountId(null);
        }
    };

    const handleRegeneratePaymentLinks = async (accountId: string) => {
        setRefreshingPaymentLinksAccountId(accountId);
        try {
            await adminApi.regenerateSubscriptionLinks(accountId);
            await loadSubscriptions();
            showToast('Liens de paiement régénérés.');
        } catch {
            showToast('Impossible de régénérer les liens.', 'error');
        } finally {
            setRefreshingPaymentLinksAccountId(null);
        }
    };

    const handleSendReminder = async (accountId: string, daysLeft = 1) => {
        setSendingReminderAccountId(accountId);
        try {
            await adminApi.sendSubscriptionReminder(accountId, daysLeft);
            await loadSubscriptions();
            showToast('Rappel envoye.');
        } catch {
            showToast("Impossible d'envoyer le rappel.", 'error');
        } finally {
            setSendingReminderAccountId(null);
        }
    };

    const loadSubscriptions = async () => {
        setRefreshing(true);
        try {
            const [overviewRes, accountsRes, eventsRes, alertsRes] = await Promise.all([
                adminApi.getSubscriptionsOverview(),
                adminApi.listSubscriptionAccounts({ limit: 80 }),
                adminApi.listSubscriptionEvents({ limit: 40 }),
                adminApi.getSubscriptionAlerts(),
            ]);
            setSubscriptionOverview(overviewRes);
            setSubscriptionAccounts(accountsRes.items || []);
            setSubscriptionAccountsTotal(accountsRes.total || 0);
            setSubscriptionEvents(eventsRes.items || []);
            setSubscriptionAlerts(alertsRes);
        } finally {
            setRefreshing(false);
        }
    };

    const loadDemos = async () => {
        setRefreshing(true);
        try {
            const [overviewRes, sessionsRes] = await Promise.all([
                adminApi.getDemoSessionsOverview(),
                adminApi.listDemoSessions({ limit: 200 }),
            ]);
            setDemoOverview(overviewRes);
            setDemoSessions(sessionsRes.items || []);
            setDemoSessionsTotal(sessionsRes.total || 0);
        } finally {
            setRefreshing(false);
        }
    };

    const loadStores = async () => {
        setRefreshing(true);
        try {
            const data = await adminApi.listStores();
            setStores(Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : []);
            setStoresWithoutProductsTotal(typeof data?.summary?.without_products === 'number' ? data.summary.without_products : null);
        } finally { setRefreshing(false); }
    };

    const loadDisputes = async () => {
        setRefreshing(true);
        try {
            const data = await adminApi.listDisputes();
            setDisputes(data.items || []);
        } finally { setRefreshing(false); }
    };

    const loadSecurity = async () => {
        setRefreshing(true);
        try {
            const [eventsRes, statsRes, verificationRes, sessionsRes] = await Promise.all([
                adminApi.listSecurityEvents(),
                adminApi.getSecurityStats(),
                adminApi.listVerificationEvents({ limit: 50 }),
                adminApi.getActiveSessions(),
            ]);
            setSecurityEvents(eventsRes.items || []);
            setSecurityStats(statsRes);
            setVerificationEvents(verificationRes.items || []);
            setVerificationEventsTotal(verificationRes.total || 0);
            setActiveSessions(Array.isArray(sessionsRes) ? sessionsRes : []);
        } finally { setRefreshing(false); }
    };

    const loadTickets = async () => {
        setRefreshing(true);
        try { setTickets(await adminApi.listTickets() || []); }
        finally { setRefreshing(false); }
    };

    const loadCrmCustomers = async () => {
        setCrmLoading(true);
        try {
            const response = await adminApi.listAllCustomers({ search: crmSearch.trim() || undefined, limit: 100 });
            setAdminCustomers(response.items || []);
            setAdminCustomersTotal(response.total || 0);
        } catch {
            setAdminCustomers([]);
            setAdminCustomersTotal(0);
        } finally {
            setCrmLoading(false);
        }
    };

    const loadBroadcastHistory = async () => {
        setRefreshing(true);
        try {
            const response = await adminApi.listMessages(messageTypeFilter === 'all' ? undefined : messageTypeFilter, 0, 80);
            setMessageHistory(response.items || []);
            setMessageHistoryTotal(response.total || 0);
        } finally {
            setRefreshing(false);
        }
    };

    const syncFiscalSettingsState = (data: any) => {
        setFiscalSettings(data);
        const cfg = data?.editor_config || {};
        setFiscalEditorForm({
            editor_name: cfg.editor_name || '',
            editor_legal_form: cfg.editor_legal_form || '',
            editor_siret: cfg.editor_siret || '',
            editor_address: cfg.editor_address || '',
            signatory_name: cfg.signatory_name || '',
            signatory_role: cfg.signatory_role || '',
            software_version: cfg.software_version || '',
        });
    };

    const loadLegalDocuments = async () => {
        setLegalLoading(true);
        try {
            const [cguRes, privacyRes, fiscalRes] = await Promise.allSettled([
                adminApi.getCGU('fr'),
                adminApi.getPrivacy('fr'),
                adminApi.getFiscalSettings(),
            ]);
            if (cguRes.status === 'fulfilled') {
                setCguContent(cguRes.value.content || '');
                setCguUpdatedAt(cguRes.value.updated_at || null);
            }
            if (privacyRes.status === 'fulfilled') {
                setPrivacyContent(privacyRes.value.content || '');
                setPrivacyUpdatedAt(privacyRes.value.updated_at || null);
            }
            if (fiscalRes.status === 'fulfilled') {
                syncFiscalSettingsState(fiscalRes.value);
            }
            if (cguRes.status === 'rejected' && privacyRes.status === 'rejected') {
                showToast("Impossible de charger les documents juridiques.", 'error');
            }
        } catch (err) {
            console.error('Legal documents load error', err);
            showToast("Impossible de charger les documents juridiques.", 'error');
        } finally {
            setLegalLoading(false);
        }
    };

    useEffect(() => {
        if (activeSection === 'subscriptions' || activeSection === 'finance') loadSubscriptions();
        if (activeSection === 'notifications') loadAdminNotifications();
        if (activeSection === 'demos') loadDemos();
        if (activeSection === 'users') loadUsers();
        if (activeSection === 'disputes') loadDisputes();
        if (activeSection === 'security') loadSecurity();
        if (activeSection === 'support') loadTickets();
        if (activeSection === 'broadcast') {
            loadBroadcastHistory();
            if (!users.length) loadUsers();
        }
        if (activeSection === 'legal') loadLegalDocuments();
        if (activeSection === 'logs') loadLogs();
        if (activeSection === 'mrr' && !mrrStats) loadMrr();
        if (activeSection === 'retention' && !retentionStats) loadRetention();
        if (activeSection === 'monitoring' && !apiHealth) loadApiHealth();
        if (activeSection === 'crm') loadCrmCustomers();
        if (activeSection === 'leads') {
            setLeadsLoading(true);
            adminApi.getLeads().then(r => {
                setLeadContacts(r.contacts || []);
                setLeadSubscribers(r.subscribers || []);
            }).catch(() => {}).finally(() => setLeadsLoading(false));
        }
    }, [activeSection]);

    useEffect(() => {
        if (activeSection === 'broadcast') loadBroadcastHistory();
    }, [activeSection, messageTypeFilter]);

    const handleToggleUser = async (userId: string, currentStatus: boolean) => {
        setTogglingUser(userId);
        try {
            await adminApi.toggleUser(userId);
            setUsers(prev => prev.map(u => u.user_id === userId ? { ...u, is_active: !currentStatus } : u));
            showToast(currentStatus ? 'Utilisateur banni.' : 'Utilisateur réactivé.');
        } catch {
            showToast('Erreur lors de la modification.', 'error');
        } finally {
            setTogglingUser(null);
        }
    };

    const handleDeleteUser = async () => {
        if (!confirmDeleteUser) return;
        setDeletingUser(confirmDeleteUser.user_id);
        try {
            await adminApi.deleteUser(confirmDeleteUser.email);
            setUsers(prev => prev.filter(u => u.user_id !== confirmDeleteUser.user_id));
            adminApi.listDeletedUsers(500).then(setDeletedUsers).catch(() => undefined);
            showToast(`Compte "${confirmDeleteUser.name}" supprimé avec toutes ses données.`);
        } catch {
            showToast('Erreur lors de la suppression.', 'error');
        } finally {
            setDeletingUser(null);
            setConfirmDeleteUser(null);
        }
    };

    const handleReplyTicket = async () => {
        if (!replyTicketId || !replyContent.trim()) return;
        setReplying(true);
        try {
            await adminApi.replyTicket(replyTicketId, replyContent.trim());
            setReplyTicketId(null);
            setReplyContent('');
            loadTickets();
            showToast('Réponse envoyée.');
        } catch {
            showToast('Erreur lors de l\'envoi.', 'error');
        } finally {
            setReplying(false);
        }
    };

    const handleAssistTicket = async (ticket: any) => {
        if (!ticket?.ticket_id) return;
        if (ticket.request_type !== 'remote_assistance') {
            showToast("Ce ticket n'est pas une demande d'assistance à distance.", 'error');
            return;
        }
        setAssistingTicketId(ticket.ticket_id);
        try {
            const session = await adminApi.assistTicket(ticket.ticket_id);
            setToken(session.access_token);
            if (session.refresh_token) setRefreshToken(session.refresh_token);
            showToast(`Session ouverte pour ${ticket.user_name || ticket.user_email || 'cet utilisateur'}.`);
            window.sessionStorage.setItem('stockman_active_tab', 'dashboard');
            window.history.pushState({ tab: 'dashboard' }, '', '#dashboard');
            window.dispatchEvent(new CustomEvent('stockman:assistance-session', { detail: session }));
        } catch (error: any) {
            showToast(error?.message || "Impossible d'ouvrir la session d'assistance.", 'error');
        } finally {
            setAssistingTicketId(null);
        }
    };

    const filteredUsers = useMemo(() => {
        let result = userStatusFilter === 'deleted'
            ? deletedUsers
            : userStatusFilter ? users : [...users, ...deletedUsers];
        if (userSearch.trim() === 'nostore_special') {
            result = result.filter(u => !u.store_ids || u.store_ids.length === 0);
        } else if (userSearch.trim()) {
            const q = userSearch.toLowerCase();
            result = result.filter(u =>
                (u.name || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q) ||
                (u.phone || '').toLowerCase().includes(q) ||
                (u.business_type || '').toLowerCase().includes(q) ||
                (u.role || '').toLowerCase().includes(q) ||
                (u.country_code || '').toLowerCase().includes(q) ||
                (u.plan || '').toLowerCase().includes(q) ||
                (u.user_id || '').toLowerCase().includes(q)
            );
        }
        if (userPlanFilter) result = result.filter(u => (u.plan || 'starter') === userPlanFilter);
        if (userStatusFilter === 'active') result = result.filter(u => u.is_active !== false);
        if (userStatusFilter === 'banned') result = result.filter(u => u.is_active === false);
        if (userActivityFilter === 'recent') {
            const threshold = Date.now() - 7 * 24 * 60 * 60 * 1000;
            result = result.filter(u => {
                const lastLogin = getUserLastLogin(u);
                return lastLogin && new Date(lastLogin).getTime() >= threshold;
            });
        }
        if (userActivityFilter === 'inactive') {
            const threshold = Date.now() - 30 * 24 * 60 * 60 * 1000;
            result = result.filter(u => {
                const lastLogin = getUserLastLogin(u);
                return !lastLogin || new Date(lastLogin).getTime() < threshold;
            });
        }
        if (userActivityFilter === 'never') {
            result = result.filter(u => !getUserLastLogin(u) && !u.first_login_at);
        }
        return result;
    }, [users, deletedUsers, userSearch, userPlanFilter, userStatusFilter, userActivityFilter]);

    const selectableUsers = useMemo(() => filteredUsers.filter(u => !u.is_deleted), [filteredUsers]);

    const messageRecipientCountries = useMemo(() => {
        return Array.from(new Set(users.map(user => user.country_code).filter(Boolean))).sort();
    }, [users]);

    const filteredMessageRecipients = useMemo(() => {
        const query = messageUserSearch.trim().toLowerCase();
        return users.filter(user => {
            if (user.is_active === false) return false;
            if (messageUserPlanFilter && (user.plan || 'starter') !== messageUserPlanFilter) return false;
            if (messageUserCountryFilter && user.country_code !== messageUserCountryFilter) return false;
            if (!query) return true;
            return (
                (user.name || '').toLowerCase().includes(query) ||
                (user.email || '').toLowerCase().includes(query) ||
                (user.user_id || '').toLowerCase().includes(query) ||
                (user.country_code || '').toLowerCase().includes(query)
            );
        }).slice(0, 80);
    }, [users, messageUserSearch, messageUserPlanFilter, messageUserCountryFilter]);

    const exportUsersCsv = () => {
        if (!filteredUsers.length) return;
        const headers = ['user_id', 'name', 'email', 'phone', 'business_type', 'plan', 'role', 'country_code', 'android_app_version', 'android_app_version_reported_at', 'ios_app_version', 'ios_app_version_reported_at', 'is_active', 'created_at', 'last_login_at', 'deleted_at', 'deleted_by', 'deleted_by_admin_name'];
        const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = filteredUsers.map(u => headers.map(h => {
            if (h === 'last_login_at') return escape(getUserLastLogin(u));
            if (h === 'android_app_version') return escape(getUserAppVersion(u, 'android')?.version);
            if (h === 'android_app_version_reported_at') return escape(getUserAppVersion(u, 'android')?.reportedAt);
            if (h === 'ios_app_version') return escape(getUserAppVersion(u, 'ios')?.version);
            if (h === 'ios_app_version_reported_at') return escape(getUserAppVersion(u, 'ios')?.reportedAt);
            return escape(u[h]);
        }).join(';'));
        const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
        const a = document.createElement('a');
        a.href = url; a.download = `users_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
        URL.revokeObjectURL(url);
    };

    const difficultySegments = useMemo(() => {
        const now = Date.now();
        const d30 = now - 30 * 86400000;
        return {
            noStore: users.filter(u => !u.store_ids || u.store_ids.length === 0),
            neverConnected: users.filter(u => !getUserLastLogin(u) && !u.first_login_at),
            inactive30: users.filter(u => {
                const lastLogin = getUserLastLogin(u);
                return lastLogin && new Date(lastLogin).getTime() < d30;
            }),
            starter: users.filter(u => (u.plan || 'starter') === 'starter' && u.is_active !== false),
        };
    }, [users]);

    const handleBulkBan = async (ban: boolean) => {
        setBulkActionLoading(true);
        try {
            await Promise.all(Array.from(selectedUserIds).map(id => adminApi.toggleUser(id)));
            setUsers(prev => prev.map(u => selectedUserIds.has(u.user_id) ? { ...u, is_active: !ban } : u));
            setSelectedUserIds(new Set());
            showToast(`${selectedUserIds.size} utilisateur(s) ${ban ? 'bannis' : 'réactivés'}.`);
        } catch { showToast('Erreur lors de l\'action en lot.', 'error'); }
        finally { setBulkActionLoading(false); }
    };

    const handleBulkPlan = async () => {
        if (!bulkPlan) return;
        const count = selectedUserIds.size;
        setBulkActionLoading(true);
        try {
            const result = await adminApi.bulkSetUserPlan(Array.from(selectedUserIds), bulkPlan);
            const failed = new Set<string>(result?.failed || []);
            setUsers(prev => prev.map(u => selectedUserIds.has(u.user_id) && !failed.has(u.user_id) ? { ...u, plan: bulkPlan } : u));
            setSelectedUserIds(new Set());
            setBulkPlan('');
            const updated = typeof result?.updated === 'number' ? result.updated : count - failed.size;
            showToast(failed.size
                ? `Plan "${bulkPlan}" appliqué à ${updated} utilisateur(s), ${failed.size} échec(s).`
                : `Plan "${bulkPlan}" appliqué à ${updated} utilisateur(s).`, failed.size ? 'error' : 'success');
        } catch { showToast('Erreur lors du changement de plan.', 'error'); }
        finally { setBulkActionLoading(false); }
    };

    const openUserDetail = async (user: any) => {
        setDetailUser(user);
        setDetailData(null);
        setDetailLoading(true);
        setUserTimeline([]);
        setUserTimelineLoading(true);
        setDrawerTab('info');
        setLocalFlags(user.feature_flags || {});
        setLocalLimits(Object.fromEntries(Object.entries(user.custom_limits || {}).map(([k, v]) => [k, String(v)])));
        try {
            const [data, timeline] = await Promise.allSettled([
                adminApi.getUserDetail(user.user_id),
                adminApi.getUserLogs(user.user_id, 50),
            ]);
            if (data.status === 'fulfilled') {
                setDetailData(data.value);
                // Ouverte depuis la recherche ou la file du jour, la fiche ne connaît que le nom : on la complète.
                const fullUser = data.value?.user;
                if (fullUser) {
                    setDetailUser((current: any) => (current?.user_id === fullUser.user_id ? { ...current, ...fullUser } : current));
                    if (!user.feature_flags) setLocalFlags(fullUser.feature_flags || {});
                    if (!user.custom_limits) setLocalLimits(Object.fromEntries(Object.entries(fullUser.custom_limits || {}).map(([k, v]) => [k, String(v)])));
                }
            }
            if (timeline.status === 'fulfilled') setUserTimeline(Array.isArray(timeline.value) ? timeline.value : []);
        } catch { /* non-bloquant */ }
        finally { setDetailLoading(false); setUserTimelineLoading(false); }
    };

    const handleRelaunchGuide = async () => {
        if (!detailUser) return;
        if (!(await confirmDialog("Relancer le guide de démarrage ? Le commerçant le refera depuis le début à sa prochaine ouverture de l'application mobile."))) return;
        setGuideRelaunching(true);
        try {
            const guide = await adminApi.relaunchOnboardingGuide(detailUser.user_id);
            setDetailData((prev: any) => (prev ? { ...prev, onboarding_guide: guide } : prev));
            showToast('Guide relancé.');
        } catch { showToast('Impossible de relancer le guide.', 'error'); }
        finally { setGuideRelaunching(false); }
    };

    const handleSaveFlags = async () => {
        if (!detailUser) return;
        setFlagsSaving(true);
        try {
            await adminApi.setFeatureFlags(detailUser.user_id, localFlags);
            setUsers(prev => prev.map(u => u.user_id === detailUser.user_id ? { ...u, feature_flags: localFlags } : u));
            showToast('Flags enregistrés.');
        } catch { showToast('Erreur lors de la sauvegarde.', 'error'); }
        finally { setFlagsSaving(false); }
    };

    const handleSaveLimits = async () => {
        if (!detailUser) return;
        setLimitsSaving(true);
        try {
            const parsed = Object.fromEntries(
                Object.entries(localLimits).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])
            );
            await adminApi.setCustomLimits(detailUser.user_id, parsed);
            setUsers(prev => prev.map(u => u.user_id === detailUser.user_id ? { ...u, custom_limits: parsed } : u));
            showToast('Limites enregistrées.');
        } catch { showToast('Erreur lors de la sauvegarde.', 'error'); }
        finally { setLimitsSaving(false); }
    };

    const loadLogs = async () => {
        setLogsLoading(true);
        try {
            const data = await adminApi.listLogs(logsModule || undefined, 0, 100);
            setLogs(Array.isArray(data) ? data : []);
        } catch { setLogs([]); }
        finally { setLogsLoading(false); }
    };

    const loadMrr = async () => {
        setMrrLoading(true);
        try { setMrrStats(await adminApi.getMrrStats(12)); }
        catch { /* non-bloquant */ }
        finally { setMrrLoading(false); }
    };

    const loadRetention = async () => {
        setRetentionLoading(true);
        try { setRetentionStats(await adminApi.getRetentionStats(12)); }
        catch { /* non-bloquant */ }
        finally { setRetentionLoading(false); }
    };

    const loadApiHealth = async (days = apiHealthDays) => {
        setApiHealthLoading(true);
        try { setApiHealth(await adminApi.getApiHealth(days)); }
        catch { /* non-bloquant */ }
        finally { setApiHealthLoading(false); }
    };

    const handleSaveNote = async () => {
        if (!noteModalUser) return;
        try {
            await adminApi.updateUserNote(noteModalUser.user_id, noteText);
            setUsers(prev => prev.map(u => u.user_id === noteModalUser.user_id ? { ...u, admin_note: noteText } : u));
            setNoteModalUser(null);
            showToast('Note enregistrée.');
        } catch { showToast('Impossible d\'enregistrer la note.', 'error'); }
    };

    const anomalies = useMemo(() => {
        const now = Date.now();
        const DAY = 86_400_000;
        return users.map(u => {
            const issues: string[] = [];
            const createdAt = u.created_at ? new Date(u.created_at).getTime() : null;
            const lastLoginValue = getUserLastLogin(u);
            const lastLogin = lastLoginValue ? new Date(lastLoginValue).getTime() : null;
            const ageDays = createdAt ? Math.floor((now - createdAt) / DAY) : null;

            if (ageDays !== null && ageDays > 30 && !lastLogin) issues.push('Jamais connecté (>30j)');
            if (ageDays !== null && ageDays > 7 && !lastLogin) issues.push('Jamais connecté (>7j)');
            if (lastLogin && (now - lastLogin) > 60 * DAY && (u.plan === 'pro' || u.plan === 'enterprise')) issues.push('Inactif >60j (plan payant)');
            if (u.is_active === false && u.plan && u.plan !== 'starter') issues.push('Banni (plan payant)');
            if (u.subscription_status === 'expired' && u.is_active !== false) issues.push('Abonnement expiré, encore actif');
            if (u.is_verified === false && ageDays !== null && ageDays > 14) issues.push('Vérification en attente >14j');

            return issues.length > 0 ? { user: u, issues } : null;
        }).filter(Boolean) as { user: any; issues: string[] }[];
    }, [users]);

    const filteredDisputes = useMemo(() => {
        if (disputeFilter === 'all') return disputes;
        return disputes.filter(d => disputeFilter === 'open' ? d.status === 'open' : d.status !== 'open');
    }, [disputes, disputeFilter]);

    const filteredSubscriptionAccounts = useMemo(() => {
        return subscriptionAccounts.filter(account => {
            const matchesSearch = !subscriptionSearch.trim() || [
                account.display_name,
                account.account_id,
                account.owner_name,
                account.owner_email,
                account.billing_contact_email,
                account.currency,
                account.country_code,
            ].some(value => String(value || '').toLowerCase().includes(subscriptionSearch.toLowerCase()));
            const matchesStatus = subscriptionStatusFilter === 'all' || account.subscription_status === subscriptionStatusFilter;
            const matchesProvider = subscriptionProviderFilter === 'all' || account.subscription_provider === subscriptionProviderFilter;
            return matchesSearch && matchesStatus && matchesProvider;
        });
    }, [subscriptionAccounts, subscriptionProviderFilter, subscriptionSearch, subscriptionStatusFilter]);

    const filteredSubscriptionEvents = useMemo(() => {
        return subscriptionEvents.filter(event => {
            const matchesProvider = subscriptionProviderFilter === 'all' || event.provider === subscriptionProviderFilter;
            const matchesSearch = !subscriptionSearch.trim() || [
                event.account_id,
                event.owner_user_id,
                event.owner_name,
                event.owner_email,
                event.account_name,
                event.provider_reference,
                event.message,
                event.event_type,
            ].some(value => String(value || '').toLowerCase().includes(subscriptionSearch.toLowerCase()));
            return matchesProvider && matchesSearch;
        });
    }, [subscriptionEvents, subscriptionProviderFilter, subscriptionSearch]);

    const filteredDemoSessions = useMemo(() => {
        return demoSessions.filter((session) => {
            const matchesSearch = !demoSearch.trim() || [
                session.demo_session_id,
                session.contact_email,
                session.account_id,
                session.owner_user_id,
            ].some((value) => String(value || '').toLowerCase().includes(demoSearch.toLowerCase()));
            const matchesStatus = demoStatusFilter === 'all' || session.status === demoStatusFilter;
            const matchesType = demoTypeFilter === 'all' || session.demo_type === demoTypeFilter;
            const matchesSurface = demoSurfaceFilter === 'all' || session.surface === demoSurfaceFilter;
            return matchesSearch && matchesStatus && matchesType && matchesSurface;
        });
    }, [demoSearch, demoSessions, demoStatusFilter, demoSurfaceFilter, demoTypeFilter]);

    const filteredVerificationEvents = useMemo(() => {
        return verificationEvents.filter((event) => {
            const matchesProvider = verificationProviderFilter === 'all' || event.provider === verificationProviderFilter;
            const matchesChannel = verificationChannelFilter === 'all' || event.channel === verificationChannelFilter;
            return matchesProvider && matchesChannel;
        });
    }, [verificationChannelFilter, verificationEvents, verificationProviderFilter]);

    const normalizedSecuritySearch = securitySearch.trim().toLowerCase();

    const filteredSecurityEvents = useMemo(() => {
        return securityEvents.filter((event) => {
            const eventType = String(event.type || '').toLowerCase();
            const matchesType =
                securityView === 'all'
                || (securityView === 'failed_logins' && eventType.includes('failed'))
                || (securityView === 'successful_logins' && eventType.includes('success'))
                || (securityView === 'password_changes' && eventType.includes('password'));

            const haystack = [
                event.type,
                event.user_email,
                event.user_name,
                event.user_id,
                event.ip_address,
                event.details,
                event.reason,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            const matchesSearch = !normalizedSecuritySearch || haystack.includes(normalizedSecuritySearch);
            return matchesType && matchesSearch;
        });
    }, [normalizedSecuritySearch, securityEvents, securityView]);

    const filteredSecurityVerifications = useMemo(() => {
        return filteredVerificationEvents.filter((event) => {
            if (securityView !== 'all' && securityView !== 'verifications') return false;
            const haystack = [
                event.type,
                event.channel,
                event.provider,
                event.user_name,
                event.user_email,
                event.user_id,
                event.target,
                event.identifier,
                event.email,
                event.phone_number,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return !normalizedSecuritySearch || haystack.includes(normalizedSecuritySearch);
        });
    }, [filteredVerificationEvents, normalizedSecuritySearch, securityView]);

    const filteredSecuritySessions = useMemo(() => {
        return activeSessions.filter((session) => {
            if (securityView !== 'all' && securityView !== 'sessions') return false;
            const haystack = [
                session.user_name,
                session.user_email,
                session.user_id,
                session.session_id,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return !normalizedSecuritySearch || haystack.includes(normalizedSecuritySearch);
        });
    }, [activeSessions, normalizedSecuritySearch, securityView]);

    const securityStatsSummary = securityStats || {};
    const subscriptionAlertsSummary = subscriptionAlerts || { summary: {}, items: [] };
    const subscriptionMrrEstimate = Array.isArray(subscriptionOverview?.mrr_estimate)
        ? subscriptionOverview.mrr_estimate
        : [];

    const securityInsights = useMemo(() => {
        const failed = securityEvents.filter((event) => String(event.type || '').toLowerCase().includes('failed'));
        const recentFailuresByUser = new Map<string, number>();
        failed.forEach((event) => {
            const key = event.user_email || event.user_id || event.ip_address || 'unknown';
            recentFailuresByUser.set(key, (recentFailuresByUser.get(key) || 0) + 1);
        });
        const riskyActors = Array.from(recentFailuresByUser.entries())
            .filter(([, count]) => count >= 3)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6);

        return {
            suspiciousAttempts: failed.length,
            riskyActors,
            activeAlerts:
                (securityStatsSummary.blocked_users || 0)
                + riskyActors.length
                + ((securityStatsSummary.failed_logins_24h || 0) > 10 ? 1 : 0),
        };
    }, [securityEvents, securityStatsSummary]);

    const financeSummary = useMemo(() => {
        const overview = subscriptionOverview || {};
        const accounts = filteredSubscriptionAccounts || [];
        const events = filteredSubscriptionEvents || [];

        const mrrRows = Array.isArray(overview.mrr_estimate)
            ? overview.mrr_estimate.filter((row: any) => row && typeof row === 'object')
            : [];
        const primaryMrr = mrrRows[0] || null;
        const primaryArr = primaryMrr?.amount ? Number(primaryMrr.amount) * 12 : null;
        const paymentVolumeRows = Array.isArray(overview.payment_volume_30d)
            ? overview.payment_volume_30d.filter((row: any) => row && typeof row === 'object')
            : [];
        const paymentVolumePrimary = paymentVolumeRows[0] || null;

        const activePaidAccounts = Number(overview.active_paid_accounts || 0);
        const paymentsCount30d = Number(overview.payments_count_30d || 0);
        const averagePaymentValue = paymentVolumePrimary && paymentsCount30d > 0
            ? Number(paymentVolumePrimary.amount || 0) / paymentsCount30d
            : null;

        const plans = Object.entries(overview.by_plan || {}) as [string, number][];
        const providers = Object.entries(overview.by_provider || {}) as [string, number][];

        const accountsAtRisk = accounts.filter((account: any) =>
            ['grace', 'restricted', 'read_only'].includes(String(account.subscription_access_phase || '')) ||
            ['expired', 'cancelled'].includes(String(account.subscription_status || '')) ||
            Boolean(account.manual_read_only_enabled) ||
            Boolean(account.manual_access_grace_until)
        );

        const reminderCandidates = accounts.filter((account: any) =>
            account.last_payment_links?.stripe_url &&
            (
                ['grace', 'restricted', 'read_only'].includes(String(account.subscription_access_phase || '')) ||
                ['expired', 'cancelled'].includes(String(account.subscription_status || '')) ||
                String(account.subscription_provider || '') === 'none'
            )
        );

        const recentPaymentEvents = events.filter((event: any) =>
            ['payment_succeeded', 'subscription_renewed', 'checkout_created', 'payment_failed'].includes(String(event.event_type || ''))
        );

        const byCountry = Object.entries(accounts.reduce((acc: Record<string, number>, account: any) => {
            const country = String(account.country_code || '—');
            acc[country] = (acc[country] || 0) + 1;
            return acc;
        }, {}))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6);

        return {
            primaryMrr,
            primaryArr,
            paymentVolumePrimary,
            averagePaymentValue,
            activePaidAccounts,
            paymentsCount30d,
            plans,
            providers,
            paymentVolumeRows,
            accountsAtRisk,
            reminderCandidates,
            recentPaymentEvents,
            byCountry,
        };
    }, [filteredSubscriptionAccounts, filteredSubscriptionEvents, subscriptionOverview]);

    const openTickets = useMemo(() => tickets.filter((ticket: any) => ticket?.status === 'open'), [tickets]);

    const storesInsights = useMemo(() => {
        const withoutProducts = stores.filter((store: any) => Number(store.product_count || 0) === 0);
        const withoutRevenue = stores.filter((store: any) => Number(store.total_revenue || 0) === 0);
        const lowStock = stores.filter((store: any) => Number(store.low_stock_count || 0) > 0 || Number(store.out_of_stock_count || 0) > 0);
        return { withoutProducts, withoutRevenue, lowStock };
    }, [stores]);

    const supportInsights = useMemo(() => {
        const now = Date.now();
        const DAY = 86_400_000;
        const withAge = tickets.filter(Boolean).map((ticket: any) => {
            const rawDate = ticket.created_at || ticket.updated_at || ticket.last_message_at;
            const createdAt = rawDate ? new Date(rawDate).getTime() : null;
            const ageDays = createdAt && Number.isFinite(createdAt) ? Math.max(0, Math.floor((now - createdAt) / DAY)) : null;
            return { ...ticket, ageDays };
        });
        const oldOpen = withAge.filter((ticket: any) => ticket.status === 'open' && Number(ticket.ageDays || 0) >= 2);
        const urgent = withAge.filter((ticket: any) => ticket.status === 'open' && (
            String(ticket.priority || '').toLowerCase() === 'high' ||
            String(ticket.priority || '').toLowerCase() === 'urgent' ||
            Number(ticket.ageDays || 0) >= 3
        ));
        const guideTickets = withAge.filter((ticket: any) => ticket.support_surface === ONBOARDING_GUIDE_SURFACE);
        return { withAge, oldOpen, urgent, guideTickets, visible: guideTicketsOnly ? guideTickets : withAge };
    }, [tickets, guideTicketsOnly]);

    const crmInsights = useMemo(() => {
        const now = Date.now();
        const DAY = 86_400_000;
        const totalDebt = adminCustomers.reduce((sum, customer: any) => sum + Math.max(Number(customer.current_debt || 0), 0), 0);
        const debtors = adminCustomers.filter((customer: any) => Number(customer.current_debt || 0) > 0);
        const inactive = adminCustomers.filter((customer: any) => {
            const lastPurchase = customer.last_purchase_date ? new Date(customer.last_purchase_date).getTime() : null;
            return !lastPurchase || !Number.isFinite(lastPurchase) || now - lastPurchase > 45 * DAY;
        });
        const vip = adminCustomers.filter((customer: any) => ['or', 'gold', 'argent', 'silver', 'platine', 'platinum'].includes(String(customer.tier || customer.loyalty_tier || '').toLowerCase()));
        const totalSpent = adminCustomers.reduce((sum, customer: any) => sum + Number(customer.total_spent || 0), 0);
        return {
            totalDebt,
            debtors,
            inactive,
            vip,
            averageSpent: adminCustomers.length ? totalSpent / adminCustomers.length : 0,
        };
    }, [adminCustomers]);

    const adminActionQueue = useMemo(() => {
        return {
            ticketsOpen: openTickets.length || Number(statsSummary.open_tickets || 0),
            trialsExpiring: Number(statsSummary.trials_expiring_soon || subscriptionOverview.trials_expiring_3d || 0),
            accountsAtRisk: financeSummary.accountsAtRisk.length || Number(subscriptionAlertsSummary.summary.total || 0),
            usersWithoutStore: difficultySegments.noStore.length,
            inactiveUsers: difficultySegments.inactive30.length,
            riskySecurity: securityInsights.activeAlerts,
            storesWithoutProducts: storesWithoutProductsTotal ?? storesInsights.withoutProducts.length,
        };
    }, [
        difficultySegments.inactive30.length,
        difficultySegments.noStore.length,
        financeSummary.accountsAtRisk.length,
        openTickets.length,
        securityInsights.activeAlerts,
        statsSummary.open_tickets,
        statsSummary.trials_expiring_soon,
        storesInsights.withoutProducts.length,
        storesWithoutProductsTotal,
        subscriptionAlertsSummary.summary.total,
        subscriptionOverview.trials_expiring_3d,
    ]);

    if (loading) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    const tabs = [
        { id: 'overview', icon: TrendingUp, label: 'Vue d\'ensemble' },
        { id: 'notifications', icon: Bell, label: 'Notifications' },
        { id: 'app_updates', icon: Rocket, label: t('admin_app_updates.nav_label') },
        { id: 'finance', icon: Wallet, label: 'Finance' },
        { id: 'subscriptions', icon: CreditCard, label: 'Abonnements' },
        { id: 'demos', icon: Clock, label: 'Démos' },
        { id: 'users', icon: Users, label: 'Utilisateurs' },
        { id: 'stores', icon: Store, label: 'Boutiques' },
        { id: 'products', icon: Package, label: 'Produits' },
        { id: 'catalog', icon: BarChart2, label: 'Catalogue' },
        { id: 'modules', icon: Zap, label: 'Modules' },
        { id: 'disputes', icon: AlertCircle, label: 'Litiges' },
        { id: 'security', icon: Shield, label: 'Sécurité' },
        { id: 'support', icon: MessageSquare, label: 'Support' },
        { id: 'crm', icon: Mail, label: 'CRM' },
        { id: 'broadcast', icon: Bell, label: 'Broadcast' },
        { id: 'legal', icon: Newspaper, label: 'Légal' },
        { id: 'leads', icon: Mail, label: 'Leads' },
        { id: 'ai_usage', icon: Brain, label: 'IA & Usage' },
        { id: 'logs', icon: Activity, label: 'Activité' },
        { id: 'audit', icon: ScrollText, label: 'Journal admin' },
        { id: 'team', icon: UserCog, label: 'Équipe' },
        { id: 'anomalies', icon: AlertTriangle, label: 'Anomalies' },
        { id: 'mrr', icon: TrendingUp, label: 'MRR' },
        { id: 'activation_stats', icon: BarChart2, label: 'Suivi & stats' },
        { id: 'retention', icon: Users, label: 'Rétention' },
        { id: 'monitoring', icon: BarChart2, label: 'Monitoring' },
        { id: 'academy', icon: GraduationCap, label: 'Academy' },
    ];

    const TICKET_TEMPLATES = [
        { label: 'Bienvenue', text: 'Bonjour ! Merci pour votre message. Je suis là pour vous aider. Pourriez-vous me donner plus de détails sur votre situation ?' },
        { label: 'En cours', text: 'Votre demande est bien prise en charge. Nous revenons vers vous dans les plus brefs délais.' },
        { label: 'Résolu', text: 'Votre problème a été résolu. N\'hésitez pas à nous contacter si vous avez d\'autres questions !' },
        { label: 'Paiement', text: 'Concernant votre paiement, notre équipe vérifie cela. Pouvez-vous nous envoyer une capture d\'écran de la transaction ?' },
        { label: 'Technique', text: 'Nous avons identifié le problème technique. Un correctif est en cours de déploiement.' },
    ];

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto custom-scrollbar bg-background">
            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

            {notificationsOpen && (
                <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
                    <div className="w-full max-w-xl bg-background border-l border-white/10 shadow-2xl flex flex-col">
                        <div className="p-5 border-b border-white/10 flex items-start justify-between gap-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-primary">Centre de notifications</p>
                                <h2 className="text-2xl font-black text-white mt-1">Nouveautés admin</h2>
                                <p className="text-sm text-slate-400 mt-1">{adminNotifications.unread} non lue(s) sur {adminNotifications.total} événement(s)</p>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={loadAdminNotifications}
                                    className="p-2 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white"
                                >
                                    <RefreshCw size={16} className={notificationsLoading ? 'animate-spin' : ''} />
                                </button>
                                <button onClick={() => setNotificationsOpen(false)} className="p-2 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white">
                                    <X size={16} />
                                </button>
                            </div>
                        </div>
                        <div className="p-4 border-b border-white/10 flex flex-wrap gap-2">
                            <Button variant="primary" size="sm"
                                onClick={() => markAdminNotificationsRead('all')}
                                disabled={adminNotifications.unread === 0}
                                className="text-xs uppercase tracking-widest"
                            >
                                Tout marquer comme lu
                            </Button>
                            {Object.entries(adminNotifications.badges || {}).filter(([, count]) => Number(count) > 0).map(([section, count]) => (
                                <button
                                    key={section}
                                    onClick={() => markAdminNotificationsRead(section)}
                                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10"
                                >
                                    {formatAdminNotificationSection(section)} · {Number(count)}
                                </button>
                            ))}
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
                            {adminNotifications.items.length > 0 ? adminNotifications.items.map((item: any) => (
                                <button
                                    key={item.id}
                                    onClick={() => {
                                        if (item.section) setActiveSection(item.section as AdminSection);
                                        setNotificationsOpen(false);
                                    }}
                                    className={`w-full text-left rounded-2xl border p-4 transition-all hover:bg-white/10 ${item.read ? 'border-white/10 bg-white/5' : 'border-primary/30 bg-primary/10'}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${adminNotificationTone(item.severity)}`}>
                                                    {formatAdminNotificationSection(item.section)}
                                                </span>
                                                {!item.read ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                                            </div>
                                            <h3 className="mt-3 text-sm font-black text-white">{item.title}</h3>
                                            <p className="mt-1 text-sm text-slate-400 leading-relaxed">{item.description}</p>
                                            {(item.actor_name || item.actor_email) ? (
                                                <p className="mt-2 text-xs text-slate-500">{item.actor_name || item.actor_email}</p>
                                            ) : null}
                                        </div>
                                        <span className="shrink-0 text-[11px] font-bold text-slate-500">{formatAdminDate(item.created_at)}</span>
                                    </div>
                                </button>
                            )) : (
                                <div className="rounded-3xl border border-white/10 bg-white/5 p-10 text-center">
                                    <Bell size={28} className="mx-auto text-slate-500" />
                                    <p className="mt-4 text-sm font-bold text-slate-400">Aucune nouveauté récente.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Delete user confirmation modal */}
            {detailUser && (
                <div className="fixed inset-0 z-50 flex">
                    <div className="flex-1 bg-black/50 backdrop-blur-sm" onClick={() => setDetailUser(null)} />
                    <div className="w-full max-w-lg bg-background border-l border-white/10 overflow-y-auto flex flex-col shadow-2xl">
                        <div className="flex items-start justify-between p-5 border-b border-white/10 sticky top-0 bg-background z-10">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary font-black shrink-0">
                                    {(detailUser.name || '?').charAt(0).toUpperCase()}
                                </div>
                                <div>
                                    <div className="font-black text-white">{detailUser.name}</div>
                                    <div className="text-xs text-slate-400">{detailUser.email}</div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                                        <span>{detailUser.phone || 'Téléphone non renseigné'}</span>
                                        <span>·</span>
                                        <span>{detailUser.role === 'supplier' ? 'Fournisseur' : (detailUser.business_type || 'Type non renseigné')}</span>
                                    </div>
                                </div>
                            </div>
                            <button onClick={() => setDetailUser(null)} className="text-slate-500 hover:text-white p-1"><X size={18} /></button>
                        </div>
                        {/* Drawer tabs */}
                        <div className="flex border-b border-white/10 px-4 gap-1 bg-background sticky top-[73px] z-10">
                            {([['info', 'Infos'], ['history', 'Historique'], ['flags', 'Feature flags'], ['limits', 'Limites']] as const).map(([id, label]) => (
                                <button key={id} onClick={() => setDrawerTab(id)} className={`px-4 py-3 text-xs font-black uppercase tracking-widest transition-all border-b-2 ${drawerTab === id ? 'border-primary text-white' : 'border-transparent text-slate-500 hover:text-white'}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        {detailLoading ? (
                            <div className="flex-1 flex items-center justify-center text-slate-500 text-sm">Chargement...</div>
                        ) : detailData ? (
                            <div className="p-5 space-y-5">
                                {/* Feature flags tab */}
                                {drawerTab === 'history' && <AdminUserHistory userId={detailUser.user_id} detail={detailData} />}
                                {drawerTab === 'flags' && (() => {
                                    const FLAG_DEFS = [
                                        { key: 'web_access', label: 'Accès web', desc: 'Accès au dashboard web même sans plan enterprise' },
                                        { key: 'ai_features', label: 'Features IA', desc: 'Activer les features IA Enterprise' },
                                        { key: 'extra_stores', label: 'Boutiques illimitées', desc: 'Pas de limite sur le nombre de boutiques' },
                                        { key: 'beta_features', label: 'Beta features', desc: 'Accès aux features en cours de développement' },
                                        { key: 'unlimited_products', label: 'Produits illimités', desc: 'Désactiver la limite produits du plan' },
                                        { key: 'priority_support', label: 'Support prioritaire', desc: 'Tickets traités en priorité' },
                                    ];
                                    return (
                                        <div className="space-y-3">
                                            <p className="text-xs text-slate-500">Ces flags s'appliquent <strong className="text-slate-300">par-dessus</strong> le plan. Utile pour les comptes VIP, tests, ou exceptions commerciales.</p>
                                            {FLAG_DEFS.map(f => (
                                                <div key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-bold text-white">{f.label}</div>
                                                        <div className="text-[10px] text-slate-500">{f.desc}</div>
                                                    </div>
                                                    <button
                                                        onClick={() => setLocalFlags(prev => ({ ...prev, [f.key]: !prev[f.key] }))}
                                                        className={`shrink-0 w-11 h-6 rounded-full transition-all relative ${localFlags[f.key] ? 'bg-primary' : 'bg-slate-700'}`}
                                                    >
                                                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${localFlags[f.key] ? 'translate-x-5' : 'translate-x-0'}`} />
                                                    </button>
                                                </div>
                                            ))}
                                            <Button variant="primary" size="md" onClick={handleSaveFlags} disabled={flagsSaving} className="w-full mt-2 uppercase tracking-widest">
                                                {flagsSaving ? 'Enregistrement...' : 'Enregistrer les flags'}
                                            </Button>
                                        </div>
                                    );
                                })()}

                                {/* Custom limits tab */}
                                {drawerTab === 'limits' && (() => {
                                    const LIMIT_DEFS = [
                                        { key: 'max_stores', label: 'Boutiques max', placeholder: 'ex: 5' },
                                        { key: 'max_users', label: 'Utilisateurs max', placeholder: 'ex: 20' },
                                        { key: 'ai_calls_monthly', label: 'Appels IA / mois', placeholder: 'ex: 500' },
                                        { key: 'max_products', label: 'Produits max', placeholder: 'ex: 10000' },
                                        { key: 'max_customers', label: 'Clients max', placeholder: 'ex: 5000' },
                                    ];
                                    return (
                                        <div className="space-y-3">
                                            <p className="text-xs text-slate-500">Laisser vide = utiliser les limites par défaut du plan. Une valeur ici <strong className="text-slate-300">remplace</strong> la limite du plan.</p>
                                            {LIMIT_DEFS.map(l => (
                                                <div key={l.key} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                                                    <label className="text-[10px] uppercase tracking-widest text-slate-500 block mb-1">{l.label}</label>
                                                    <input
                                                        type="number"
                                                        value={localLimits[l.key] || ''}
                                                        onChange={e => setLocalLimits(prev => ({ ...prev, [l.key]: e.target.value }))}
                                                        placeholder={l.placeholder}
                                                        className="w-full bg-transparent text-white text-sm font-bold focus:outline-none placeholder:text-slate-600"
                                                    />
                                                </div>
                                            ))}
                                            <Button variant="primary" size="md" onClick={handleSaveLimits} disabled={limitsSaving} className="w-full mt-2 uppercase tracking-widest">
                                                {limitsSaving ? 'Enregistrement...' : 'Enregistrer les limites'}
                                            </Button>
                                        </div>
                                    );
                                })()}

                                {/* Info tab */}
                                {drawerTab === 'info' && myAccess?.is_superadmin && detailUser.role && !['supplier', 'staff'].includes(detailUser.role) && !detailUser.parent_user_id ? (
                                    <AdminPlanCard
                                        userId={detailUser.user_id}
                                        account={detailData.account}
                                        showToast={showToast}
                                        onChanged={(plan) => {
                                            setDetailData((current: any) => (current ? { ...current, account: { ...(current.account || {}), plan, subscription_status: 'active', plan_source: 'admin_manual' } } : current));
                                            setDetailUser((current: any) => (current ? { ...current, plan } : current));
                                            setUsers((prev: any[]) => prev.map((u: any) => (u.user_id === detailUser.user_id ? { ...u, plan } : u)));
                                        }}
                                    />
                                ) : null}
                                {drawerTab === 'info' && myAccess?.is_superadmin && detailUser.role && !['supplier', 'staff'].includes(detailUser.role) && !detailUser.parent_user_id ? (
                                    <AdminBoxtalPilotCard
                                        userId={detailUser.user_id}
                                        account={detailData.account}
                                        showToast={showToast}
                                        onChanged={(enabled) => setDetailData((current: any) => (current ? { ...current, account: { ...(current.account || {}), boxtal_sandbox_pilot_allowed: enabled } } : current))}
                                    />
                                ) : null}
                                {drawerTab === 'info' && myAccess?.is_superadmin && detailUser.role && !['supplier', 'staff'].includes(detailUser.role) && !detailUser.parent_user_id ? (
                                    <AdminStripePilotCard
                                        userId={detailUser.user_id}
                                        account={detailData.account}
                                        showToast={showToast}
                                        onChanged={(enabled) => setDetailData((current: any) => (current ? { ...current, account: { ...(current.account || {}), ecommerce_stripe_test_pilot_allowed: enabled } } : current))}
                                    />
                                ) : null}
                                {drawerTab === 'info' && detailUser.role && !['supplier', 'staff', 'admin', 'superadmin'].includes(detailUser.role) && !detailUser.parent_user_id
                                    && (myAccess?.is_superadmin || myAccess?.scopes?.includes('accounts')) ? (
                                    <AdminDataMigrationCard
                                        userId={detailUser.user_id}
                                        merchantName={detailUser.name || detailUser.email}
                                        stores={detailData.stores || []}
                                        showToast={showToast}
                                        onChanged={() => {
                                            void adminApi.getUserDetail(detailUser.user_id).then(setDetailData).catch(() => {});
                                        }}
                                    />
                                ) : null}
                                {drawerTab === 'info' && myAccess?.is_superadmin && detailUser.role && !['supplier', 'staff'].includes(detailUser.role) && !detailUser.parent_user_id ? (
                                    <AdminTapToPayPilotCard
                                        userId={detailUser.user_id}
                                        account={detailData.account}
                                        showToast={showToast}
                                        onChanged={(enabled) => setDetailData((current: any) => (current ? { ...current, account: { ...(current.account || {}), tap_to_pay_pilot_allowed: enabled } } : current))}
                                    />
                                ) : null}
                                {drawerTab === 'info' && detailUser.role && !['supplier', 'staff', 'admin', 'superadmin'].includes(detailUser.role) && !detailUser.parent_user_id
                                    && (myAccess?.is_superadmin || myAccess?.scopes?.includes('finance')) ? (
                                    <AdminTrialExtensionCard
                                        userId={detailUser.user_id}
                                        account={detailData.account}
                                        showToast={showToast}
                                        onExtended={(trialEndsAt) => setDetailData((current: any) => (current ? { ...current, account: { ...(current.account || {}), trial_ends_at: trialEndsAt, subscription_status: 'active' } } : current))}
                                    />
                                ) : null}
                                {drawerTab === 'info' && myAccess?.is_superadmin && detailUser.role ? (
                                    <AdminAccessCard
                                        user={detailUser}
                                        catalog={myAccess.catalog}
                                        showToast={showToast}
                                        onChanged={(update) => setDetailUser((current: any) => (current ? { ...current, ...update } : current))}
                                    />
                                ) : null}
                                {drawerTab === 'info' && <><div className="grid grid-cols-2 gap-3">
                                    {[
                                        { label: 'Plan', value: <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${PLAN_COLORS[detailData.account?.plan || detailUser.plan] || PLAN_COLORS.starter}`}>{detailData.account?.plan || detailUser.plan || 'starter'}</span> },
                                        { label: 'Statut abo.', value: detailData.account?.subscription_status || '—' },
                                        { label: 'Boutiques', value: detailData.stores?.length ?? 0 },
                                        { label: 'Produits', value: detailData.product_count ?? 0 },
                                        { label: 'Ventes', value: detailData.sales_count ?? 0 },
                                        { label: 'CA total', value: `${(detailData.sales_total || 0).toLocaleString('fr-FR')} F` },
                                        { label: 'Calls IA', value: detailData.ai_calls ?? 0 },
                                        { label: 'Pays', value: detailUser.country_code || '—' },
                                    ].map(item => (
                                        <div key={item.label} className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] uppercase tracking-widest text-slate-500">{item.label}</div>
                                            <div className="mt-1 text-sm font-bold text-white">{item.value}</div>
                                        </div>
                                    ))}
                                </div>
                                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                    <div className="text-[10px] uppercase tracking-widest text-slate-500">Versions de l’application mobile</div>
                                    <div className="mt-2 grid grid-cols-2 gap-3">
                                        {(['android', 'ios'] as const).map(platform => {
                                            const appVersion = getUserAppVersion(detailData.user || detailUser, platform);
                                            return (
                                                <div key={platform} className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2">
                                                    <div className="text-[10px] font-bold uppercase text-slate-500">{platform === 'ios' ? 'iOS' : 'Android'}</div>
                                                    <div className="mt-1 text-sm font-bold text-white">{appVersion?.version || 'Non remontée'}</div>
                                                    <div className="mt-1 text-[10px] text-slate-500">
                                                        {appVersion?.reportedAt ? `Dernière remontée : ${formatAdminDate(appVersion.reportedAt)}` : 'Aucune version reçue'}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                <AccountModulesCard
                                    userId={detailUser.user_id}
                                    view={detailData.modules || null}
                                    onChange={(modules) => setDetailData((prev: any) => (prev ? { ...prev, modules } : prev))}
                                    showToast={showToast}
                                />
                                {detailData.onboarding_guide && (
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="text-[10px] uppercase tracking-widest text-slate-500">Guide de démarrage (mobile)</div>
                                                <div className="mt-1 text-sm font-bold text-white">{detailData.onboarding_guide.status_label}</div>
                                                {detailData.onboarding_guide.step_label && (
                                                    <div className="mt-0.5 text-xs text-slate-400">Dernière étape : {detailData.onboarding_guide.step_label}</div>
                                                )}
                                                <div className="mt-0.5 text-xs text-slate-500">
                                                    {detailData.onboarding_guide.finished_at
                                                        ? `Fini le ${formatAdminDate(detailData.onboarding_guide.finished_at)}`
                                                        : detailData.onboarding_guide.started_at
                                                            ? `Commencé le ${formatAdminDate(detailData.onboarding_guide.started_at)}`
                                                            : 'Pas encore commencé'}
                                                    {detailData.onboarding_guide.relaunch_count > 0 ? ` · relancé ${detailData.onboarding_guide.relaunch_count} fois` : ''}
                                                </div>
                                            </div>
                                            {detailData.onboarding_guide.can_relaunch && detailData.onboarding_guide.status !== 'pending' && (
                                                <button onClick={handleRelaunchGuide} disabled={guideRelaunching} className="shrink-0 px-3 py-1.5 rounded-lg bg-primary/15 border border-primary/30 text-primary text-xs font-bold hover:bg-primary/25 disabled:opacity-50 transition-all">
                                                    {guideRelaunching ? 'Relance...' : 'Relancer le guide'}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {detailData.fiscal_ledger && (
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2.5">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="text-[10px] uppercase tracking-widest text-slate-500">Registre fiscal des ventes</div>
                                                <div className="mt-0.5 text-xs text-slate-400">
                                                    {detailData.fiscal_ledger.signed_hmac ? 'Signature HMAC active' : 'Signature HMAC absente'}
                                                    {' · '}
                                                    {detailData.fiscal_ledger.stores?.length || 0} boutique(s)
                                                </div>
                                            </div>
                                            <button
                                                onClick={async () => {
                                                    setFiscalVerifyingUser(true);
                                                    try {
                                                        const data = await adminApi.verifyUserFiscalLedger(detailUser.user_id);
                                                        setFiscalVerifyResult({ userId: detailUser.user_id, data });
                                                        showToast(data.ok ? 'Registre fiscal intact.' : 'Anomalie détectée dans le registre fiscal.', data.ok ? 'success' : 'error');
                                                    } catch {
                                                        showToast("Impossible de contrôler le registre fiscal.", 'error');
                                                    } finally {
                                                        setFiscalVerifyingUser(false);
                                                    }
                                                }}
                                                disabled={fiscalVerifyingUser}
                                                className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 disabled:opacity-50 transition-all"
                                            >
                                                {fiscalVerifyingUser ? 'Contrôle...' : "Contrôler l'intégrité"}
                                            </button>
                                        </div>
                                        {detailData.fiscal_ledger.stores?.length > 0 && (
                                            <div className="space-y-1">
                                                {detailData.fiscal_ledger.stores.map((fs: any) => (
                                                    <div key={fs.store_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/40 px-2.5 py-1.5 text-xs">
                                                        <span className="text-white font-semibold truncate">
                                                            {fs.store_name}
                                                            {fs.country_code ? <span className="ml-1.5 text-[10px] text-slate-400">({fs.country_code})</span> : null}
                                                        </span>
                                                        <span className="text-slate-400">
                                                            {fs.entries} inscr. · {fs.closures} clôture(s) · {fs.events} JET
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        {fiscalVerifyResult && fiscalVerifyResult.userId === detailUser.user_id && (
                                            <div className={`rounded-lg border px-2.5 py-2 text-xs ${fiscalVerifyResult.data.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/30 bg-rose-500/10 text-rose-200'}`}>
                                                {fiscalVerifyResult.data.ok
                                                    ? 'Toutes les boutiques contrôlées sont intègres.'
                                                    : (fiscalVerifyResult.data.stores || [])
                                                        .filter((st: any) => !st.ok)
                                                        .map((st: any) => `${st.store_name} : ${st.problems?.length || 0} anomalie(s)`)
                                                        .join(' · ')}
                                            </div>
                                        )}
                                    </div>
                                )}
                                {detailData.pos_hardware_summary && (
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="text-[10px] uppercase tracking-widest text-slate-500">
                                                Matériel caisse &amp; Conformité
                                                {detailData.pos_hardware_summary.store_name ? ` · ${detailData.pos_hardware_summary.store_name}` : ''}
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                                            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2">
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Imprimante thermique</div>
                                                <div className="mt-1 font-semibold text-white">
                                                    {detailData.pos_hardware_summary.thermal_printer?.enabled
                                                        ? `Activée · ${String(detailData.pos_hardware_summary.thermal_printer.connection_type || 'system').toUpperCase()} ${detailData.pos_hardware_summary.thermal_printer.paper_width || 80} mm`
                                                        : 'Désactivée'}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    Tiroir-caisse RJ11 : {detailData.pos_hardware_summary.thermal_printer?.cash_drawer_enabled ? 'oui' : 'non'}
                                                </div>
                                            </div>
                                            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2">
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Balances &amp; Douchette</div>
                                                <div className="mt-1 font-semibold text-white">
                                                    {detailData.pos_hardware_summary.scale_barcodes?.enabled ? 'Balances EAN-13 actives' : 'Balances désactivées'}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    Douchette par défaut : {detailData.pos_hardware_summary.scale_barcodes?.default_scanner_gun ? 'oui' : 'non'}
                                                </div>
                                            </div>
                                            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2">
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Tap to Pay NFC</div>
                                                <div className="mt-1 font-semibold text-white">
                                                    {detailData.pos_hardware_summary.tap_to_pay?.eligible
                                                        ? detailData.pos_hardware_summary.tap_to_pay?.ready
                                                            ? 'Prêt sur mobile'
                                                            : detailData.pos_hardware_summary.tap_to_pay?.reason_code === 'disabled_by_merchant'
                                                                ? 'Coupé par la boutique'
                                                                : detailData.pos_hardware_summary.tap_to_pay?.reason_code === 'store_address_required'
                                                                    ? 'Adresse manquante'
                                                                    : detailData.pos_hardware_summary.tap_to_pay?.reason_code === 'tap_to_pay_platform_disabled'
                                                                        ? 'Suspendu plateforme'
                                                                        : 'À finaliser (Stripe)'
                                                        : 'Non éligible (hors zone euro / EUR)'}
                                                </div>
                                                {detailData.pos_hardware_summary.tap_to_pay?.eligible && (
                                                    <div className="text-[10px] text-slate-400">
                                                        {detailData.pos_hardware_summary.tap_to_pay?.sales_count || 0} vente(s) · {Number(detailData.pos_hardware_summary.tap_to_pay?.volume_eur || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                                                    </div>
                                                )}
                                            </div>
                                            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2">
                                                <div className="text-[10px] font-bold uppercase text-slate-500">Exports &amp; Facturation</div>
                                                <div className="mt-1 font-semibold text-white">
                                                    Standard : {String(detailData.pos_hardware_summary.accounting?.recommended_standard || 'standard').toUpperCase()}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    Factur-X UE : {detailData.pos_hardware_summary.accounting?.facturx_eligible ? 'applicable' : 'hors périmètre'}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {detailData.stores?.length > 0 && (
                                    <div>
                                        <div className="text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Boutiques</div>
                                        <div className="space-y-1">
                                            {detailData.stores.map((s: any) => (
                                                <div key={s.store_id} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
                                                    <span className="text-white font-semibold">{s.name}</span>
                                                    <span className="text-[10px] text-slate-500 font-mono">{s.store_id?.slice(-8)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {detailData.recent_activity?.length > 0 && (
                                    <div>
                                        <div className="text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Activité récente</div>
                                        <div className="space-y-1">
                                            {detailData.recent_activity.map((a: any, i: number) => (
                                                <div key={i} className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-white/5">
                                                    <span className="text-slate-300">{a.action}</span>
                                                    <span className="text-slate-500">{a.module}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
	                                {detailData.system_messages?.length > 0 && (
	                                    <div>
	                                        <div className="text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Messages système envoyés</div>
	                                        <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-1 pr-1">
	                                            {detailData.system_messages.map((message: any) => (
	                                                <div key={message.delivery_id || `${message.scenario}-${message.created_at}`} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs">
	                                                    <div className="flex items-start justify-between gap-3">
	                                                        <div className="min-w-0">
	                                                            <div className="font-bold text-white truncate">{message.title || 'Message système'}</div>
	                                                            <div className="mt-0.5 text-slate-400 truncate">{message.body || 'Aucun contenu enregistré'}</div>
	                                                        </div>
	                                                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black uppercase border ${message.status === 'sent' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'}`}>
	                                                            {message.status === 'sent' ? 'Envoyé' : 'Échec'}
	                                                        </span>
	                                                    </div>
	                                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
	                                                        <span>{message.channel === 'push' ? 'Push' : 'Email'}</span>
	                                                        <span>{message.scenario || 'activation'}</span>
	                                                        <span>{message.milestone || '—'}</span>
	                                                        <span>{formatAdminDate(message.created_at)}</span>
	                                                    </div>
	                                                </div>
	                                            ))}
	                                        </div>
	                                    </div>
	                                )}
	                                <div>
                                    <div className="text-xs font-black uppercase tracking-widest text-slate-500 mb-2">
                                        Timeline ({userTimelineLoading ? '...' : userTimeline.length} entrées)
                                    </div>
                                    {userTimelineLoading ? (
                                        <div className="text-center py-4 text-slate-600 text-xs">Chargement...</div>
                                    ) : userTimeline.length === 0 ? (
                                        <div className="text-xs text-slate-600 px-3 py-2 rounded-xl bg-white/5">Aucune activité enregistrée.</div>
                                    ) : (
                                        <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-1 pr-1">
                                            {userTimeline.map((log: any, i: number) => (
                                                <div key={i} className="flex items-start gap-2 text-xs px-3 py-2 rounded-xl bg-white/5">
                                                    <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-primary/10 text-primary">{log.module || '—'}</span>
                                                    <span className="text-slate-300 flex-1 truncate">{log.action || log.event || '—'}</span>
                                                    <span className="shrink-0 text-slate-600 whitespace-nowrap">{formatAdminDate(log.created_at || log.timestamp)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {detailUser.admin_note && (
                                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-200">
                                        <div className="text-[10px] uppercase tracking-widest text-amber-500 mb-1">Note interne</div>
                                        {detailUser.admin_note}
                                    </div>
                                )}
                                <div className="flex gap-2 pt-2">
                                    <button onClick={() => openUserCommunication(detailUser)} className="flex-1 px-3 py-2 rounded-xl border border-sky-500/20 bg-sky-500/10 text-sky-300 text-xs font-bold">
                                        Notifier
                                    </button>
                                    <button onClick={() => { setNoteModalUser(detailUser); setNoteText(detailUser.admin_note || ''); }} className="flex-1 px-3 py-2 rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-300 text-xs font-bold">
                                        Note interne
                                    </button>
                                    <button onClick={() => handleToggleUser(detailUser.user_id, detailUser.is_active !== false)} className="flex-1 px-3 py-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300 text-xs font-bold">
                                        {detailUser.is_active !== false ? 'Bannir' : 'Réactiver'}
                                    </button>
                                </div>
                                </>}
                            </div>
                        ) : (
                            <div className="flex-1 flex items-center justify-center text-slate-600 text-sm">Impossible de charger les détails.</div>
                        )}
                    </div>
                </div>
            )}

            <Modal
                isOpen={!!noteModalUser}
                onClose={() => setNoteModalUser(null)}
                title={`Note interne — ${noteModalUser?.name || ''}`}
                description="Visible uniquement par les admins. Non communiquée à l'utilisateur."
                footer={(
                    <>
                        <Button variant="secondary" onClick={() => setNoteModalUser(null)}>Annuler</Button>
                        <Button variant="primary" onClick={handleSaveNote}>Enregistrer</Button>
                    </>
                )}
            >
                <textarea
                    value={noteText}
                    onChange={e => setNoteText(e.target.value)}
                    rows={4}
                    placeholder="Ex. : client VIP, en attente de paiement, appel prévu le 15/04…"
                    className={textareaClass}
                    autoFocus
                />
            </Modal>

            <Modal
                isOpen={!!confirmDeleteUser}
                onClose={() => setConfirmDeleteUser(null)}
                title="Supprimer ce compte"
                footer={(
                    <>
                        <Button variant="secondary" onClick={() => setConfirmDeleteUser(null)}>Annuler</Button>
                        <Button variant="danger" onClick={handleDeleteUser} loading={!!deletingUser}>
                            {deletingUser ? 'Suppression…' : 'Supprimer définitivement'}
                        </Button>
                    </>
                )}
            >
                <p className="text-slate-400 text-sm mb-2">
                    Cette action est <span className="text-red-400 font-bold">irréversible</span>. Toutes les données seront supprimées :
                </p>
                <ul className="text-xs text-slate-500 mb-4 list-disc list-inside">
                    <li>Produits, ventes, clients, dépenses</li>
                    <li>Boutiques, alertes, fournisseurs</li>
                    <li>Sous-utilisateurs (staff)</li>
                </ul>
                <div className="bg-white/5 rounded-xl p-3">
                    <p className="text-white font-bold text-sm">{confirmDeleteUser?.name}</p>
                    <p className="text-slate-500 text-xs">{confirmDeleteUser?.email}</p>
                </div>
            </Modal>

            <header className="flex flex-col gap-4 lg:flex-row lg:justify-between lg:items-center mb-10">
                <div>
                    <h1 className="text-3xl font-black text-white mb-1 uppercase tracking-tighter">Backoffice Admin</h1>
                    <p className="text-slate-400 text-sm">Supervision globale du système Stockman.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <AdminGlobalSearch onOpenUser={openUserDetail} onOpenSection={(section) => setActiveSection(section as AdminSection)} />
                    <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-bold uppercase tracking-widest ${['ok', 'online', 'healthy'].includes(String(healthSummary.status || '')) ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-400'}`}>
                        <Activity size={16} />
                        {['ok', 'online', 'healthy'].includes(String(healthSummary.status || '')) ? 'Opérationnel' : 'Erreur'}
                    </div>
                    <button onClick={() => {
                        if (activeSection === 'subscriptions' || activeSection === 'finance') loadSubscriptions();
                        else if (activeSection === 'notifications') loadAdminNotifications();
                        else if (activeSection === 'demos') loadDemos();
                        else if (activeSection === 'users') loadUsers();
                        else if (activeSection === 'stores' || activeSection === 'products' || activeSection === 'catalog') setSectionRefreshTick((current) => current + 1);
                        else if (activeSection === 'disputes') loadDisputes();
                        else if (activeSection === 'security') loadSecurity();
                        else if (activeSection === 'support') loadTickets();
                        else if (activeSection === 'broadcast') loadBroadcastHistory();
                        else if (activeSection === 'legal') loadLegalDocuments();
                        else if (activeSection === 'crm') loadCrmCustomers();
                        else if (activeSection === 'leads') {
                            setLeadsLoading(true);
                            adminApi.getLeads().then(r => { setLeadContacts(r.contacts || []); setLeadSubscribers(r.subscribers || []); }).catch(() => {}).finally(() => setLeadsLoading(false));
                        }
                        else if (activeSection === 'ai_usage') loadAiUsage();
                        else if (activeSection === 'logs') loadLogs();
                        else if (activeSection === 'mrr') loadMrr();
                        else if (activeSection === 'retention') loadRetention();
                        else if (activeSection === 'monitoring') loadApiHealth();
                        else loadInitialData();
                    }} className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all">
                        <RefreshCw size={18} />
                    </button>
                    <button
                        onClick={() => {
                            setNotificationsOpen(true);
                            loadAdminNotifications();
                        }}
                        className="relative p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all"
                    >
                        <Bell size={18} />
                        {adminNotifications.unread > 0 ? (
                            <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                                {adminNotifications.unread > 99 ? '99+' : adminNotifications.unread}
                            </span>
                        ) : null}
                    </button>
                </div>
            </header>

            {accessError ? (
                <div className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm font-bold text-rose-200">
                    <span>Impossible de vérifier vos droits d’accès. Les sections sensibles restent masquées.</span>
                    <button onClick={loadMyAccess} className="rounded-lg bg-white/10 px-3 py-1.5 text-white">Réessayer</button>
                </div>
            ) : null}

            {/* Nav Tabs : rien de sensible tant que les droits ne sont pas confirmés. */}
            <div className="flex gap-2 mb-8 overflow-x-auto pb-2">
                {tabs.filter(tab => Boolean(myAccess) && (!myAccess?.sections || myAccess.sections.includes(tab.id))).map(tab => {
                    const badgeCount = Number(adminNotifications.badges?.[tab.id] || 0);
                    return (
                    <button
                        key={tab.id}
                        onClick={() => setActiveSection(tab.id as AdminSection)}
                        className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all whitespace-nowrap border ${activeSection === tab.id ? 'bg-primary text-white border-primary shadow-lg shadow-primary/20' : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white'}`}
                    >
                        <tab.icon size={16} />
                        {tab.label}
                        {badgeCount > 0 ? (
                            <span className={`${activeSection === tab.id ? 'bg-white text-primary' : 'bg-rose-500 text-white'} ml-1 min-w-5 rounded-full px-1.5 py-0.5 text-[10px] font-black`}>
                                {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                        ) : null}
                    </button>
                )})}
            </div>

            {activeSection === 'activation_stats' && <AdminActivationStatsPanel showToast={showToast} onOpenUser={openUserDetail} />}

            {activeSection === 'audit' && <AdminAuditPanel onOpenUser={openUserDetail} />}

            {activeSection === 'team' && <AdminTeamPanel onOpenUser={openUserDetail} />}

            {activeSection === 'notifications' && (
                <div className="space-y-5">
                    <div className="flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
                        <button
                            type="button"
                            onClick={() => setNotificationsSubTab('feed')}
                            className={`rounded-xl px-4 py-2 text-xs font-black tracking-wide transition-all cursor-pointer ${
                                notificationsSubTab === 'feed'
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            Centre de notifications{adminNotifications.unread > 0 ? ` (${adminNotifications.unread})` : ''}
                        </button>
                        <button
                            type="button"
                            onClick={() => setNotificationsSubTab('alerts')}
                            className={`rounded-xl px-4 py-2 text-xs font-black tracking-wide transition-all cursor-pointer ${
                                notificationsSubTab === 'alerts'
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            Réglages &amp; Alertes (E-mail / Push)
                        </button>
                    </div>

                    {notificationsSubTab === 'alerts' ? (
                        <AdminAlertsPanel showToast={showToast} />
                    ) : (
                        <div className="glass-card overflow-hidden">
                            <div className="p-5 border-b border-white/5 bg-white/5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                                <div>
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">
                                        Centre de notifications admin ({adminNotifications.unread} non lue{adminNotifications.unread > 1 ? 's' : ''} · {adminNotifications.total} sur 30 j)
                                    </h3>
                                    <p className="mt-1 text-xs text-slate-400">
                                        Cliquez sur une catégorie ci-dessous pour la marquer comme lue.
                                    </p>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        onClick={loadAdminNotifications}
                                        className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10"
                                    >
                                        Actualiser
                                    </button>
                                    <Button variant="primary" size="sm"
                                        onClick={() => markAdminNotificationsRead('all')}
                                        disabled={adminNotifications.unread === 0}
                                        className="text-xs uppercase tracking-widest"
                                    >
                                        Tout marquer comme lu
                                    </Button>
                                </div>
                            </div>
                            <div className="p-4 grid gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border-b border-white/5">
                                {['users', 'support', 'disputes', 'stores', 'demos', 'broadcast'].map(section => (
                                    <button
                                        key={section}
                                        onClick={() => markAdminNotificationsRead(section)}
                                        className="rounded-xl border border-white/10 bg-white/5 p-3.5 text-left hover:bg-white/10 transition-colors"
                                    >
                                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{formatAdminNotificationSection(section)}</p>
                                        <p className="mt-1.5 text-xl font-black text-white">{adminNotifications.badges?.[section] || 0}</p>
                                        <p className="mt-0.5 text-[11px] text-slate-500">{adminNotifications.totals?.[section] || 0} récent(s)</p>
                                    </button>
                                ))}
                            </div>
                            <div className="divide-y divide-white/5">
                                {adminNotifications.items.length > 0 ? adminNotifications.items.map((item: any) => (
                                    <div key={item.id} className={`p-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between ${item.read ? 'hover:bg-white/5' : 'bg-primary/10'}`}>
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${adminNotificationTone(item.severity)}`}>
                                                    {formatAdminNotificationSection(item.section)}
                                                </span>
                                                {!item.read ? <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white">Nouveau</span> : null}
                                                <span className="text-xs text-slate-500">{formatAdminDate(item.created_at)}</span>
                                            </div>
                                            <h4 className="mt-3 text-white font-black">{item.title}</h4>
                                            <p className="mt-1 text-sm text-slate-400">{item.description}</p>
                                            {(item.actor_name || item.actor_email) ? (
                                                <p className="mt-2 text-xs text-slate-500">{item.actor_name || item.actor_email}</p>
                                            ) : null}
                                        </div>
                                        <button
                                            onClick={() => setActiveSection(item.section as AdminSection)}
                                            className="self-start md:self-center rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10"
                                        >
                                            Ouvrir
                                        </button>
                                    </div>
                                )) : (
                                    <div className="p-16 text-center text-slate-500 text-sm">Aucune notification récente.</div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* -- OVERVIEW -- */}
            {activeSection === 'overview' && (
                <div className="space-y-8">
                    <AdminTodayPanel onOpenUser={openUserDetail} onOpenSection={(section) => setActiveSection(section as AdminSection)} />

                    {/* KPI Row 1 */}
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                        <KpiCard label="Shopkeepers" value={statsSummary.users_by_role.shopkeeper || 0} icon={Users} tone="bg-primary" hint={`+${statsSummary.signups_today || 0} aujourd'hui`} />
                        <KpiCard label="CA Global (30j)" value={`${(statsSummary.revenue_month || 0).toLocaleString()} F`} icon={TrendingUp} tone="bg-emerald-500" hint={`Aujourd'hui : ${(statsSummary.revenue_today || 0).toLocaleString()} F`} />
                        <KpiCard label="Tickets Ouverts" value={statsSummary.open_tickets || 0} icon={MessageSquare} tone="bg-amber-500" hint="Support en cours" />
                        <KpiCard label="Pays Couverts" value={Object.keys(statsSummary.users_by_country || {}).length} icon={Globe} tone="bg-blue-400" hint={`${statsSummary.recent_signups || 0} inscrits (7j)`} />
                    </div>

                    {/* KPI Row 2 — Plans & Trials */}
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                        <KpiCard label="Enterprise" value={statsSummary.users_by_plan.enterprise || 0} icon={Crown} tone="bg-purple-500" hint="Comptes actifs" />
                        <KpiCard label="Pro" value={statsSummary.users_by_plan.pro || 0} icon={Zap} tone="bg-blue-500" hint="Comptes actifs" />
                        <KpiCard label="Starter" value={statsSummary.users_by_plan.starter || 0} icon={Package} tone="bg-emerald-500" hint="Comptes actifs" />
                        <KpiCard
                            label="Trials expirant (7j)"
                            value={statsSummary.trials_expiring_soon || 0}
                            icon={Clock}
                            tone={statsSummary.trials_expiring_soon > 0 ? 'bg-rose-500' : 'bg-slate-500'}
                            hint="Relance recommandée"
                        />
                    </div>

                    <div className="glass-card p-6 border border-amber-500/10 bg-gradient-to-br from-amber-500/10 via-transparent to-rose-500/5">
                        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between mb-5">
                            <div>
                                <p className="text-[11px] font-black uppercase tracking-[0.24em] text-amber-300">À traiter maintenant</p>
                                <h3 className="mt-2 text-xl font-black text-white tracking-tight">File d’actions admin</h3>
                                <p className="mt-1 text-sm text-slate-400">Les raccourcis pointent vers les sections opérationnelles existantes.</p>
                            </div>
                            <button
                                onClick={() => {
                                    void loadUsers();
                                    void loadStores();
                                    void loadSubscriptions();
                                    void loadSecurity();
                                    void loadTickets();
                                }}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10"
                            >
                                <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
                                Actualiser les détails
                            </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                            <ActionCard title="Tickets ouverts" value={adminActionQueue.ticketsOpen} detail="Demandes support à traiter" tone="border-amber-500/20 bg-amber-500/10 text-amber-200" onClick={() => setActiveSection('support')} />
                            <ActionCard title="Comptes à risque" value={adminActionQueue.accountsAtRisk} detail="Grâce, lecture seule ou abonnement expiré" tone="border-rose-500/20 bg-rose-500/10 text-rose-200" onClick={() => setActiveSection('subscriptions')} />
                            <ActionCard title="Essais à relancer" value={adminActionQueue.trialsExpiring} detail="Trials proches de l’échéance" tone="border-sky-500/20 bg-sky-500/10 text-sky-200" onClick={() => setActiveSection('finance')} />
                            <ActionCard title="Utilisateurs à cadrer" value={adminActionQueue.usersWithoutStore + adminActionQueue.inactiveUsers} detail="Sans boutique ou inactifs depuis plus de 30 jours" tone="border-violet-500/20 bg-violet-500/10 text-violet-200" onClick={() => setActiveSection('users')} />
                        </div>
                    </div>

                    {/* Géographie + Top Boutiques */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white mb-5 flex items-center gap-2 uppercase tracking-tighter">
                                <Globe size={18} className="text-primary" /> Distribution Géographique
                            </h3>
                            <div className="space-y-3">
                                {Object.entries(statsSummary.users_by_country || {})
                                    .sort(([, a]: any, [, b]: any) => b - a)
                                    .map(([country, count]: [string, any]) => (
                                        <div key={country} className="flex items-center gap-3">
                                            <span className="text-slate-400 w-10 text-sm font-bold font-mono">{country || ''}</span>
                                            <div className="flex-1 h-2 bg-white/5 rounded-full overflow-hidden">
                                                <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${(count / Math.max(1, ...(Object.values(statsSummary.users_by_country || {}) as number[]))) * 100}%` }} />
                                            </div>
                                            <span className="text-white font-black text-sm w-6 text-right">{count}</span>
                                        </div>
                                    ))}
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white mb-5 flex items-center gap-2 uppercase tracking-tighter">
                                <BarChart2 size={18} className="text-primary" /> Top Boutiques (CA)
                            </h3>
                            {(statsSummary.top_stores || []).length > 0 ? (
                                <div className="space-y-3">
                                    {statsSummary.top_stores.map((s: any, i: number) => (
                                        <div key={s.store_id} className="flex items-center gap-3">
                                            <span className="text-slate-600 font-black text-sm w-5">#{i + 1}</span>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-white font-bold text-sm truncate">{s.name}</p>
                                                <p className="text-slate-500 text-xs">{s.sales_count} ventes</p>
                                            </div>
                                            <span className="text-emerald-400 font-black text-sm">{s.revenue.toLocaleString()} F</span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-slate-600 text-sm text-center py-8">Aucune donnée de vente</p>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                        <KpiCard label="OTP envoyés" value={otpSummary.sent_today || 0} icon={Bell} tone="bg-indigo-500" hint="Aujourd'hui" />
                        <KpiCard label="OTP vérifiés" value={otpSummary.verified_today || 0} icon={CheckCircle2} tone="bg-emerald-500" hint="Aujourd'hui" />
                        <KpiCard label="Taux de vérification" value={`${onboardingSummary.verification_rate || 0}%`} icon={TrendingUp} tone="bg-sky-500" hint={`${onboardingSummary.verified_total || 0} vérifiés`} />
                        <KpiCard label="Temps moyen OTP" value={`${onboardingSummary.avg_minutes_to_verify || 0} min`} icon={Clock} tone="bg-violet-500" hint={`${onboardingSummary.window_days || 30} jours`} />
                    </div>

                    {onboardingSummary.guide && (() => {
                        const guide = onboardingSummary.guide;
                        const status = guide.by_status || {};
                        const stepList = (title: string, rows: any[], empty: string) => (
                            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">{title}</p>
                                {rows?.length ? (
                                    <div className="space-y-2">
                                        {rows.slice(0, 8).map((row: any) => (
                                            <div key={row.step} className="flex items-center justify-between gap-3 text-sm">
                                                <span className="text-slate-300 truncate">{row.label}</span>
                                                <strong className="text-white">{row.count}</strong>
                                            </div>
                                        ))}
                                    </div>
                                ) : <p className="text-sm text-slate-500">{empty}</p>}
                            </div>
                        );
                        return (
                            <div className="glass-card p-6">
                                <div className="mb-5">
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Guide de démarrage (mobile)</h3>
                                    <p className="mt-1 text-xs text-slate-400">Tous les comptes commerçants concernés depuis la mise en ligne du guide. Les étapes indiquent où les commerçants s'arrêtent.</p>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 mb-5">
                                    <KpiCard label="À faire" value={status.pending || 0} icon={Clock} tone="bg-slate-500" hint="Pas encore commencé" />
                                    <KpiCard label="En cours" value={status.active || 0} icon={Activity} tone="bg-blue-500" hint="Commencé, pas fini" />
                                    <KpiCard label="Terminés" value={status.completed || 0} icon={CheckCircle2} tone="bg-emerald-500" hint={`${guide.completion_rate || 0} % des guides commencés`} />
                                    <KpiCard label="Passés" value={status.skipped || 0} icon={X} tone="bg-amber-500" hint="Lien « Passer »" />
                                    <KpiCard label="Durée médiane" value={guide.median_minutes != null ? `${guide.median_minutes} min` : '—'} icon={Rocket} tone="bg-violet-500" hint="Guides terminés" />
                                    <KpiCard label="Non proposés" value={status.not_needed || 0} icon={Package} tone="bg-slate-600" hint="Produits déjà présents" />
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {stepList('Guides en cours : étape atteinte', guide.in_progress_by_step, 'Aucun guide en cours.')}
                                    {stepList('Guides passés : étape au moment de passer', guide.skipped_by_step, "Personne n'a passé le guide.")}
                                </div>
                            </div>
                        );
                    })()}

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white mb-5 uppercase tracking-tighter">Onboarding & conversion</h3>
                            <div className="grid grid-cols-2 gap-4 mb-5">
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Funnel</p>
                                    <div className="space-y-2 text-sm">
                                        <div className="flex items-center justify-between text-slate-300"><span>Comptes créés</span><strong className="text-white">{onboardingSummary.funnel.signup_completed || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>OTP envoyés</span><strong className="text-white">{onboardingSummary.funnel.otp_sent || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>OTP vérifiés</span><strong className="text-white">{onboardingSummary.funnel.otp_verified || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Premiers logins</span><strong className="text-white">{onboardingSummary.funnel.first_login || 0}</strong></div>
                                    </div>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Conversion</p>
                                    <div className="space-y-2 text-sm">
                                        <div className="flex items-center justify-between text-slate-300"><span>Comptes payants</span><strong className="text-white">{conversionSummary.paying_accounts || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Trials actifs</span><strong className="text-white">{conversionSummary.active_trials || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Trials à risque</span><strong className="text-white">{conversionSummary.trials_expiring_soon || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Taux global</span><strong className="text-emerald-400">{conversionSummary.conversion_rate || 0}%</strong></div>
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Par plan</p>
                                    <div className="space-y-2">
                                        {Object.entries(onboardingSummary.by_plan || {}).map(([plan, count]) => (
                                            <div key={plan} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{plan}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Par surface</p>
                                    <div className="space-y-2">
                                        {Object.entries(onboardingSummary.by_surface || {}).map(([surface, count]) => (
                                            <div key={surface} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{surface}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white mb-5 uppercase tracking-tighter">OTP & Enterprise</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Firebase</p>
                                    <div className="space-y-2 text-sm">
                                        <div className="flex items-center justify-between text-slate-300"><span>Envoyés</span><strong className="text-white">{otpSummary.providers.firebase?.sent || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Échecs d'envoi</span><strong className="text-white">{otpSummary.providers.firebase?.send_failed || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Expirés</span><strong className="text-white">{otpSummary.providers.firebase?.expired || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Taux</span><strong className="text-emerald-400">{otpSummary.providers.firebase?.verification_rate || 0}%</strong></div>
                                    </div>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Resend</p>
                                    <div className="space-y-2 text-sm">
                                        <div className="flex items-center justify-between text-slate-300"><span>Envoyés</span><strong className="text-white">{otpSummary.providers.resend?.sent || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Échecs d'envoi</span><strong className="text-white">{otpSummary.providers.resend?.send_failed || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Expirés</span><strong className="text-white">{otpSummary.providers.resend?.expired || 0}</strong></div>
                                        <div className="flex items-center justify-between text-slate-300"><span>Taux</span><strong className="text-emerald-400">{otpSummary.providers.resend?.verification_rate || 0}%</strong></div>
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Enterprise créés</p>
                                    <strong className="text-2xl text-white">{enterpriseSummary.created || 0}</strong>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">E-mails vérifiés</p>
                                    <strong className="text-2xl text-white">{enterpriseSummary.verified || 0}</strong>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Première vente</p>
                                    <strong className="text-2xl text-white">{enterpriseSummary.with_first_sale || 0}</strong>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Actives</p>
                                    <strong className="text-2xl text-white">{enterpriseSummary.activated || 0}</strong>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Inactifs J+1</p>
                                    <strong className="text-2xl text-amber-400">{enterpriseSummary.inactive_after_1d || 0}</strong>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-2">Inactifs J+7</p>
                                    <strong className="text-2xl text-rose-400">{enterpriseSummary.inactive_after_7d || 0}</strong>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* -- USERS -- */}
            {activeSection === 'finance' && (
                <div className="space-y-8">
                    <div className="glass-card p-6 bg-gradient-to-br from-emerald-500/10 via-transparent to-sky-500/10 border border-emerald-500/10">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                            <div>
                                <p className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-300">Pilotage financier</p>
                                <h2 className="mt-2 text-2xl font-black text-white tracking-tight">Vue finance admin</h2>
                                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
                                    Cette vue regroupe le revenu plateforme, la santé des abonnements, le recouvrement et les comptes à surveiller.
                                </p>
                            </div>
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">CA plateforme 30j</p>
                                    <p className="mt-1 text-lg font-black text-white">
                                        {financeSummary.paymentVolumePrimary
                                            ? formatAdminMoney(financeSummary.paymentVolumePrimary.amount, financeSummary.paymentVolumePrimary.currency)
                                            : '-'}
                                    </p>
                                </div>
                                <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Paiements 30j</p>
                                    <p className="mt-1 text-lg font-black text-white">{subscriptionOverview.payments_count_30d || 0}</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-4">
                        <KpiCard label="MRR principal" value={financeSummary.primaryMrr ? formatAdminMoney(financeSummary.primaryMrr.amount, financeSummary.primaryMrr.currency) : "-"} icon={TrendingUp} tone="bg-emerald-500" hint={financeSummary.primaryMrr?.currency || "Aucune devise"} />
                        <KpiCard label="ARR estime" value={financeSummary.primaryArr ? formatAdminMoney(financeSummary.primaryArr, financeSummary.primaryMrr?.currency) : "-"} icon={BarChart2} tone="bg-sky-500" hint="Projection annuelle" />
                        <KpiCard label="Comptes payants" value={subscriptionOverview.active_paid_accounts || 0} icon={Wallet} tone="bg-primary" hint="Actifs" />
                        <KpiCard label="Trials actifs" value={subscriptionOverview.active_trials || 0} icon={Clock} tone="bg-amber-500" hint={`${subscriptionOverview.trials_expiring_3d || 0} expirent sous 3 jours`} />
                        <KpiCard label="Panier paiement" value={financeSummary.averagePaymentValue !== null ? formatAdminMoney(financeSummary.averagePaymentValue, financeSummary.paymentVolumePrimary?.currency) : "-"} icon={CreditCard} tone="bg-violet-500" hint="Moyenne 30 jours" />
                        <KpiCard label="Alertes recouvrement" value={subscriptionAlertsSummary.summary.total || 0} icon={Bell} tone={(subscriptionAlertsSummary.summary.critical || 0) > 0 ? 'bg-rose-500' : 'bg-indigo-500'} hint={`${subscriptionAlertsSummary.summary.critical || 0} critiques`} />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Répartition abonnements</h3>
                            <div className="space-y-5">
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3">Par plan</p>
                                    <div className="space-y-2">
                                        {financeSummary.plans.length ? financeSummary.plans.map(([plan, count]) => (
                                            <div key={plan} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{plan}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        )) : <p className="text-sm text-slate-500">Aucune donnée.</p>}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3">Par provider</p>
                                    <div className="space-y-2">
                                        {financeSummary.providers.length ? financeSummary.providers.map(([provider, count]) => (
                                            <div key={provider} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{provider || 'none'}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        )) : <p className="text-sm text-slate-500">Aucune donnée.</p>}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Volume et couverture</h3>
                            <div className="space-y-5">
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3">Volume paiements 30 jours</p>
                                    <div className="space-y-2">
                                        {financeSummary.paymentVolumeRows.length ? financeSummary.paymentVolumeRows.map((row: any) => (
                                            <div key={row.currency} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300">{row.currency}</span>
                                                <strong className="text-white">{formatAdminMoney(row.amount, row.currency)}</strong>
                                            </div>
                                        )) : <p className="text-sm text-slate-500">Aucun paiement confirme sur la fenetre.</p>}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3">Top pays comptes payants / suivis</p>
                                    <div className="space-y-2">
                                        {financeSummary.byCountry.length ? financeSummary.byCountry.map(([country, count]) => (
                                            <div key={country} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300">{country}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        )) : <p className="text-sm text-slate-500">Aucune donnée pays.</p>}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Santé du recouvrement</h3>
                            <div className="space-y-3">
                                <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-rose-300">Comptes à risque</p>
                                    <p className="mt-2 text-3xl font-black text-white">{financeSummary.accountsAtRisk.length}</p>
                                    <p className="mt-1 text-xs text-slate-300">Grâce, lecture seule, expirés ou annulés.</p>
                                </div>
                                <div className="rounded-2xl border border-sky-500/20 bg-sky-500/10 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-sky-300">Relances possibles</p>
                                    <p className="mt-2 text-3xl font-black text-white">{financeSummary.reminderCandidates.length}</p>
                                    <p className="mt-1 text-xs text-slate-300">Comptes avec lien de paiement déjà généré.</p>
                                </div>
                                <button
                                    onClick={() => setActiveSection('subscriptions')}
                                    className="w-full rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-black uppercase tracking-widest text-primary hover:bg-primary/20 transition-all"
                                >
                                    Ouvrir la vue abonnements détaillée
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                        <div className="glass-card overflow-hidden">
                            <div className="p-5 border-b border-white/5 bg-white/5 flex items-center justify-between gap-3">
                                <div>
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Comptes à surveiller</h3>
                                    <p className="mt-1 text-xs text-slate-500">Priorité au recouvrement et aux risques d'accès.</p>
                                </div>
                                <span className="rounded-full border border-rose-500/20 bg-rose-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-rose-300">
                                    {financeSummary.accountsAtRisk.length} à traiter
                                </span>
                            </div>
                            <div className="divide-y divide-white/5 max-h-[560px] overflow-y-auto custom-scrollbar">
                                {financeSummary.accountsAtRisk.length ? financeSummary.accountsAtRisk.slice(0, 12).map((account: any) => (
                                    <div key={account.account_id} className="p-5 hover:bg-white/5 transition-all">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div className="space-y-1">
                                                <p className="text-sm font-bold text-white">{account.display_name || account.owner_name || account.account_id}</p>
                                                <p className="text-xs text-slate-500">{account.owner_email || account.billing_contact_email || '—'}</p>
                                                <p className="text-xs text-slate-400">
                                                    {account.country_code || '—'} · {account.currency || '—'} · {formatAccessPhaseLabel(account.subscription_access_phase || 'active')}
                                                </p>
                                            </div>
                                            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${account.manual_read_only_enabled ? 'border-rose-500/20 bg-rose-500/10 text-rose-300' : 'border-amber-500/20 bg-amber-500/10 text-amber-300'}`}>
                                                {account.manual_read_only_enabled ? 'Lecture seule' : account.subscription_status || 'Risque'}
                                            </span>
                                        </div>
                                        <div className="mt-4 flex flex-wrap gap-2">
                                            <button
                                                onClick={() => void handleSendReminder(account.account_id, 1)}
                                                disabled={sendingReminderAccountId === account.account_id}
                                                className="rounded-xl border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                                            >
                                                {sendingReminderAccountId === account.account_id ? '...' : 'Envoyer rappel'}
                                            </button>
                                            <button
                                                onClick={() => void handleRegeneratePaymentLinks(account.account_id)}
                                                disabled={refreshingPaymentLinksAccountId === account.account_id}
                                                className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-40"
                                            >
                                                {refreshingPaymentLinksAccountId === account.account_id ? '...' : 'Régénérer lien'}
                                            </button>
                                            <button
                                                onClick={() => setActiveSection('subscriptions')}
                                                className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
                                            >
                                                Voir le compte
                                            </button>
                                        </div>
                                    </div>
                                )) : (
                                    <div className="p-12 text-center text-slate-600 text-sm">Aucun compte à risque pour les filtres en cours.</div>
                                )}
                            </div>
                        </div>

                        <div className="glass-card overflow-hidden">
                            <div className="p-5 border-b border-white/5 bg-white/5 flex items-center justify-between gap-3">
                                <div>
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Flux de paiement récents</h3>
                                    <p className="mt-1 text-xs text-slate-500">Paiements, renouvellements, échecs et checkouts.</p>
                                </div>
                                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300">
                                    {financeSummary.recentPaymentEvents.length} événements
                                </span>
                            </div>
                            <div className="divide-y divide-white/5 max-h-[560px] overflow-y-auto custom-scrollbar">
                                {financeSummary.recentPaymentEvents.length ? financeSummary.recentPaymentEvents.slice(0, 14).map((event: any) => (
                                    <div key={event.event_id} className="p-5 hover:bg-white/5 transition-all">
                                        <div className="flex items-start justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-bold text-white">{formatSubscriptionEventType(event.event_type)}</p>
                                                <p className="mt-1 text-xs text-slate-500">{event.account_id || '—'} · {event.provider || '—'} · {event.status || '—'}</p>
                                            </div>
                                            <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${event.status === 'failed' ? 'bg-rose-500/10 text-rose-300' : event.event_type === 'checkout_created' ? 'bg-sky-500/10 text-sky-300' : 'bg-emerald-500/10 text-emerald-300'}`}>
                                                {formatAdminMoney(event.amount, event.currency)}
                                            </span>
                                        </div>
                                        <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                                            <span>{event.plan || '—'}</span>
                                                <span>{formatAdminDate(event.created_at)}</span>
                                        </div>
                                        {event.message ? <p className="mt-2 text-xs text-slate-500">{event.message}</p> : null}
                                    </div>
                                )) : (
                                    <div className="p-12 text-center text-slate-600 text-sm">Aucun flux de paiement récent.</div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'subscriptions' && (
                <div className="space-y-8">
                    {myAccess?.is_superadmin ? <AdminSignupTrialCard showToast={showToast} /> : null}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <KpiCard label="Comptes payants" value={subscriptionOverview.active_paid_accounts || 0} icon={Wallet} tone="bg-emerald-500" hint="Actifs" />
                        <KpiCard label="Trials actifs" value={subscriptionOverview.active_trials || 0} icon={Clock} tone="bg-amber-500" hint={`${subscriptionOverview.trials_expiring_3d || 0} expirent sous 3 jours`} />
                        <KpiCard label="Abonnements à risque" value={subscriptionOverview.subscriptions_expiring_soon || 0} icon={AlertTriangle} tone="bg-rose-500" hint="Expirent sous 7 jours" />
                        <KpiCard label="Paiements 30j" value={subscriptionOverview.payments_count_30d || 0} icon={CreditCard} tone="bg-blue-500" hint="Tous providers" />
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <KpiCard
                            label="MRR estime"
                            value={subscriptionMrrEstimate.length ? formatAdminMoney(subscriptionMrrEstimate[0].amount, subscriptionMrrEstimate[0].currency) : "-"}
                            icon={TrendingUp}
                            tone="bg-primary"
                            hint={subscriptionMrrEstimate.length > 1 ? `+${subscriptionMrrEstimate.length - 1} devises` : 'Devise principale'}
                        />
                        <KpiCard label="Annulés" value={subscriptionOverview.cancelled_accounts || 0} icon={X} tone="bg-slate-500" hint="Période active" />
                        <KpiCard label="Expirés" value={subscriptionOverview.expired_accounts || 0} icon={Clock} tone="bg-rose-500" hint="Période active" />
                        <KpiCard label="Alertes" value={subscriptionAlertsSummary.summary.total || 0} icon={Bell} tone={(subscriptionAlertsSummary.summary.critical || 0) > 0 ? 'bg-rose-500' : 'bg-indigo-500'} hint={`${subscriptionAlertsSummary.summary.critical || 0} critiques`} />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
                        <div className="glass-card p-6 xl:col-span-1">
                            <h3 className="text-base font-black text-white mb-5 uppercase tracking-tighter">Repartition</h3>
                            <div className="space-y-5">
                                <div>
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Par plan</p>
                                    <div className="space-y-2">
                                        {Object.entries(subscriptionOverview.by_plan || {}).map(([plan, count]) => (
                                            <div key={plan} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{plan}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Par provider</p>
                                    <div className="space-y-2">
                                        {Object.entries(subscriptionOverview.by_provider || {}).map(([provider, count]) => (
                                            <div key={provider} className="flex items-center justify-between text-sm">
                                                <span className="text-slate-300 capitalize">{provider}</span>
                                                <strong className="text-white">{Number(count)}</strong>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-xs uppercase tracking-widest text-slate-500 font-black mb-3">Volumes 30 jours</p>
                                    <div className="space-y-2">
                                        {(subscriptionOverview.payment_volume_30d || []).length > 0 ? (
                                            subscriptionOverview.payment_volume_30d.map((row: any) => (
                                                <div key={row.currency} className="flex items-center justify-between text-sm">
                                                    <span className="text-slate-300">{row.currency}</span>
                                                    <strong className="text-white">{formatAdminMoney(row.amount, row.currency)}</strong>
                                                </div>
                                            ))
                                        ) : (
                                            <p className="text-sm text-slate-500">Aucun paiement confirme sur la fenetre.</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="glass-card p-6 xl:col-span-1">
                            <h3 className="text-base font-black text-white mb-5 uppercase tracking-tighter">Alertes et anomalies</h3>
                            <div className="space-y-3">
                                {(subscriptionAlertsSummary.items || []).length > 0 ? (
                                    subscriptionAlertsSummary.items.map((alert: any) => (
                                        <div key={alert.code} className={`rounded-2xl border p-4 ${alert.severity === 'critical' ? 'border-rose-500/30 bg-rose-500/10' : 'border-amber-500/20 bg-amber-500/10'}`}>
                                            <div className="flex items-center justify-between gap-3 mb-2">
                                                <p className="text-sm font-black text-white">{alert.title}</p>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${alert.severity === 'critical' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}`}>
                                                    {alert.count}
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-300 leading-relaxed">{alert.message}</p>
                                        </div>
                                    ))
                                ) : (
                                    <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300">
                                        Aucune anomalie majeure détectée pour le moment.
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="glass-card p-6 xl:col-span-1">
                            <h3 className="text-base font-black text-white mb-5 uppercase tracking-tighter">vnements rcents</h3>
                            <div className="space-y-3 max-h-[520px] overflow-y-auto custom-scrollbar pr-1">
                                {filteredSubscriptionEvents.length > 0 ? (
                                    filteredSubscriptionEvents.map((event: any) => (
                                        <div key={event.event_id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                                            <div className="flex items-start justify-between gap-3 mb-2">
                                                <div>
                                                    <p className="text-sm font-black text-white">{formatSubscriptionEventType(event.event_type)}</p>
                                                    <p className="text-[11px] text-slate-500 uppercase tracking-widest">{event.provider} · {event.source}</p>
                                                </div>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${event.status === 'failed' ? 'bg-rose-500/20 text-rose-300' : event.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-300'}`}>
                                                    {event.status || '—'}
                                                </span>
                                            </div>
                                            <div className="space-y-1 text-xs text-slate-300">
                                                <p><span className="text-slate-500">Compte :</span> {event.account_name || event.owner_name || event.owner_email || event.account_id || '—'}</p>
                                                {event.account_id && (
                                                    <p className="font-mono text-[10px] text-slate-600">{event.account_id}</p>
                                                )}
                                                <p><span className="text-slate-500">Plan :</span> {event.plan || '—'}</p>
                                                <p><span className="text-slate-500">Montant :</span> {formatAdminMoney(event.amount, event.currency)}</p>
                                                <p><span className="text-slate-500">Reference :</span> {event.provider_reference || '—'}</p>
                                                <p><span className="text-slate-500">Date :</span> {formatAdminDate(event.created_at)}</p>
                                            </div>
                                            {event.message && <p className="text-xs text-slate-400 mt-3">{event.message}</p>}
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-sm text-slate-500">Aucun événement disponible.</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">
                                    Comptes abonnes {refreshing ? '' : `(${filteredSubscriptionAccounts.length}/${subscriptionAccountsTotal})`}
                                </h3>
                                <p className="text-xs text-slate-500 mt-1">Source de verite : business_accounts</p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
                                <div className="relative w-full sm:w-72">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15} />
                                    <input
                                        type="text"
                                        value={subscriptionSearch}
                                        onChange={e => setSubscriptionSearch(e.target.value)}
                                        placeholder="Compte, email, devise, pays..."
                                        className="w-full bg-white/5 border border-white/10 rounded-xl py-2 pl-9 pr-4 text-sm text-white focus:outline-none focus:border-primary/50 transition-all"
                                    />
                                </div>
                                <select
                                    value={subscriptionStatusFilter}
                                    onChange={e => setSubscriptionStatusFilter(e.target.value as any)}
                                    className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white"
                                >
                                    <option value="all">Tous statuts</option>
                                    <option value="active">Actifs</option>
                                    <option value="expired">Expirés</option>
                                    <option value="cancelled">Annulés</option>
                                </select>
                                <select
                                    value={subscriptionProviderFilter}
                                    onChange={e => setSubscriptionProviderFilter(e.target.value as any)}
                                    className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white"
                                >
                                    <option value="all">Tous providers</option>
                                    <option value="stripe">Stripe</option>
                                    <option value="revenuecat">RevenueCat</option>
                                    <option value="none">Aucun</option>
                                </select>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-white/5">
                                        <th className="px-6 py-4">Compte</th>
                                        <th className="px-6 py-4">Plan</th>
                                        <th className="px-6 py-4">Provider</th>
                                        <th className="px-6 py-4">Pays / Devise</th>
                                        <th className="px-6 py-4">Échéance</th>
                                        <th className="px-6 py-4">Dernier paiement</th>
                                        <th className="px-6 py-4">Liens paiement</th>
                                        <th className="px-6 py-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5 text-sm">
                                    {filteredSubscriptionAccounts.map(account => (
                                        <tr key={account.account_id} className="hover:bg-white/5 transition-all">
                                            <td className="px-6 py-4">
                                                <div>
                                                    <p className="text-white font-bold">{account.display_name}</p>
                                                    <p className="text-[11px] text-slate-500">{account.account_id}</p>
                                                    <p className="text-[11px] text-slate-500">{account.owner_email || account.billing_contact_email || '—'}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col gap-2">
                                                    <span className={`w-fit px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${PLAN_COLORS[account.plan] || PLAN_COLORS.starter}`}>
                                                        {account.plan}
                                                    </span>
                                                    <span className={`w-fit px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${account.subscription_status === 'active' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' : account.subscription_status === 'cancelled' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' : 'bg-rose-500/10 text-rose-300 border-rose-500/20'}`}>
                                                        {account.subscription_status}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="text-slate-300">
                                                    <p className="font-semibold capitalize">{account.subscription_provider || 'none'}</p>
                                                    <p className="text-[11px] text-slate-500">{account.subscription_provider_id || 'Sans reference'}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-slate-300">
                                                <p>{account.country_code || '—'} / {account.currency || '—'}</p>
                                                <p className="text-[11px] text-slate-500">{account.stores_count || 0} boutiques · {account.users_count || 0} utilisateurs</p>
                                            </td>
                                            <td className="px-6 py-4 text-slate-300">
                                                <p>{formatAccessPhaseLabel(account.subscription_access_phase || 'active')}</p>
                                                <p>{formatAdminDate(account.subscription_end || account.trial_ends_at)}</p>
                                                <p className="text-[11px] text-slate-500">
                                                    {account.manual_access_grace_until ? `Grâce manuelle jusqu'au ${formatAdminDate(account.manual_access_grace_until)}` : (account.subscription_end ? 'Abonnement payant' : 'Trial / aucun paiement')}
                                                </p>
                                                {account.manual_read_only_enabled && (
                                                    <p className="mt-1 inline-flex px-2 py-0.5 rounded-full text-[10px] font-black uppercase border bg-rose-500/10 text-rose-300 border-rose-500/20">
                                                        Lecture seule manuelle
                                                    </p>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 text-slate-300">
                                                <p>{formatAdminMoney(account.last_payment_amount, account.last_payment_currency)}</p>
                                                <p className="text-[11px] text-slate-500">{formatAdminDate(account.last_payment_at)}</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col gap-2 text-xs">
                                                    {account.last_payment_links?.stripe_url ? (
                                                        <a
                                                            href={account.last_payment_links?.stripe_url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="inline-flex items-center justify-center rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-primary hover:bg-primary/20 transition"
                                                        >
                                                            Stripe
                                                        </a>
                                                    ) : (
                                                        <span className="text-slate-600">Stripe: —</span>
                                                    )}
                                                    {account.last_payment_links_generated_at ? (
                                                        <span className="text-[10px] text-slate-500">
                                                            Généré le {formatAdminDate(account.last_payment_links_generated_at)}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <button
                                                        onClick={() => void handleRegeneratePaymentLinks(account.account_id)}
                                                        disabled={refreshingPaymentLinksAccountId === account.account_id || sendingReminderAccountId === account.account_id || grantingGraceAction !== null || togglingReadOnlyAccountId === account.account_id}
                                                        className="px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs font-bold text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-40"
                                                    >
                                                        {refreshingPaymentLinksAccountId === account.account_id ? '...' : 'Régénérer'}
                                                    </button>
                                                    <button
                                                        onClick={() => void handleSendReminder(account.account_id, 1)}
                                                        disabled={sendingReminderAccountId === account.account_id || refreshingPaymentLinksAccountId === account.account_id || grantingGraceAction !== null || togglingReadOnlyAccountId === account.account_id}
                                                        className="px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-xs font-bold text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                                                    >
                                                        {sendingReminderAccountId === account.account_id ? '...' : 'Envoyer rappel'}
                                                    </button>
                                                    {[7, 14, 30].map(days => {
                                                        const actionKey = `${account.account_id}:${days}`;
                                                        return (
                                                            <button
                                                                key={days}
                                                                onClick={() => void handleGrantGrace(account.account_id, days)}
                                                                disabled={grantingGraceAction !== null || togglingReadOnlyAccountId === account.account_id}
                                                                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-40"
                                                            >
                                                                {grantingGraceAction === actionKey ? '...' : `${days}j`}
                                                            </button>
                                                        );
                                                    })}
                                                    <button
                                                        onClick={() => void handleToggleReadOnly(account.account_id, !account.manual_read_only_enabled)}
                                                        disabled={togglingReadOnlyAccountId === account.account_id || grantingGraceAction !== null}
                                                        className={`px-3 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 ${
                                                            account.manual_read_only_enabled
                                                                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300 hover:bg-emerald-500/20'
                                                                : 'bg-rose-500/10 border-rose-500/20 text-rose-300 hover:bg-rose-500/20'
                                                        }`}
                                                    >
                                                        {togglingReadOnlyAccountId === account.account_id
                                                            ? '...'
                                                            : account.manual_read_only_enabled
                                                                ? 'Retirer lecture seule'
                                                                : 'Passer en lecture seule'}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredSubscriptionAccounts.length === 0 && (
                                        <tr><td colSpan={7} className="px-6 py-16 text-center text-slate-600">Aucun compte ne correspond aux filtres.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'users' && (
                <div className="glass-card overflow-hidden">
                    {users.length > 0 && (
                        <div className="p-5 border-b border-white/5 grid grid-cols-2 xl:grid-cols-4 gap-3">
                            {[
                                { label: 'Pas de boutique', count: difficultySegments.noStore.length, color: 'text-rose-300', filter: () => { setUserActivityFilter(''); setUserPlanFilter(''); setUserSearch('nostore_special'); } },
                                { label: 'Jamais connectés', count: difficultySegments.neverConnected.length, color: 'text-amber-300', filter: () => setUserActivityFilter('never') },
                                { label: 'Inactifs >30j', count: difficultySegments.inactive30.length, color: 'text-orange-300', filter: () => setUserActivityFilter('inactive') },
                                { label: 'Plan Starter actifs', count: difficultySegments.starter.length, color: 'text-sky-300', filter: () => { setUserPlanFilter('starter'); setUserStatusFilter('active'); } },
                            ].map(seg => (
                                <button key={seg.label} type="button" onClick={seg.filter} className="rounded-xl border border-white/10 bg-white/5 p-3 text-left transition-all hover:bg-white/10">
                                    <div className="text-[10px] uppercase tracking-widest text-slate-500">{seg.label}</div>
                                    <div className={`mt-1 text-2xl font-black ${seg.color}`}>{seg.count}</div>
                                </button>
                            ))}
                        </div>
                    )}

                    <div className="p-5 border-b border-white/5 bg-white/5 space-y-3">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter">
                                Utilisateurs {refreshing ? '' : `(${filteredUsers.length} / ${users.length + deletedUsers.length})`}
                            </h3>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={exportUsersCsv}
                                    disabled={!filteredUsers.length}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/10 disabled:opacity-40 transition-all"
                                    title="Exporter la liste filtrée en CSV"
                                >
                                    <Download size={13} />
                                    CSV ({filteredUsers.length})
                                </button>
                                <button
                                    onClick={loadUsers}
                                    className="p-1.5 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white transition-all"
                                >
                                    <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                                </button>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <div className="relative flex-1 min-w-48">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={13} />
                                <input
                                    type="text"
                                    value={userSearch}
                                    onChange={e => setUserSearch(e.target.value)}
                                    placeholder="Nom, email, user_id, pays..."
                                    className="w-full bg-slate-950/60 border border-white/10 rounded-xl py-2 pl-8 pr-4 text-sm text-white focus:outline-none focus:border-primary/50 transition-all"
                                />
                                {userSearch && (
                                    <button onClick={() => setUserSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white">
                                        <X size={12} />
                                    </button>
                                )}
                            </div>
                            <select
                                value={userPlanFilter}
                                onChange={e => setUserPlanFilter(e.target.value)}
                                className="bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-primary/50"
                            >
                                <option value="">Tous les plans</option>
                                <option value="starter">Starter</option>
                                <option value="pro">Pro</option>
                                <option value="enterprise">Enterprise</option>
                            </select>
                            <select
                                value={userStatusFilter}
                                onChange={e => setUserStatusFilter(e.target.value)}
                                className="bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-primary/50"
                            >
                                <option value="">Tous les statuts</option>
                                <option value="active">Actifs</option>
                                <option value="banned">Bannis</option>
                                <option value="deleted">Supprimés ({deletedUsers.length})</option>
                            </select>
                            <select
                                value={userActivityFilter}
                                onChange={e => setUserActivityFilter(e.target.value)}
                                className="bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-primary/50"
                            >
                                <option value="">Toute activité</option>
                                <option value="recent">Actifs (&lt;7j)</option>
                                <option value="inactive">Inactifs (&gt;30j)</option>
                                <option value="never">Jamais connectés</option>
                            </select>
                            {(userPlanFilter || userStatusFilter || userActivityFilter) && (
                                <button
                                    onClick={() => { setUserPlanFilter(''); setUserStatusFilter(''); setUserActivityFilter(''); }}
                                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-xs text-rose-300 hover:bg-rose-500/20 transition-all"
                                >
                                    <X size={12} /> Réinitialiser
                                </button>
                            )}
                        </div>
                    </div>
                    {selectedUserIds.size > 0 && (
                        <div className="px-5 py-3 border-b border-white/5 bg-primary/5 flex flex-wrap items-center gap-3">
                            <span className="text-sm font-bold text-white">{selectedUserIds.size} sélectionné(s)</span>
                            <select value={bulkPlan} onChange={e => setBulkPlan(e.target.value)} className="bg-slate-950 border border-white/10 rounded-xl px-3 py-1.5 text-sm text-white">
                                <option value="">Changer le plan...</option>
                                <option value="starter">Starter</option>
                                <option value="pro">Pro</option>
                                <option value="enterprise">Enterprise</option>
                            </select>
                            {bulkPlan && (
                                <Button variant="primary" size="sm" onClick={handleBulkPlan} disabled={bulkActionLoading} className="text-sm">
                                    Appliquer le plan
                                </Button>
                            )}
                            <button onClick={() => handleBulkBan(true)} disabled={bulkActionLoading} className="px-3 py-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300 text-sm font-semibold disabled:opacity-50">
                                Bannir
                            </button>
                            <button onClick={() => handleBulkBan(false)} disabled={bulkActionLoading} className="px-3 py-1.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300 text-sm font-semibold disabled:opacity-50">
                                Réactiver
                            </button>
                            <button onClick={() => setSelectedUserIds(new Set())} className="ml-auto text-slate-500 hover:text-white text-xs">
                                <X size={14} />
                            </button>
                        </div>
                    )}

                    <div className="overflow-x-auto">
                        <table className="w-full text-left">
                            <thead>
                                <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-white/5">
                                    <th className="px-6 py-4">
                                        <input type="checkbox"
                                            checked={selectableUsers.length > 0 && selectableUsers.every(u => selectedUserIds.has(u.user_id))}
                                            onChange={() => setSelectedUserIds(selectableUsers.every(u => selectedUserIds.has(u.user_id)) ? new Set() : new Set(selectableUsers.map(u => u.user_id)))}
                                            className="h-3.5 w-3.5 rounded border-white/20 bg-slate-950 text-primary"
                                        />
                                    </th>
                                    <th className="px-6 py-4">Utilisateur</th>
                                    <th className="px-6 py-4">Activité</th>
                                    <th className="px-6 py-4">Plan</th>
                                    <th className="px-6 py-4">Boutiques</th>
                                    <th className="px-6 py-4">Abonnement</th>
                                    <th className="px-6 py-4">Pays</th>
                                    <th className="px-6 py-4">Version mobile</th>
                                    <th className="px-6 py-4">Dernière connexion</th>
                                    <th className="px-6 py-4">Inscription</th>
                                    <th className="px-6 py-4">Suppression</th>
                                    <th className="px-6 py-4">Statut</th>
                                    <th className="px-6 py-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5 text-sm">
                                {filteredUsers.map(user => user.is_deleted ? (
                                    <tr key={`deleted-${user.user_id}-${user.deleted_at}`} className="bg-rose-500/[0.03] text-slate-400" title="Compte supprimé : ses données ont été effacées.">
                                        <td className="px-6 py-4" />
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-rose-500/10 flex items-center justify-center text-rose-300 font-black text-xs shrink-0">
                                                    {(user.name || user.email || '?').charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <p className="text-slate-300 font-bold line-through decoration-rose-400/60">{user.name || '—'}</p>
                                                    <p className="text-[10px] text-slate-500">{user.email}</p>
                                                    {user.phone ? <p className="text-[10px] text-slate-500">{user.phone}</p> : null}
                                                    <p className="text-[10px] text-slate-600 font-mono">{user.user_id}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-xs text-slate-500">
                                            {user.role === 'supplier' ? 'Fournisseur' : (user.business_type || '—')}
                                        </td>
                                        <td className="px-6 py-4">
                                            {user.plan ? (
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border opacity-70 ${PLAN_COLORS[user.plan] || PLAN_COLORS.starter}`}>{user.plan}</span>
                                            ) : <span className="text-slate-600">—</span>}
                                        </td>
                                        <td className="px-6 py-4 text-slate-500">{user.stores_count ?? '—'}</td>
                                        <td className="px-6 py-4 text-xs">
                                            {user.was_paying
                                                ? <span className="font-bold text-amber-300">Payant</span>
                                                : user.plan ? <span className="text-slate-500">Essai ou gratuit</span> : <span className="text-slate-600">—</span>}
                                        </td>
                                        <td className="px-6 py-4 text-slate-500 font-mono text-xs">{user.country_code || '—'}</td>
                                        <td className="px-6 py-4 text-xs text-slate-600">—</td>
                                        <td className="px-6 py-4 text-xs text-slate-500">{getUserLastLogin(user) ? formatAdminDate(getUserLastLogin(user)).split(' ')[0] : '—'}</td>
                                        <td className="px-6 py-4 text-xs text-slate-500 whitespace-nowrap">{user.created_at ? formatAdminDate(user.created_at).split(' ')[0] : '—'}</td>
                                        <td className="px-6 py-4 text-xs whitespace-nowrap">
                                            <p className="font-bold text-rose-300">{formatAdminDate(user.deleted_at)}</p>
                                            <p className="text-[10px] text-slate-500">
                                                {user.deleted_by === 'admin' ? `Depuis l’admin${user.deleted_by_admin_name ? ` (${user.deleted_by_admin_name})` : ''}` : 'Par l’utilisateur'}
                                            </p>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase border bg-slate-500/10 text-slate-300 border-slate-500/20">Supprimé</span>
                                        </td>
                                        <td className="px-6 py-4" />
                                    </tr>
                                ) : (
                                    <tr key={user.user_id} className={`hover:bg-white/5 transition-all group cursor-pointer ${selectedUserIds.has(user.user_id) ? 'bg-primary/5' : ''}`} onClick={(e) => { if ((e.target as HTMLElement).closest('button, input')) return; void openUserDetail(user); }}>
                                        <td className="px-6 py-4" onClick={e => e.stopPropagation()}>
                                            <input type="checkbox"
                                                checked={selectedUserIds.has(user.user_id)}
                                                onChange={() => setSelectedUserIds(prev => {
                                                    const next = new Set(prev);
                                                    next.has(user.user_id) ? next.delete(user.user_id) : next.add(user.user_id);
                                                    return next;
                                                })}
                                                className="h-3.5 w-3.5 rounded border-white/20 bg-slate-950 text-primary"
                                            />
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-black text-xs shrink-0">
                                                    {(user.name || user.email || '?').charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <p className="text-white font-bold">{user.name}</p>
                                                    <p className="text-[10px] text-slate-500">{user.email}</p>
                                                    <p className="text-[10px] text-slate-400">{user.phone || 'Sans téléphone'}</p>
                                                    <p className="text-[10px] text-slate-600 font-mono">{user.user_id}</p>
                                                    {user.admin_note && (
                                                        <p className="text-[10px] text-amber-400 mt-0.5 max-w-[180px] truncate" title={user.admin_note}>Note : {user.admin_note}</p>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-xs text-slate-300">
                                            {user.role === 'supplier'
                                                ? 'Fournisseur'
                                                : (user.business_type ? String(user.business_type).replace(/_/g, ' ') : '—')}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${PLAN_COLORS[user.plan] || PLAN_COLORS.starter}`}>
                                                {user.plan || 'starter'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-slate-300">
                                            <p className="font-bold text-white">{Array.isArray(user.store_ids) ? user.store_ids.length : user.stores_count ?? 0}</p>
                                            <p className="text-[10px] text-slate-500">{(Array.isArray(user.store_ids) ? user.store_ids.length : user.stores_count ?? 0) === 0 ? 'À compléter' : 'Boutique liée'}</p>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col gap-1">
                                                <span className={`w-fit px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${user.subscription_status === 'active' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' : user.subscription_status === 'expired' ? 'bg-rose-500/10 text-rose-300 border-rose-500/20' : 'bg-white/5 text-slate-300 border-white/10'}`}>
                                                    {user.subscription_status || '—'}
                                                </span>
                                                <span className="text-[10px] text-slate-500">
                                                    {user.is_verified === false ? 'Vérification en attente' : 'Vérifié'}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-slate-400 font-mono text-xs">{user.country_code || '—'}</td>
                                        <td className="px-6 py-4 text-xs">
                                            {(['android', 'ios'] as const).some(platform => getUserAppVersion(user, platform)) ? (
                                                <div className="space-y-1.5">
                                                    {(['android', 'ios'] as const).map(platform => {
                                                        const appVersion = getUserAppVersion(user, platform);
                                                        return (
                                                            <div key={platform} className="whitespace-nowrap" title={appVersion?.reportedAt ? `Dernière remontée : ${formatAdminDate(appVersion.reportedAt)}` : undefined}>
                                                                <span className="text-slate-500">{platform === 'ios' ? 'iOS' : 'Android'}</span>
                                                                <span className="ml-1.5 font-mono font-bold text-slate-200">{appVersion?.version || '—'}</span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <span className="text-slate-500" title="La version sera renseignée lors de la prochaine connexion dans l’application mobile.">Non remontée</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-xs text-slate-400">
                                            {getUserLastLogin(user)
                                                ? (() => {
                                                    const diff = Date.now() - new Date(getUserLastLogin(user)).getTime();
                                                    const days = Math.floor(diff / 86400000);
                                                    if (days === 0) return <span className="text-emerald-400">Aujourd'hui</span>;
                                                    if (days <= 7) return <span className="text-emerald-400">{days}j</span>;
                                                    if (days <= 30) return <span className="text-amber-400">{days}j</span>;
                                                    return <span className="text-rose-400">{days}j</span>;
                                                })()
                                                : <span className="text-slate-600">Jamais</span>
                                            }
                                        </td>
                                        <td className="px-6 py-4 text-xs text-slate-400 whitespace-nowrap">{user.created_at ? formatAdminDate(user.created_at).split(' ')[0] : '—'}</td>
                                        <td className="px-6 py-4 text-xs text-slate-600">—</td>
                                        <td className="px-6 py-4">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${user.is_active !== false ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20'}`}>
                                                {user.is_active !== false ? 'Actif' : 'Banni'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-right flex items-center justify-end gap-1">
                                            <button
                                                onClick={() => { setNoteModalUser(user); setNoteText(user.admin_note || ''); }}
                                                className={`p-2 rounded-lg transition-all ${user.admin_note ? 'text-amber-400 hover:bg-amber-500/10' : 'text-slate-500 hover:text-amber-400 hover:bg-amber-500/10'}`}
                                                title={user.admin_note ? `Note: ${user.admin_note}` : 'Ajouter une note'}
                                            >
                                                <Mail size={15} />
                                            </button>
                                            <button
                                                onClick={() => handleToggleUser(user.user_id, user.is_active !== false)}
                                                disabled={togglingUser === user.user_id}
                                                className={`p-2 rounded-lg transition-all ${user.is_active !== false ? 'text-slate-500 hover:text-rose-400 hover:bg-rose-500/10' : 'text-slate-500 hover:text-emerald-400 hover:bg-emerald-500/10'} disabled:opacity-40`}
                                                title={user.is_active !== false ? 'Bannir' : 'Réactiver'}
                                            >
                                                {togglingUser === user.user_id
                                                    ? <RefreshCw size={15} className="animate-spin" />
                                                    : user.is_active !== false ? <Lock size={15} /> : <Unlock size={15} />
                                                }
                                            </button>
                                            <button
                                                onClick={() => setConfirmDeleteUser({ user_id: user.user_id, email: user.email, name: user.name })}
                                                disabled={deletingUser === user.user_id}
                                                className="p-2 rounded-lg transition-all text-slate-500 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-40"
                                                title="Supprimer le compte"
                                            >
                                                {deletingUser === user.user_id
                                                    ? <RefreshCw size={15} className="animate-spin" />
                                                    : <Trash2 size={15} />
                                                }
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                                {filteredUsers.length === 0 && (
                                    <tr><td colSpan={12} className="px-6 py-16 text-center text-slate-600">Aucun utilisateur trouvé</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* -- STORES -- */}
            {activeSection === 'stores' && (
                <AdminStoreOverviewPanel refreshToken={sectionRefreshTick} showToast={showToast} onOpenOwner={(owner) => void openUserDetail(owner)} />
            )}

            {/* -- DISPUTES -- */}
            {activeSection === 'products' && (
                <AdminProductsPanel refreshToken={sectionRefreshTick} showToast={showToast} isSuperadmin={Boolean(myAccess?.is_superadmin)} onOpenOwner={(owner) => void openUserDetail(owner)} />
            )}

            {activeSection === 'catalog' && (
                <AdminCatalogPanel refreshToken={sectionRefreshTick} showToast={showToast} />
            )}

            {activeSection === 'disputes' && (
                <div className="glass-card overflow-hidden">
                    <div className="p-5 border-b border-white/5 flex justify-between items-center bg-white/5">
                        <div>
                            <h3 className="text-base font-black text-white uppercase tracking-tighter">Litiges ({filteredDisputes.length})</h3>
                            <p className="mt-1 text-xs text-slate-400">
                                Réclamations et contestations liées à un paiement, un produit, un service ou une livraison.
                            </p>
                        </div>
                        <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 gap-1">
                            {(['all', 'open', 'resolved'] as const).map(f => (
                                <button
                                    key={f}
                                    onClick={() => setDisputeFilter(f)}
                                    className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${disputeFilter === f ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-slate-400 hover:text-white'}`}
                                >
                                    {f === 'all' ? 'Tous' : f === 'open' ? 'Ouverts' : 'Résolus'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="px-5 py-3 border-b border-white/5 bg-white/[0.03] flex flex-wrap gap-2 text-[11px]">
                        <span className="rounded-full border border-rose-500/20 bg-rose-500/10 px-3 py-1 font-bold text-rose-300">
                            À traiter : litiges ouverts ou en cours d'analyse
                        </span>
                        <span className="rounded-full border border-sky-500/20 bg-sky-500/10 px-3 py-1 font-bold text-sky-300">
                            Exemples : paiement contesté, produit non conforme, livraison incomplète
                        </span>
                    </div>
                    <div className="overflow-x-auto">
                        {filteredDisputes.length > 0 ? (
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-white/5">
                                        <th className="px-6 py-4">Sujet</th>
                                        <th className="px-6 py-4">Type</th>
                                        <th className="px-6 py-4">Utilisateur</th>
                                        <th className="px-6 py-4">Date</th>
                                        <th className="px-6 py-4">Statut</th>
                                        <th className="px-6 py-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5 text-sm">
                                    {filteredDisputes.map((dispute: any) => (
                                        <tr key={dispute.id} className="hover:bg-white/5 transition-all">
                                            <td className="px-6 py-4">
                                                <p className="text-white font-bold">{dispute.subject}</p>
                                                <p className="mt-1 text-[11px] text-slate-500">
                                                    {dispute.description || 'Réclamation en attente de traitement.'}
                                                </p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300">
                                                    {dispute.type || 'Autre'}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-slate-400">{dispute.user_name}</td>
                                            <td className="px-6 py-4 text-slate-500 text-xs">{new Date(dispute.created_at).toLocaleDateString()}</td>
                                            <td className="px-6 py-4">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${dispute.status === 'open' ? 'bg-rose-500/10 text-rose-400 border-rose-500/20' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'}`}>
                                                    {dispute.status}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <button className="text-primary hover:underline font-black text-xs uppercase tracking-widest">Gérer</button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <div className="p-20 text-center text-slate-600 flex flex-col items-center gap-4">
                                <CheckCircle2 size={48} className="opacity-20" />
                                <p className="font-black uppercase tracking-widest text-xs">Aucun litige {disputeFilter !== 'all' ? `(${disputeFilter})` : ''}</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* -- DEMOS -- */}
            {activeSection === 'demos' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <KpiCard label="Sessions actives" value={demoOverview.active_sessions || 0} icon={Clock} tone="bg-sky-500" hint={`${demoOverview.expiring_24h || 0} expirent <24h`} />
                        <KpiCard label="Expirées" value={demoOverview.expired_sessions || 0} icon={AlertTriangle} tone="bg-amber-500" hint={`${demoOverview.stale_expired_uncleaned || 0} à nettoyer`} />
                        <KpiCard label="Nettoyées" value={demoOverview.cleaned_sessions || 0} icon={Trash2} tone="bg-emerald-500" hint={`${demoOverview.created_in_window || 0} créées / ${demoOverview.window_days || 30}j`} />
                        <KpiCard label="Contacts captes" value={demoOverview.contacts_captured || 0} icon={CheckCircle2} tone="bg-emerald-500" hint="Emails enregistres" />
                        <KpiCard label="Contacts en attente" value={demoOverview.contacts_pending || 0} icon={Zap} tone="bg-primary" hint={`${demoSessionsTotal || 0} sessions total`} />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Par type</h3>
                            <div className="space-y-3">
                                {Object.entries(demoOverview.by_type || {}).map(([type, count]: [string, any]) => (
                                    <div key={type} className="flex items-center justify-between text-sm">
                                        <span className="text-slate-400">{formatDemoTypeLabel(type)}</span>
                                        <span className="text-white font-black">{count}</span>
                                    </div>
                                ))}
                                {!Object.keys(demoOverview.by_type || {}).length && (
                                    <p className="text-slate-600 text-sm">Aucune session demo.</p>
                                )}
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Par surface</h3>
                            <div className="space-y-3">
                                {Object.entries(demoOverview.by_surface || {}).map(([surface, count]: [string, any]) => (
                                    <div key={surface} className="flex items-center justify-between text-sm">
                                        <span className="text-slate-400 capitalize">{surface}</span>
                                        <span className="text-white font-black">{count}</span>
                                    </div>
                                ))}
                                {!Object.keys(demoOverview.by_surface || {}).length && (
                                    <p className="text-slate-600 text-sm">Aucune repartition disponible.</p>
                                )}
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Par statut</h3>
                            <div className="space-y-3">
                                {Object.entries(demoOverview.by_status || {}).map(([status, count]: [string, any]) => (
                                    <div key={status} className="flex items-center justify-between text-sm">
                                        <span className="text-slate-400">{formatDemoSessionStatus(status)}</span>
                                        <span className="text-white font-black">{count}</span>
                                    </div>
                                ))}
                                {!Object.keys(demoOverview.by_status || {}).length && (
                                    <p className="text-slate-600 text-sm">Aucune repartition disponible.</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Par pays</h3>
                            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                {Object.entries(demoOverview.by_country || {}).map(([country, count]: [string, any]) => {
                                    const total = demoOverview.total_sessions || 1;
                                    const pct = Math.round((count / total) * 100);
                                    return (
                                        <div key={country} className="flex items-center gap-3 text-sm">
                                            <span className="text-slate-400 w-8 text-right font-mono">{country === 'unknown' ? '—' : country}</span>
                                            <div className="flex-1 h-1.5 rounded-full bg-white/5 overflow-hidden">
                                                <div className="h-full rounded-full bg-primary/60" style={{ width: `${pct}%` }} />
                                            </div>
                                            <span className="text-white font-black w-6 text-right">{count}</span>
                                            <span className="text-slate-600 text-xs w-8">{pct}%</span>
                                        </div>
                                    );
                                })}
                                {!Object.keys(demoOverview.by_country || {}).length && (
                                    <p className="text-slate-600 text-sm">Aucune donnée pays. Les nouvelles sessions captureront le pays.</p>
                                )}
                            </div>
                        </div>

                        <div className="glass-card p-6">
                            <h3 className="text-base font-black text-white uppercase tracking-tighter mb-4">Par devise</h3>
                            <div className="space-y-3">
                                {Object.entries(demoOverview.by_currency || {}).map(([currency, count]: [string, any]) => {
                                    const total = demoOverview.total_sessions || 1;
                                    const pct = Math.round((count / total) * 100);
                                    const colorMap: Record<string, string> = { XOF: 'bg-emerald-500', XAF: 'bg-teal-500', EUR: 'bg-sky-500', USD: 'bg-violet-500', GNF: 'bg-amber-500', CDF: 'bg-orange-500' };
                                    const barColor = colorMap[currency] || 'bg-slate-500';
                                    return (
                                        <div key={currency} className="flex items-center gap-3 text-sm">
                                            <span className="text-slate-300 font-black w-10">{currency === 'unknown' ? '—' : currency}</span>
                                            <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
                                                <div className={`h-full rounded-full ${barColor} opacity-70`} style={{ width: `${pct}%` }} />
                                            </div>
                                            <span className="text-white font-black w-6 text-right">{count}</span>
                                            <span className="text-slate-600 text-xs w-8">{pct}%</span>
                                        </div>
                                    );
                                })}
                                {!Object.keys(demoOverview.by_currency || {}).length && (
                                    <p className="text-slate-600 text-sm">Aucune donnée devise. Les nouvelles sessions captureront la devise choisie.</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="glass-card p-5 flex flex-col xl:flex-row gap-3 xl:items-center">
                        <div className="relative flex-1">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                                value={demoSearch}
                                onChange={(e) => setDemoSearch(e.target.value)}
                                placeholder="Rechercher une session, un email, un compte..."
                                className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
                            />
                        </div>
                        <select value={demoStatusFilter} onChange={(e) => setDemoStatusFilter(e.target.value as any)} className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white">
                            <option value="all">Tous statuts</option>
                            <option value="active">Actives</option>
                            <option value="expired">Expirées</option>
                            <option value="cleaned">Nettoyées</option>
                        </select>
                        <select value={demoTypeFilter} onChange={(e) => setDemoTypeFilter(e.target.value as any)} className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white">
                            <option value="all">Tous types</option>
                            <option value="retail">Commerce</option>
                            <option value="restaurant">Restaurant</option>
                            <option value="enterprise">Enterprise</option>
                        </select>
                        <select value={demoSurfaceFilter} onChange={(e) => setDemoSurfaceFilter(e.target.value as any)} className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white">
                            <option value="all">Toutes surfaces</option>
                            <option value="mobile">Mobile</option>
                            <option value="web">Web</option>
                        </select>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">Sessions demo ({filteredDemoSessions.length})</h3>
                                <p className="text-xs text-slate-500 mt-1">Vue admin sur le type, la surface, l'expiration, la capture email et le nettoyage.</p>
                            </div>
                            <button onClick={loadDemos} className="p-2 text-slate-400 hover:text-white transition-all">
                                <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/[0.02] text-slate-500 text-[11px] uppercase tracking-widest">
                                    <tr>
                                        <th className="px-6 py-4">Session</th>
                                        <th className="px-6 py-4">Type</th>
                                        <th className="px-6 py-4">Surface</th>
                                        <th className="px-6 py-4">Contact</th>
                                        <th className="px-6 py-4">Statut</th>
                                        <th className="px-6 py-4">Debut</th>
                                        <th className="px-6 py-4">Expiration</th>
                                        <th className="px-6 py-4">Restant</th>
                                        <th className="px-6 py-4">Nettoyage</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {filteredDemoSessions.length > 0 ? filteredDemoSessions.map((session: any) => (
                                        <tr key={session.demo_session_id} className="hover:bg-white/[0.03]">
                                            <td className="px-6 py-4">
                                                <div className="text-white font-semibold text-sm">{session.demo_session_id}</div>
                                                <div className="text-slate-500 text-xs">{session.account_id || '—'}</div>
                                            </td>
                                            <td className="px-6 py-4 text-slate-300 text-sm">{formatDemoTypeLabel(session.demo_type)}</td>
                                            <td className="px-6 py-4">
                                                <span className="px-3 py-1 rounded-full border border-white/10 bg-white/5 text-slate-300 text-xs capitalize">
                                                    {session.surface || '—'}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="text-white text-sm">{session.contact_email || '—'}</div>
                                                <div className="text-slate-500 text-xs">{session.country_code || '—'} · {session.currency || '—'}</div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className={`px-3 py-1 rounded-full border text-xs font-bold ${
                                                    session.status === 'active'
                                                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                                                        : session.status === 'expired'
                                                            ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                                                            : 'bg-slate-500/10 border-slate-500/20 text-slate-300'
                                                }`}>
                                                    {formatDemoSessionStatus(session.status)}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-slate-400 text-sm">{formatAdminDate(session.started_at || session.created_at)}</td>
                                            <td className="px-6 py-4 text-slate-400 text-sm">{formatAdminDate(session.expires_at)}</td>
                                            <td className="px-6 py-4 text-slate-300 text-sm">{formatRemainingDuration(session.remaining_seconds)}</td>
                                            <td className="px-6 py-4 text-slate-400 text-sm">
                                                {session.status === 'cleaned'
                                                    ? `${session.cleanup_items_deleted || 0} docs`
                                                    : 'En attente'}
                                            </td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan={9} className="px-6 py-12 text-center text-slate-600 text-sm">
                                                Aucune session demo ne correspond aux filtres.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* -- SECURITY -- */}
            {activeSection === 'security' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                        <KpiCard label="Échecs connexion (24h)" value={securityStatsSummary.failed_logins_24h || 0} icon={Shield} tone="bg-rose-500" hint="Dernières 24h" />
                        <KpiCard label="Connexions reussies" value={securityStatsSummary.successful_logins_24h || 0} icon={CheckCircle2} tone="bg-emerald-500" hint="Dernieres 24h" />
                        <KpiCard label="Changements MDP (7j)" value={securityStatsSummary.password_changes_7d || 0} icon={Lock} tone="bg-amber-500" hint="Derniers 7 jours" />
                        <KpiCard label="Utilisateurs bloques" value={securityStatsSummary.blocked_users || 0} icon={Trash2} tone="bg-primary" hint="Etat actuel" />
                        <KpiCard label="Vérifications" value={verificationEventsTotal} icon={Bell} tone="bg-sky-500" hint="Volume chargé" />
                        <KpiCard label="Sessions actives" value={activeSessions.length} icon={Activity} tone="bg-violet-500" hint="Etat actuel" />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-[1.15fr,0.85fr] gap-6">
                        <div className="glass-card p-5">
                            <div className="flex items-start justify-between gap-4 mb-4">
                                <div>
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Centre d'alertes</h3>
                                    <p className="mt-1 text-xs text-slate-500">Vue de triage pour repérer rapidement les comptes à surveiller et les signaux faibles.</p>
                                </div>
                                <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-[11px] font-black uppercase tracking-widest text-amber-300">
                                    {securityInsights.activeAlerts} alerte(s)
                                </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-rose-300">Tentatives suspectes</p>
                                    <p className="mt-2 text-3xl font-black text-white">{securityInsights.suspiciousAttempts}</p>
                                    <p className="mt-2 text-xs text-slate-300">Connexions échouées visibles dans les événements chargés.</p>
                                </div>
                                <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">Acteurs a surveiller</p>
                                    <p className="mt-2 text-3xl font-black text-white">{securityInsights.riskyActors.length}</p>
                                    <p className="mt-2 text-xs text-slate-300">Utilisateurs ou identifiants avec plusieurs échecs rapprochés.</p>
                                </div>
                                <div className="rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-violet-300">Sessions ouvertes</p>
                                    <p className="mt-2 text-3xl font-black text-white">{activeSessions.length}</p>
                                    <p className="mt-2 text-xs text-slate-300">Sessions encore valides a surveiller ou a filtrer rapidement.</p>
                                </div>
                            </div>
                            <div className="mt-5 space-y-3">
                                {securityInsights.riskyActors.length > 0 ? securityInsights.riskyActors.map(([actor, count]) => (
                                    <div key={actor} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 flex items-center justify-between gap-4">
                                        <div>
                                            <p className="text-sm font-bold text-white">{actor}</p>
                                            <p className="mt-1 text-xs text-slate-500">{count} échec(s) détecté(s) dans les événements chargés.</p>
                                        </div>
                                        <button
                                            onClick={() => {
                                                setSecurityView('failed_logins');
                                                setSecuritySearch(actor === 'unknown' ? '' : actor);
                                            }}
                                            className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-black uppercase tracking-widest text-rose-300 transition-all hover:bg-rose-500/15"
                                        >
                                            Enqueter
                                        </button>
                                    </div>
                                )) : (
                                    <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-6 text-sm text-slate-500">
                                        Aucun regroupement prioritaire sur les événements actuellement chargés.
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="glass-card p-5">
                            <div className="flex items-center justify-between gap-3 mb-4">
                                <div>
                                    <h3 className="text-base font-black text-white uppercase tracking-tighter">Vues prêtes à l'emploi</h3>
                                    <p className="mt-1 text-xs text-slate-500">Basculez rapidement vers le bon sous-ensemble de sécurité.</p>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                {[
                                    { id: 'all', label: 'Vue complete' },
                                    { id: 'failed_logins', label: 'Échecs connexion' },
                                    { id: 'successful_logins', label: 'Connexions reussies' },
                                    { id: 'password_changes', label: 'Mots de passe' },
                                    { id: 'verifications', label: 'OTP et vérifications' },
                                    { id: 'sessions', label: 'Sessions actives' },
                                ].map((view) => (
                                    <button
                                        key={view.id}
                                        onClick={() => setSecurityView(view.id as typeof securityView)}
                                        className={`rounded-2xl border px-4 py-3 text-left text-sm font-bold transition-all ${securityView === view.id ? 'border-primary/40 bg-primary/10 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}
                                    >
                                        {view.label}
                                    </button>
                                ))}
                            </div>
                            <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4">
                                <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Recherche sécurité</label>
                                <div className="relative mt-2">
                                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                                    <input
                                        value={securitySearch}
                                        onChange={(e) => setSecuritySearch(e.target.value)}
                                        placeholder="Email, user_id, IP, session, detail..."
                                        className="w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 py-3 text-sm text-white outline-none transition-all focus:border-primary/40"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex items-start justify-between gap-4">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">Événements récents</h3>
                                <p className="mt-1 text-xs text-slate-500">Journal des événements sécurité avec recherche et focus par type d'incident.</p>
                            </div>
                            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-black uppercase tracking-widest text-slate-400">
                                {filteredSecurityEvents.length} événement(s)
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/5 text-[10px] uppercase tracking-widest text-slate-500">
                                    <tr>
                                        <th className="px-6 py-4">Événement</th>
                                        <th className="px-6 py-4">Utilisateur</th>
                                        <th className="px-6 py-4">IP / detail</th>
                                        <th className="px-6 py-4">Date</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {filteredSecurityEvents.filter(Boolean).length > 0 ? filteredSecurityEvents.filter(Boolean).map((event: any, idx: number) => (
                                        <tr key={idx} className="hover:bg-white/5">
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-2 h-2 rounded-full shrink-0 ${String(event.type || '').includes('failed') ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                                                    <span className="text-white font-bold text-xs uppercase tracking-widest">{event.type || 'inconnu'}</span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="space-y-1">
                                                    <p className="text-sm font-semibold text-white">{getAdminUserLabel(event)}</p>
                                                    <p className="text-xs text-slate-500">{getAdminUserSubLabel(event)}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="space-y-1">
                                                    <p className="text-xs font-mono text-slate-400">{event.ip_address || 'IP non remontee'}</p>
                                                    <p className="text-xs text-slate-500">{event.details || event.reason || 'Aucun detail complementaire'}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-slate-500 text-xs">{formatAdminDate(event.created_at)}</td>
                                        </tr>
                                    )) : (
                                        <tr><td colSpan={4} className="p-10 text-center text-slate-600 text-sm">Aucun événement sécurité ne correspond aux filtres actuels.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">Journal des vérifications</h3>
                                <p className="mt-1 text-xs text-slate-500">Historique des vérifications e-mail et téléphone, avec le provider utilisé.</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <select
                                    value={verificationChannelFilter}
                                    onChange={(e) => setVerificationChannelFilter(e.target.value as typeof verificationChannelFilter)}
                                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white outline-none transition-all focus:border-primary/40"
                                >
                                    <option value="all">Tous les canaux</option>
                                    <option value="phone">Téléphone</option>
                                    <option value="email">E-mail</option>
                                </select>
                                <select
                                    value={verificationProviderFilter}
                                    onChange={(e) => setVerificationProviderFilter(e.target.value as typeof verificationProviderFilter)}
                                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white outline-none transition-all focus:border-primary/40"
                                >
                                    <option value="all">Tous les providers</option>
                                    <option value="firebase">Firebase</option>
                                    <option value="resend">Resend</option>
                                </select>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/5 text-[10px] uppercase tracking-widest text-slate-500">
                                    <tr>
                                        <th className="px-6 py-4">Type</th>
                                        <th className="px-6 py-4">Canal</th>
                                        <th className="px-6 py-4">Provider</th>
                                        <th className="px-6 py-4">Utilisateur</th>
                                        <th className="px-6 py-4">Cible</th>
                                        <th className="px-6 py-4">Date</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {filteredSecurityVerifications.filter(Boolean).length > 0 ? filteredSecurityVerifications.filter(Boolean).map((event: any) => (
                                        <tr key={event.event_id || `${event.type}-${event.created_at}`} className="hover:bg-white/5">
                                            <td className="px-6 py-4 text-xs font-bold uppercase tracking-widest text-white">{event.type || '-'}</td>
                                            <td className="px-6 py-4 text-sm text-slate-300">{event.channel || '-'}</td>
                                            <td className="px-6 py-4 text-sm text-slate-300">{event.provider || '-'}</td>
                                            <td className="px-6 py-4">
                                                <div className="space-y-1">
                                                    <p className="text-sm font-semibold text-white">{getAdminUserLabel(event)}</p>
                                                    <p className="text-xs text-slate-500">{getAdminUserSubLabel(event)}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-sm text-slate-400">{event.target || event.identifier || event.email || event.phone_number || '-'}</td>
                                            <td className="px-6 py-4 text-xs text-slate-500">{formatAdminDate(event.created_at)}</td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan={6} className="px-6 py-12 text-center text-slate-600 text-sm">
                                                Aucun événement de vérification pour ces filtres.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">Sessions actives</h3>
                                <p className="mt-1 text-xs text-slate-500">Vue d'ensemble des sessions encore valides pour les utilisateurs.</p>
                            </div>
                            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-black uppercase tracking-widest text-slate-400">
                                {filteredSecuritySessions.length} session(s)
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/5 text-[10px] uppercase tracking-widest text-slate-500">
                                    <tr>
                                        <th className="px-6 py-4">Utilisateur</th>
                                        <th className="px-6 py-4">Session</th>
                                        <th className="px-6 py-4">Créée</th>
                                        <th className="px-6 py-4">Expire</th>
                                        <th className="px-6 py-4">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {filteredSecuritySessions.filter(Boolean).length > 0 ? filteredSecuritySessions.filter(Boolean).map((session: any) => (
                                        <tr key={session.session_id || `${session.user_id}-${session.created_at}`} className="hover:bg-white/5">
                                            <td className="px-6 py-4">
                                                <div className="space-y-1">
                                                    <p className="text-sm font-semibold text-white">{getAdminUserLabel(session)}</p>
                                                    <p className="text-xs text-slate-500">{getAdminUserSubLabel(session)}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-xs font-mono text-slate-400">{session.session_id || '-'}</td>
                                            <td className="px-6 py-4 text-xs text-slate-500">{formatAdminDate(session.created_at)}</td>
                                            <td className="px-6 py-4 text-xs text-slate-500">{formatAdminDate(session.expires_at)}</td>
                                            <td className="px-6 py-4">
                                                <div className="flex gap-2">
                                                    <button
                                                        onClick={() => setSecuritySearch(session.user_email || session.user_id || '')}
                                                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-black uppercase tracking-widest text-slate-300 transition-all hover:bg-white/10"
                                                    >
                                                        Filtrer
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            const matchedUser = users.find((user: any) => user.user_id === session.user_id || user.email === session.user_email);
                                                            if (!matchedUser) return;
                                                            handleToggleUser(matchedUser.user_id, matchedUser.is_active !== false);
                                                        }}
                                                        disabled={!users.find((user: any) => user.user_id === session.user_id || user.email === session.user_email)}
                                                        className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-[11px] font-black uppercase tracking-widest text-rose-300 transition-all hover:bg-rose-500/15 disabled:opacity-40"
                                                    >
                                                        Suspendre
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan={5} className="px-6 py-12 text-center text-slate-600 text-sm">
                                                Aucune session active ne correspond aux filtres.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'support' && (
                <div className="space-y-5">
                    <div className="flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
                        <button
                            type="button"
                            onClick={() => setSupportSubTab('tickets')}
                            className={`rounded-xl px-4 py-2 text-xs font-black tracking-wide transition-all cursor-pointer ${
                                supportSubTab === 'tickets'
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            Tickets support{openTickets.length > 0 ? ` (${openTickets.length} ouverts)` : ''}
                        </button>
                        <button
                            type="button"
                            onClick={() => setSupportSubTab('whatsapp')}
                            className={`rounded-xl px-4 py-2 text-xs font-black tracking-wide transition-all cursor-pointer ${
                                supportSubTab === 'whatsapp'
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            WhatsApp Stockman Pro
                        </button>
                    </div>

                    {supportSubTab === 'whatsapp' ? (
                        <AdminWhatsAppPanel showToast={showToast} />
                    ) : (
                        <>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <KpiCard label="Tickets" value={tickets.length} icon={MessageSquare} tone="bg-primary" hint="Total chargé" />
                                <KpiCard label="Ouverts" value={openTickets.length} icon={AlertCircle} tone="bg-amber-500" hint="À répondre" />
                                <KpiCard label="SLA à risque" value={supportInsights.oldOpen.length} icon={Clock} tone="bg-rose-500" hint="Ouverts depuis 2 jours ou plus" />
                                <KpiCard label="Urgents" value={supportInsights.urgent.length} icon={Bell} tone="bg-violet-500" hint="Priorité haute ou ancienneté élevée" />
                            </div>

                            <div className="glass-card overflow-hidden">
                                <div className="p-5 border-b border-white/5 bg-white/5 flex flex-wrap justify-between items-center gap-3">
                                    <div>
                                        <h3 className="text-base font-black text-white uppercase tracking-tighter">Support client ({tickets.length})</h3>
                                        <p className="mt-1 text-xs text-slate-400">
                                            Demandes d'aide liées à l'application : bugs, accès, configuration et questions d'usage.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setGuideTicketsOnly((value) => !value)}
                                            className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition-all ${guideTicketsOnly ? 'border-primary bg-primary text-white' : 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/20'}`}
                                        >
                                            Guide de démarrage ({supportInsights.guideTickets.length}){guideTicketsOnly ? ' · Tout afficher' : ''}
                                        </button>
                                        <button onClick={loadTickets} className="p-2 text-slate-400 hover:text-white transition-all">
                                            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
                                        </button>
                                    </div>
                                </div>
                        <div className="divide-y divide-white/5">
                            {supportInsights.visible.length > 0 ? supportInsights.visible.map((ticket: any) => (
                                <div key={ticket.ticket_id}>
                                    <div className="p-5 hover:bg-white/5 transition-all flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between group">
                                        <div className="flex flex-col gap-3">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`w-2 h-2 rounded-full shrink-0 ${ticket.status === 'open' ? 'bg-rose-500' : ticket.status === 'in_progress' ? 'bg-blue-500' : 'bg-emerald-500'}`} />
                                                <h4 className="text-white font-bold">{ticket.subject}</h4>
                                                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-300">
                                                    {ticket.type || 'Assistance'}
                                                </span>
                                                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest ${ticket.status === 'open' ? 'border-amber-500/20 bg-amber-500/10 text-amber-300' : ticket.status === 'in_progress' ? 'border-blue-500/20 bg-blue-500/10 text-blue-300' : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'}`}>
                                                    {formatSupportTicketStatus(ticket.status)}
                                                </span>
                                                {ticket.ageDays !== null && ticket.ageDays >= 2 ? (
                                                    <span className="rounded-full border border-rose-500/20 bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-rose-300">
                                                        {ticket.ageDays}j
                                                    </span>
                                                ) : null}
                                            </div>
                                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                                <MiniDetail label="Utilisateur" value={ticket.user_name || ticket.user_email || '—'} />
                                                <MiniDetail label="Email" value={ticket.user_email || ticket.email || '—'} />
                                                <MiniDetail label="Plan" value={ticket.plan || '—'} />
                                                <MiniDetail label="Surface" value={formatSupportSurface(ticket.support_surface)} />
                                                <MiniDetail label="Création" value={formatAdminDate(ticket.created_at)} />
                                                <MiniDetail label="Priorité" value={ticket.priority || 'Standard'} />
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-2 lg:justify-end">
                                            {ticket.request_type === 'remote_assistance' && ticket.status !== 'closed' ? (
                                                <button
                                                    onClick={() => handleAssistTicket(ticket)}
                                                    disabled={assistingTicketId === ticket.ticket_id}
                                                    className="px-4 py-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-xs font-black uppercase tracking-widest text-emerald-300 hover:bg-emerald-500 hover:text-white disabled:opacity-50"
                                                >
                                                    {assistingTicketId === ticket.ticket_id ? 'Ouverture...' : 'Accéder au compte'}
                                                </button>
                                            ) : null}
                                            <button
                                                onClick={() => {
                                                    setUserSearch(ticket.user_email || ticket.email || ticket.user_id || '');
                                                    setActiveSection('users');
                                                }}
                                                className="px-4 py-2 rounded-xl border border-white/10 bg-white/5 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10"
                                            >
                                                Voir utilisateur
                                            </button>
                                            <button
                                                onClick={() => { setReplyTicketId(replyTicketId === ticket.ticket_id ? null : ticket.ticket_id); setReplyContent(''); }}
                                                className={`px-4 py-2 rounded-xl border text-xs font-black uppercase tracking-widest transition-all ${replyTicketId === ticket.ticket_id ? 'bg-primary text-white border-primary' : 'bg-white/5 border-white/10 text-slate-400 hover:bg-primary hover:text-white hover:border-primary'}`}
                                            >
                                                Répondre
                                            </button>
                                            {ticket.status !== 'closed' ? (
                                                <button
                                                    onClick={async () => {
                                                        try {
                                                            await adminApi.closeTicket(ticket.ticket_id);
                                                            await loadTickets();
                                                            showToast('Ticket clôturé.');
                                                        } catch {
                                                            showToast('Erreur lors de la clôture.', 'error');
                                                        }
                                                    }}
                                                    className="px-4 py-2 rounded-xl border border-emerald-500/20 bg-white/5 text-xs font-black uppercase tracking-widest text-emerald-300 hover:bg-emerald-500 hover:text-white"
                                                >
                                                    Clôturer
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>
                                    {replyTicketId === ticket.ticket_id && (
                                        <div className="px-5 pb-4 space-y-2 animate-in slide-in-from-top-2 duration-200">
                                            <div className="flex flex-wrap gap-1.5">
                                                {TICKET_TEMPLATES.map(t => (
                                                    <button
                                                        key={t.label}
                                                        onClick={() => setReplyContent(t.text)}
                                                        className="px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest bg-white/5 border border-white/10 text-slate-400 hover:bg-primary/20 hover:text-primary hover:border-primary/30 transition-all"
                                                    >
                                                        {t.label}
                                                    </button>
                                                ))}
                                            </div>
                                            <div className="flex gap-3">
                                                <input
                                                    type="text"
                                                    value={replyContent}
                                                    onChange={e => setReplyContent(e.target.value)}
                                                    onKeyDown={e => e.key === 'Enter' && handleReplyTicket()}
                                                    placeholder="Votre réponse"
                                                    className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white text-sm focus:outline-none focus:border-primary/50 transition-all"
                                                    autoFocus
                                                />
                                                <Button variant="primary" size="sm"
                                                    onClick={handleReplyTicket}
                                                    disabled={replying || !replyContent.trim()}
                                                    className="text-sm"
                                                >
                                                    {replying ? '...' : 'Envoyer'}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )) : (
                                <div className="p-20 text-center text-slate-600 font-black uppercase tracking-widest text-xs opacity-40">{guideTicketsOnly ? "Aucune demande d'aide venue du guide" : 'Tous les tickets sont résolus'}</div>
                            )}
                        </div>
                    </div>
                        </>
                    )}
                </div>
            )}

            {activeSection === 'crm' && (
                <div className="space-y-8">
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <KpiCard label="Clients CRM" value={adminCustomersTotal || adminCustomers.length} icon={Users} tone="bg-primary" hint="Clients créés par les commerçants" />
                        <KpiCard label="Avec dette" value={crmInsights.debtors.length} icon={Wallet} tone="bg-rose-500" hint={formatAdminMoney(crmInsights.totalDebt, 'XOF')} />
                        <KpiCard label="Inactifs" value={crmInsights.inactive.length} icon={Clock} tone="bg-amber-500" hint="Sans achat récent ou sans achat" />
                        <KpiCard label="VIP" value={crmInsights.vip.length} icon={Crown} tone="bg-violet-500" hint="Clients fidélité élevés" />
                        <KpiCard label="Panier historique" value={formatAdminMoney(crmInsights.averageSpent, 'XOF')} icon={TrendingUp} tone="bg-emerald-500" hint="Dépense moyenne par client" />
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                                <h3 className="text-base font-black text-white uppercase tracking-tighter">
                                    CRM clients {crmLoading ? '' : `(${adminCustomers.length}/${adminCustomersTotal || adminCustomers.length})`}
                                </h3>
                                <p className="mt-1 text-xs text-slate-500">Clients ajoutés par les commerçants, avec dette, fidélité, boutique et activité commerciale.</p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
                                <div className="relative w-full sm:w-80">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15} />
                                    <input
                                        type="text"
                                        value={crmSearch}
                                        onChange={e => setCrmSearch(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && loadCrmCustomers()}
                                        placeholder="Nom, téléphone..."
                                        className="w-full bg-white/5 border border-white/10 rounded-xl py-2 pl-9 pr-4 text-sm text-white focus:outline-none focus:border-primary/50 transition-all"
                                    />
                                </div>
                                <button onClick={loadCrmCustomers} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10">
                                    <RefreshCw size={14} className={crmLoading ? 'animate-spin' : ''} />
                                    Rechercher
                                </button>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-white/5">
                                        <th className="px-6 py-4">Client</th>
                                        <th className="px-6 py-4">Commerçant</th>
                                        <th className="px-6 py-4">Boutique</th>
                                        <th className="px-6 py-4">Fidélité</th>
                                        <th className="px-6 py-4">Dette</th>
                                        <th className="px-6 py-4">Achats</th>
                                        <th className="px-6 py-4">Dernier achat</th>
                                        <th className="px-6 py-4">Création</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5 text-sm">
                                    {adminCustomers.map((customer: any) => (
                                        <tr key={customer.customer_id || `${customer.user_id}-${customer.name}-${customer.created_at}`} className="hover:bg-white/5 transition-all">
                                            <td className="px-6 py-4">
                                                <p className="text-white font-bold">{customer.name || 'Client sans nom'}</p>
                                                <p className="text-[11px] text-slate-500">{customer.phone || customer.email || '—'}</p>
                                                <p className="text-[10px] text-slate-600 font-mono">{customer.customer_id || '—'}</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className="text-slate-300 font-semibold">{customer.owner_name || customer.user_name || customer.owner_email || '—'}</p>
                                                <p className="text-[10px] text-slate-500">{customer.owner_email || customer.user_id || '—'}</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className="text-slate-300">{customer.store_name || '—'}</p>
                                                <p className="text-[10px] text-slate-600 font-mono">{customer.store_id || '—'}</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className="inline-flex rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300">
                                                    {customer.tier || customer.loyalty_tier || customer.category || 'Standard'}
                                                </span>
                                                <p className="mt-1 text-[11px] text-slate-500">{customer.loyalty_points || 0} point(s)</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className={Number(customer.current_debt || 0) > 0 ? 'text-rose-300 font-black' : 'text-slate-500'}>
                                                    {formatAdminMoney(customer.current_debt || 0, customer.currency || 'XOF')}
                                                </p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className="text-emerald-300 font-black">{formatAdminMoney(customer.total_spent || 0, customer.currency || 'XOF')}</p>
                                                <p className="text-[11px] text-slate-500">{customer.visits || customer.purchase_count || 0} passage(s)</p>
                                            </td>
                                            <td className="px-6 py-4 text-xs text-slate-400">{formatAdminDate(customer.last_purchase_date)}</td>
                                            <td className="px-6 py-4 text-xs text-slate-400">{formatAdminDate(customer.created_at)}</td>
                                        </tr>
                                    ))}
                                    {adminCustomers.length === 0 && (
                                        <tr><td colSpan={8} className="px-6 py-16 text-center text-slate-600">Aucun client CRM ne correspond aux filtres.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'leads' && (
                <div className="space-y-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <KpiCard label="Messages entrants" value={leadContacts.length} icon={Mail} tone="bg-blue-500" hint="Leads marketing" />
                        <KpiCard label="Abonnés newsletter" value={leadSubscribers.length} icon={Newspaper} tone="bg-emerald-500" hint="Leads marketing" />
                    </div>

                    {leadsLoading && (
                        <div className="text-center py-12 text-slate-500">Chargement...</div>
                    )}

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5">
                            <div className="flex items-center gap-3">
                                <Mail size={20} className="text-blue-400" />
                                <h4 className="text-base font-black text-white uppercase tracking-tighter">Messages de contact</h4>
                                <span className="text-xs text-slate-500 ml-auto">{leadContacts.length} message(s)</span>
                            </div>
                        </div>
                        <div className="divide-y divide-white/5 max-h-[500px] overflow-y-auto custom-scrollbar">
                            {leadContacts.filter(Boolean).length > 0 ? leadContacts.filter(Boolean).map((c: any) => (
                                <div key={c._id || c.email + c.created_at} className="p-5 hover:bg-white/5 transition-all">
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="space-y-1.5 flex-1">
                                            <div className="flex items-center gap-3">
                                                <span className="text-sm font-bold text-white">{c.name}</span>
                                                {c.type && (
                                                    <span className="rounded-full border border-blue-500/20 bg-blue-500/10 text-blue-300 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest">
                                                        {c.type}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs text-primary">{c.email}</p>
                                            {c.company && <p className="text-xs text-slate-500"> {c.company}</p>}
                                            <p className="text-sm text-slate-300 leading-relaxed mt-2">{c.message}</p>
                                        </div>
                                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest whitespace-nowrap">
                                            {formatAdminDate(c.created_at)}
                                        </span>
                                    </div>
                                </div>
                            )) : !leadsLoading ? (
                                <div className="p-12 text-center text-slate-600 text-sm">
                                    Aucun message de contact pour le moment.
                                </div>
                            ) : null}
                        </div>
                    </div>

                    <div className="glass-card overflow-hidden">
                        <div className="p-5 border-b border-white/5 bg-white/5">
                            <div className="flex items-center gap-3">
                                <Newspaper size={20} className="text-emerald-400" />
                                <h4 className="text-base font-black text-white uppercase tracking-tighter">Abonnés newsletter</h4>
                                <span className="text-xs text-slate-500 ml-auto">{leadSubscribers.length} abonné(s)</span>
                            </div>
                        </div>
                        <div className="divide-y divide-white/5 max-h-[400px] overflow-y-auto custom-scrollbar">
                            {leadSubscribers.filter(Boolean).length > 0 ? leadSubscribers.filter(Boolean).map((s: any) => (
                                <div key={s._id || s.email} className="p-4 hover:bg-white/5 transition-all flex items-center justify-between">
                                    <span className="text-sm font-semibold text-white">{s.email}</span>
                                    <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                                        {formatAdminDate(s.created_at)}
                                    </span>
                                </div>
                            )) : !leadsLoading ? (
                                <div className="p-12 text-center text-slate-600 text-sm">
                                    Aucun abonné newsletter pour le moment.
                                </div>
                            ) : null}
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'app_updates' && <AppUpdateNotificationsPanel />}

            {activeSection === 'broadcast' && (
                <div className="grid grid-cols-1 xl:grid-cols-[1.1fr,0.9fr] gap-8">
                    <div className="glass-card p-8 bg-gradient-to-br from-primary/5 to-transparent">
                        <div className="flex items-center gap-3 mb-8">
                            <Bell size={28} className="text-primary" />
                            <h3 className="text-2xl font-black text-white uppercase tracking-tighter">Communication admin</h3>
                        </div>
                        <div className="space-y-5">
                            <div className="flex flex-col gap-2">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Titre</label>
                                <input
                                    type="text"
                                    value={broadcastForm.title}
                                    onChange={e => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                                    className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 transition-all"
                                    placeholder="Ex: Nouvelle mise à jour disponible"
                                />
                            </div>
                            <div className="flex flex-col gap-2">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Message</label>
                                <textarea
                                    value={broadcastForm.message}
                                    onChange={e => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                                    rows={5}
                                    className="bg-white/5 border border-white/10 rounded-xl p-4 text-white focus:outline-none focus:border-primary/50 transition-all resize-none"
                                    placeholder="Contenu du message"
                                />
                            </div>
                            <div className="rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-[10px] font-black uppercase tracking-widest text-violet-300">Aide IA</p>
                                        <p className="mt-1 text-xs text-slate-400">Génère un titre, un message court et une destination. L'envoi reste manuel.</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={generateBroadcastWithAi}
                                        disabled={broadcastAiGenerating}
                                        className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-black uppercase tracking-widest text-white transition-all hover:bg-violet-400 disabled:opacity-50"
                                    >
                                        {broadcastAiGenerating ? 'Génération...' : 'Générer'}
                                    </button>
                                </div>
                                <textarea
                                    value={broadcastAiObjective}
                                    onChange={e => setBroadcastAiObjective(e.target.value)}
                                    rows={3}
                                    className="w-full resize-none rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-white outline-none transition-all focus:border-violet-400/60"
                                    placeholder="Objectif : relancer les comptes sans produits, annoncer une nouveauté, guider vers l'assistance..."
                                />
                                {broadcastAiRationale ? (
                                    <p className="text-xs text-slate-500">{broadcastAiRationale}</p>
                                ) : null}
                            </div>
                            <div className="flex flex-col gap-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Cible</label>
                                <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                                    {[
                                        { id: 'all' as AdminMessageTarget, label: 'Tous' },
                                        { id: 'anonymous_installations' as AdminMessageTarget, label: 'Installations sans compte' },
                                        { id: 'shopkeeper' as AdminMessageTarget, label: 'Commerçants' },
                                        { id: 'supplier' as AdminMessageTarget, label: 'Fournisseurs' },
                                        { id: 'staff' as AdminMessageTarget, label: 'Staff' },
                                        { id: 'specific' as AdminMessageTarget, label: 'Utilisateur' },
                                    ].map(target => {
                                        const active = broadcastForm.target === target.id;
                                        return (
                                            <button
                                                key={target.id}
                                                type="button"
                                                onClick={() => setBroadcastForm(current => ({
                                                    ...current,
                                                    target: target.id,
                                                    targetUserIds: target.id === 'specific' ? current.targetUserIds : [],
                                                    channels: target.id === 'anonymous_installations' ? ['push'] : current.channels,
                                                }))}
                                                className={`rounded-xl border px-3 py-2 text-xs font-black uppercase tracking-widest transition-all ${active ? 'border-primary/40 bg-primary/15 text-primary' : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10'}`}
                                            >
                                                {target.label}
                                            </button>
                                        );
                                    })}
                                </div>
                                {broadcastForm.target === 'specific' ? (
                                    <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 space-y-4">
                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr,160px,160px]">
                                            <div className="relative">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
                                                <input
                                                    type="text"
                                                    value={messageUserSearch}
                                                    onChange={e => setMessageUserSearch(e.target.value)}
                                                    className="w-full bg-white/5 border border-white/10 rounded-xl py-3 pl-9 pr-4 text-white focus:outline-none focus:border-primary/50 transition-all"
                                                    placeholder="Nom, e-mail ou ID utilisateur"
                                                />
                                            </div>
                                            <select
                                                value={messageUserPlanFilter}
                                                onChange={e => setMessageUserPlanFilter(e.target.value)}
                                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                            >
                                                <option value="">Tous les plans</option>
                                                <option value="starter">Starter</option>
                                                <option value="pro">Pro</option>
                                                <option value="enterprise">Enterprise</option>
                                            </select>
                                            <select
                                                value={messageUserCountryFilter}
                                                onChange={e => setMessageUserCountryFilter(e.target.value)}
                                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                            >
                                                <option value="">Tous les pays</option>
                                                {messageRecipientCountries.map(country => (
                                                    <option key={country} value={country}>{country}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setBroadcastForm(current => ({ ...current, targetUserIds: Array.from(new Set([...current.targetUserIds, ...filteredMessageRecipients.map(user => user.user_id)])) }))}
                                                disabled={!filteredMessageRecipients.length}
                                                className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-black uppercase tracking-widest text-primary disabled:opacity-40"
                                            >
                                                Sélectionner les résultats
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setBroadcastForm(current => ({ ...current, targetUserIds: [] }))}
                                                disabled={!broadcastForm.targetUserIds.length}
                                                className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-black uppercase tracking-widest text-rose-300 disabled:opacity-40"
                                            >
                                                Vider
                                            </button>
                                            <span className="text-xs font-bold text-slate-400">{broadcastForm.targetUserIds.length} destinataire(s) sélectionné(s)</span>
                                        </div>
                                        <div className="max-h-64 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5">
                                            {filteredMessageRecipients.length > 0 ? filteredMessageRecipients.map(user => {
                                                const selected = broadcastForm.targetUserIds.includes(user.user_id);
                                                return (
                                                    <button
                                                        key={user.user_id}
                                                        type="button"
                                                        onClick={() => toggleMessageRecipient(user.user_id)}
                                                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-all ${selected ? 'bg-primary/10' : 'hover:bg-white/5'}`}
                                                    >
                                                        <div>
                                                            <p className="text-sm font-bold text-white">{user.name || user.email || user.user_id}</p>
                                                            <p className="text-xs text-slate-500">{user.email || user.user_id}</p>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="rounded-full border border-white/10 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-slate-400">{user.plan || 'starter'}</span>
                                                            <span className="rounded-full border border-white/10 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-slate-400">{user.country_code || '—'}</span>
                                                            <span className={`h-4 w-4 rounded border ${selected ? 'border-primary bg-primary' : 'border-white/20 bg-white/5'}`} />
                                                        </div>
                                                    </button>
                                                );
                                            }) : (
                                                <div className="px-4 py-6 text-center text-sm text-slate-500">Aucun utilisateur actif ne correspond aux filtres.</div>
                                            )}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                            {broadcastForm.target === 'anonymous_installations' ? (
                                <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 space-y-3">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Filtres installations sans compte</p>
                                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                                        <select
                                            value={broadcastForm.installationCountry}
                                            onChange={e => setBroadcastForm(current => ({ ...current, installationCountry: e.target.value }))}
                                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                        >
                                            {ADMIN_INSTALLATION_COUNTRIES.map(item => (
                                                <option key={item.code} value={item.code}>{item.label}</option>
                                            ))}
                                        </select>
                                        <select
                                            value={broadcastForm.installationLanguage}
                                            onChange={e => setBroadcastForm(current => ({ ...current, installationLanguage: e.target.value }))}
                                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                        >
                                            {ADMIN_INSTALLATION_LANGUAGES.map(item => (
                                                <option key={item.code} value={item.code}>{item.label}</option>
                                            ))}
                                        </select>
                                        <select
                                            value={broadcastForm.installationPlatform}
                                            onChange={e => setBroadcastForm(current => ({ ...current, installationPlatform: e.target.value }))}
                                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                        >
                                            {ADMIN_INSTALLATION_PLATFORMS.map(item => (
                                                <option key={item.code} value={item.code}>{item.label}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <p className="text-xs text-slate-500">Les installations sans compte reçoivent uniquement des notifications push.</p>
                                </div>
                            ) : null}
                            <div className="flex flex-col gap-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Destination au clic</label>
                                <select
                                    value={broadcastForm.destination}
                                    onChange={e => setBroadcastForm(current => ({ ...current, destination: e.target.value }))}
                                    className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                                >
                                    {ADMIN_MESSAGE_DESTINATIONS.map(destination => (
                                        <option key={destination.id} value={destination.id}>{destination.label}</option>
                                    ))}
                                </select>
                            </div>
                            {broadcastForm.target !== 'anonymous_installations' && (
                                broadcastActionLink ? (
                                    <fieldset className="grid min-w-0 gap-3 rounded-lg border border-white/10 p-3">
                                        <legend className="px-1 text-sm font-semibold">Bouton de lien</legend>
                                        <button type="button" onClick={() => setBroadcastActionLink(null)} aria-label="Retirer le bouton de lien" title="Retirer le bouton de lien" className="justify-self-end rounded-lg p-2 hover:bg-white/10">
                                            <X size={18} />
                                        </button>
                                        {(['label', 'url'] as const).map(field => (
                                            <label key={field} className="grid min-w-0 gap-1.5 text-sm">
                                                {field === 'label' ? 'Texte du bouton' : 'Adresse du lien (HTTPS)'}
                                                <input
                                                    type={field === 'url' ? 'url' : 'text'}
                                                    maxLength={field === 'url' ? ADMIN_MESSAGE_ACTION_URL_LIMIT : ADMIN_MESSAGE_ACTION_LABEL_LIMIT}
                                                    value={broadcastActionLink[field]}
                                                    onChange={event => setBroadcastActionLink({ ...broadcastActionLink, [field]: event.target.value })}
                                                    className="min-w-0 rounded-lg border border-white/10 bg-white/5 px-4 py-3 text-white focus:border-primary/50 focus:outline-none"
                                                />
                                            </label>
                                        ))}
                                    </fieldset>
                                ) : (
                                    <button type="button" onClick={() => setBroadcastActionLink({ label: '', url: '' })} className="flex min-h-11 items-center gap-2 self-start rounded-lg px-2 text-sm font-semibold text-primary hover:bg-primary/10">
                                        <Link2 size={18} /> Ajouter un bouton de lien
                                    </button>
                                )
                            )}
                            <div className="flex flex-col gap-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Canaux</label>
                                <div className="flex flex-wrap gap-2">
                                    {[
                                        { id: 'in_app' as AdminChannel, label: 'In-app' },
                                        { id: 'push' as AdminChannel, label: 'Push' },
                                        { id: 'email' as AdminChannel, label: 'Email' },
                                    ].map(channel => {
                                        const active = broadcastForm.channels.includes(channel.id);
                                        const locked = channel.id === 'in_app' || broadcastForm.target === 'anonymous_installations';
                                        return (
                                            <button
                                                key={channel.id}
                                                type="button"
                                                onClick={() => toggleBroadcastChannel(channel.id)}
                                                disabled={locked}
                                                className={`rounded-full border px-4 py-2 text-xs font-black uppercase tracking-widest transition-all ${active ? 'border-primary/40 bg-primary/15 text-primary' : 'border-white/10 bg-white/5 text-slate-400'} ${locked ? 'opacity-80' : 'hover:bg-white/10'}`}
                                            >
                                                {channel.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <Button variant="primary" size="lg"
                                onClick={async () => {
                                    if (!broadcastForm.message.trim()) return;
                                    const actionLink = broadcastForm.target !== 'anonymous_installations' && broadcastActionLink
                                        ? { label: broadcastActionLink.label.trim(), url: broadcastActionLink.url.trim() }
                                        : undefined;
                                    if (actionLink && (!actionLink.label || !isAdminMessageActionUrl(actionLink.url))) {
                                        showToast('Saisissez le texte du bouton et une adresse HTTPS valide.', 'error');
                                        return;
                                    }
                                    if (broadcastForm.target === 'specific' && !broadcastForm.targetUserIds.length) {
                                        showToast('Veuillez sélectionner au moins un utilisateur.', 'error');
                                        return;
                                    }
                                    setSaving(true);
                                    try {
                                        const selectedDestination = ADMIN_MESSAGE_DESTINATIONS.find(destination => destination.id === broadcastForm.destination);
                                        const target = broadcastForm.target === 'specific'
                                            ? `selected_users:${broadcastForm.targetUserIds.length}`
                                            : broadcastForm.target;
                                        await adminApi.sendMessage({
                                            title: broadcastForm.title || 'Stockman',
                                            content: broadcastForm.message,
                                            target,
                                            recipient_user_ids: broadcastForm.target === 'specific' ? broadcastForm.targetUserIds : undefined,
                                            type: broadcastForm.target === 'all' ? 'broadcast' : broadcastForm.target === 'specific' ? 'individual' : 'announcement',
                                            channels: broadcastForm.target === 'anonymous_installations' ? ['push'] : broadcastForm.channels,
                                            installation_language: broadcastForm.target === 'anonymous_installations' && broadcastForm.installationLanguage !== 'all' ? broadcastForm.installationLanguage : undefined,
                                            installation_country_code: broadcastForm.target === 'anonymous_installations' && broadcastForm.installationCountry !== 'all' ? broadcastForm.installationCountry : undefined,
                                            installation_platform: broadcastForm.target === 'anonymous_installations' && broadcastForm.installationPlatform !== 'all' ? broadcastForm.installationPlatform : undefined,
                                            deeplink: selectedDestination?.deeplink,
                                            action_link: actionLink,
                                        });
                                        showToast('Message envoyé.');
                                        setBroadcastActionLink(null);
                                        setBroadcastForm({
                                            title: '',
                                            message: '',
                                            target: 'all',
                                            targetUserIds: [],
                                            channels: ['in_app', 'push'],
                                            destination: 'none',
                                            installationLanguage: 'all',
                                            installationCountry: 'all',
                                            installationPlatform: 'all',
                                        });
                                        setBroadcastAiObjective('');
                                        setBroadcastAiRationale('');
                                        await loadBroadcastHistory();
                                    } catch {
                                        showToast("Erreur lors de l'envoi.", 'error');
                                    } finally {
                                        setSaving(false);
                                    }
                                }}
                                disabled={saving || !broadcastForm.message.trim()}
                                className="w-full uppercase tracking-widest"
                            >
                                {saving ? 'Envoi en cours...' : 'Envoyer la communication'}
                            </Button>
                        </div>
                    </div>

                    <div className="space-y-6">
                        <div className="glass-card p-6 border-amber-500/20 bg-amber-500/5">
                            <h4 className="text-amber-400 font-black uppercase tracking-widest text-xs mb-3">Attention</h4>
                            <p className="text-slate-400 text-sm leading-relaxed">
                                La cible peut être globale, par rôle ou limitée à un utilisateur. Vérifiez le contenu et les canaux avant l'envoi.
                            </p>
                        </div>
                        <div className="glass-card p-6">
                            <h4 className="text-slate-400 font-black uppercase tracking-widest text-xs mb-4">Aperçu mobile</h4>
                            <div className="bg-[#020617] rounded-2xl p-6 border border-white/10 flex flex-col items-center justify-center text-center gap-3 min-h-[180px]">
                                <Bell size={24} className="text-primary" />
                                <p className="text-white font-black text-sm">{broadcastForm.title || 'Titre du message'}</p>
                                <p className="text-slate-500 text-xs px-4 leading-relaxed">{broadcastForm.message || 'Le contenu apparaîtra ici.'}</p>
                                {broadcastForm.target !== 'anonymous_installations' && Boolean(broadcastActionLink?.label.trim()) && (
                                    <span className="inline-flex max-w-full items-center gap-2 break-all rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary">
                                        <ExternalLink size={14} className="shrink-0" /> {broadcastActionLink?.label.trim()}
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className="glass-card overflow-hidden">
                            <div className="p-5 border-b border-white/5 bg-white/5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                                <div>
                                    <h4 className="text-base font-black text-white uppercase tracking-tighter">Historique des messages</h4>
                                    <p className="mt-1 text-xs text-slate-500">{messageHistoryTotal} message(s) archivé(s) pour suivi admin.</p>
                                </div>
                                <select
                                    value={messageTypeFilter}
                                    onChange={(e) => setMessageTypeFilter(e.target.value as typeof messageTypeFilter)}
                                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white outline-none transition-all focus:border-primary/40"
                                >
                                    <option value="all">Tous les types</option>
                                    <option value="broadcast">Broadcast</option>
                                    <option value="announcement">Annonce</option>
                                    <option value="individual">Individuel</option>
                                </select>
                            </div>
                            <div className="divide-y divide-white/5 max-h-[520px] overflow-y-auto custom-scrollbar">
                                {messageHistory.filter(Boolean).length > 0 ? messageHistory.filter(Boolean).map((message: any) => (
                                    <div key={message.message_id || `${message.sent_at}-${message.title}`} className="p-5 hover:bg-white/5 transition-all">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div className="space-y-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${message.type === 'broadcast'
                                                        ? 'border-violet-500/20 bg-violet-500/10 text-violet-300'
                                                        : message.type === 'individual'
                                                            ? 'border-sky-500/20 bg-sky-500/10 text-sky-300'
                                                            : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                                                        }`}>
                                                        {message.type || 'message'}
                                                    </span>
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                                                        {formatAdminDate(message.sent_at)}
                                                    </span>
                                                </div>
                                                <h5 className="text-sm font-bold text-white">{message.title || 'Sans titre'}</h5>
                                                <p className="text-sm leading-relaxed text-slate-300">{message.content}</p>
                                                {message.action_link?.label && typeof message.action_link.url === 'string' && isAdminMessageActionUrl(message.action_link.url) && (
                                                    <a href={message.action_link.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex max-w-full items-center gap-2 break-all text-sm text-primary underline">
                                                        <ExternalLink size={14} className="shrink-0" /> {message.action_link.label}
                                                    </a>
                                                )}
                                            </div>
                                            <div className="min-w-[180px] space-y-1 text-right">
                                                <p className="text-xs text-slate-500">Cible</p>
                                                <p className="text-sm font-semibold text-white">{formatAdminMessageTarget(message.target)}</p>
                                                <p className="text-xs text-slate-500">Envoyé par {message.sent_by || 'admin'}</p>
                                                {message.message_id ? (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            const ok = await confirmDialog({
                                                                title: 'Supprimer ce message ?',
                                                                message: `Le message « ${message.title || 'Sans titre'} » sera supprimé définitivement.`,
                                                                confirmLabel: 'Supprimer',
                                                                danger: true,
                                                            });
                                                            if (!ok) return;
                                                            try {
                                                                await adminApi.deleteMessage(message.message_id);
                                                                setMessageHistory((prev: any[]) => prev.filter((item: any) => item?.message_id !== message.message_id));
                                                                setMessageHistoryTotal((prev: number) => Math.max(0, prev - 1));
                                                                showToast('Message supprimé.');
                                                            } catch {
                                                                showToast('Impossible de supprimer ce message.', 'error');
                                                            }
                                                        }}
                                                        className="mt-1 inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-300 transition-all hover:bg-rose-500/20"
                                                    >
                                                        <Trash2 size={12} /> Supprimer
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    </div>
                                )) : (
                                    <div className="p-12 text-center text-slate-600 text-sm">
                                        Aucun message admin pour ce filtre.
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeSection === 'modules' && myAccess?.is_superadmin && (
                <div className="space-y-5">
                    <div className="flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
                        {([
                            { id: 'modules', label: 'Modules' },
                            { id: 'stripe', label: 'Paiements (Stripe)' },
                            { id: 'mobile_money', label: 'Wave et Orange Money' },
                            { id: 'boxtal', label: 'Livraison (Boxtal)' },
                            { id: 'ai', label: 'Connecteur IA' },
                            { id: 'studio', label: 'Modèles Studio' },
                            { id: 'netim', label: 'Domaines Netim' },
                        ] as const).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setModulesSubTab(tab.id)}
                                className={`rounded-xl px-4 py-2 text-xs font-black tracking-wide transition-all cursor-pointer ${
                                    modulesSubTab === tab.id
                                        ? 'bg-primary text-white shadow-sm'
                                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    {modulesSubTab === 'modules' && <AdminModulesPanel showToast={showToast} />}
                    {modulesSubTab === 'stripe' && (
                        <div className="space-y-5">
                            <AdminStripeMethodsPanel showToast={showToast} />
                            <AdminTapToPayPanel showToast={showToast} />
                        </div>
                    )}
                    {modulesSubTab === 'mobile_money' && <AdminMobileMoneyPanel showToast={showToast} />}
                    {modulesSubTab === 'boxtal' && <AdminBoxtalOffersPanel showToast={showToast} />}
                    {modulesSubTab === 'ai' && <AdminAiConnectionsPanel showToast={showToast} />}
                    {modulesSubTab === 'studio' && <AdminStudioModelsPanel showToast={showToast} />}
                    {modulesSubTab === 'netim' && <AdminNetimDomainsPanel showToast={showToast} />}
                </div>
            )}

            {activeSection === 'legal' && (
                <div className="grid grid-cols-1 gap-8">
                    <div className="glass-card p-6 border border-primary/10 bg-primary/5">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h3 className="text-2xl font-black text-white uppercase tracking-tighter">Documents juridiques</h3>
                                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
                                    Modifiez ici les CGU et la politique de confidentialité affichées dans l'application. Les changements sont enregistrés en base et deviennent la source affichée aux utilisateurs.
                                </p>
                            </div>
                            <button
                                onClick={loadLegalDocuments}
                                className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all"
                                title="Rafraîchir"
                            >
                                <RefreshCw size={18} />
                            </button>
                        </div>
                    </div>

                    {legalLoading ? (
                        <div className="glass-card p-12 flex items-center justify-center">
                            <div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-8">
                            <div className="glass-card p-8 border border-emerald-500/20">
                                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h4 className="text-xl font-black text-white">Conformité Caisse &amp; Attestation Éditeur</h4>
                                            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-sky-300">
                                                France · BOI-LETTRE-000242
                                            </span>
                                            {fiscalSettings && (
                                                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest ${fiscalSettings.signed_hmac ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'}`}>
                                                    {fiscalSettings.signed_hmac ? 'HMAC actif' : 'HMAC manquant'}
                                                </span>
                                            )}
                                            {fiscalSettings && (
                                                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest ${(fiscalSettings.editor_config?.missing_editor_fields || []).length === 0 ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-300'}`}>
                                                    {(fiscalSettings.editor_config?.missing_editor_fields || []).length === 0
                                                        ? 'Mentions complètes'
                                                        : `${fiscalSettings.editor_config.missing_editor_fields.length} champ(s) manquant(s)`}
                                                </span>
                                            )}
                                        </div>
                                        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
                                            Ces mentions remplissent la partie Éditeur de l&apos;attestation individuelle de conformité fiscale (visible uniquement pour les commerces situés en France / DOM-TOM). Elles n&apos;apparaissent jamais sur les tickets ni sur les factures clients.
                                        </p>
                                        {fiscalSettings?.editor_config?.updated_at && (
                                            <p className="mt-2 text-xs font-bold uppercase tracking-widest text-slate-500">
                                                Dernière mise à jour : {formatAdminDate(fiscalSettings.editor_config.updated_at)}
                                                {fiscalSettings.editor_config.updated_by ? ` · ${fiscalSettings.editor_config.updated_by}` : ''}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            disabled={fiscalPreviewLoading}
                                            onClick={async () => {
                                                setFiscalPreviewLoading(true);
                                                try {
                                                    const html = await adminApi.previewFiscalAttestationHtml();
                                                    const win = window.open('', '_blank', 'width=860,height=920');
                                                    if (!win) {
                                                        showToast("Autorisez l'ouverture de fenêtre pour afficher l'aperçu.", 'error');
                                                        return;
                                                    }
                                                    win.document.write(html);
                                                    win.document.close();
                                                } catch {
                                                    showToast("Impossible de générer l'aperçu de l'attestation.", 'error');
                                                } finally {
                                                    setFiscalPreviewLoading(false);
                                                }
                                            }}
                                            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-slate-200 hover:bg-white/10 disabled:opacity-50"
                                        >
                                            {fiscalPreviewLoading ? 'Ouverture...' : "Prévisualiser l'attestation"}
                                        </button>
                                        <Button
                                            variant="primary"
                                            size="md"
                                            disabled={fiscalSaving}
                                            onClick={async () => {
                                                setFiscalSaving(true);
                                                try {
                                                    const updated = await adminApi.updateFiscalSettings(fiscalEditorForm);
                                                    syncFiscalSettingsState(updated);
                                                    showToast('Mentions légales éditeur enregistrées.');
                                                } catch (err: any) {
                                                    showToast(err?.message || "Impossible d'enregistrer les mentions éditeur.", 'error');
                                                } finally {
                                                    setFiscalSaving(false);
                                                }
                                            }}
                                            className="text-xs uppercase tracking-widest"
                                        >
                                            {fiscalSaving ? 'Enregistrement...' : 'Enregistrer les mentions'}
                                        </Button>
                                    </div>
                                </div>

                                {fiscalSettings && (
                                    <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-3">
                                        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Boutiques</div>
                                            <div className="mt-1 text-lg font-black text-white">{fiscalSettings.active_stores_count ?? 0}</div>
                                        </div>
                                        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Inscriptions</div>
                                            <div className="mt-1 text-lg font-black text-white">{fiscalSettings.total_entries ?? 0}</div>
                                        </div>
                                        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Clôtures Z</div>
                                            <div className="mt-1 text-lg font-black text-white">{fiscalSettings.total_closures ?? 0}</div>
                                        </div>
                                        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Archives</div>
                                            <div className="mt-1 text-lg font-black text-white">{fiscalSettings.total_archives ?? 0}</div>
                                        </div>
                                        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Conservés 6 ans</div>
                                            <div className="mt-1 text-lg font-black text-white">{fiscalSettings.retention_accounts_count ?? 0}</div>
                                        </div>
                                    </div>
                                )}

                                <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Raison sociale / Nom commercial</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.editor_name}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, editor_name: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="Ex. Youssoupha Saer Ba (Stockman Pro)"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Forme juridique &amp; immatriculation</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.editor_legal_form}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, editor_legal_form: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="Ex. Entreprise individuelle — RCS Compiègne 102 141 876"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">SIRET (14 chiffres)</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.editor_siret}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, editor_siret: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-mono text-white outline-none focus:border-primary/40"
                                            placeholder="10214187600015"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Version du logiciel</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.software_version}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, software_version: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="1.0.26"
                                        />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Adresse du siège</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.editor_address}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, editor_address: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="19 Rue de Vez, 60800 Crépy-en-Valois, France"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Nom du signataire</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.signatory_name}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, signatory_name: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="Youssoupha Saer Ba"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Fonction du signataire</label>
                                        <input
                                            type="text"
                                            value={fiscalEditorForm.signatory_role}
                                            onChange={(e) => setFiscalEditorForm((prev) => ({ ...prev, signatory_role: e.target.value }))}
                                            className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none focus:border-primary/40"
                                            placeholder="Fondateur / Entrepreneur individuel"
                                        />
                                    </div>
                                </div>
                                {fiscalSettings?.scheduler && (
                                    <p className="mt-4 text-xs text-slate-400">
                                        Tâche automatique clôtures &amp; archives :{' '}
                                        <span className={fiscalSettings.scheduler.status === 'error' ? 'text-rose-300 font-bold' : 'text-emerald-300 font-bold'}>
                                            {fiscalSettings.scheduler.status}
                                        </span>
                                        {fiscalSettings.scheduler.last_run ? ` · dernière exécution ${formatAdminDate(fiscalSettings.scheduler.last_run)}` : ''}
                                    </p>
                                )}
                            </div>

                            <div className="glass-card p-8">
                                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                    <div>
                                        <h4 className="text-xl font-black text-white">Conditions générales d'utilisation</h4>
                                        <p className="mt-2 text-sm leading-relaxed text-slate-400">
                                            Version française de référence affichée dans l'application pour les CGU.
                                        </p>
                                        <p className="mt-2 text-xs font-bold uppercase tracking-widest text-slate-500">
                                            Dernière mise à jour : {formatAdminDate(cguUpdatedAt)}
                                        </p>
                                    </div>
                                    <Button variant="primary" size="md"
                                        onClick={async () => {
                                            setLegalSaving('cgu');
                                            try {
                                                await adminApi.updateCGU(cguContent);
                                                await loadLegalDocuments();
                                                showToast('CGU mises à jour.');
                                            } catch {
                                                showToast("Impossible d'enregistrer les CGU.", 'error');
                                            } finally {
                                                setLegalSaving(null);
                                            }
                                        }}
                                        disabled={legalSaving === 'cgu' || !cguContent.trim()}
                                        className="text-sm uppercase tracking-widest"
                                    >
                                        {legalSaving === 'cgu' ? 'Enregistrement...' : 'Enregistrer les CGU'}
                                    </Button>
                                </div>
                                <textarea
                                    value={cguContent}
                                    onChange={(e) => setCguContent(e.target.value)}
                                    rows={28}
                                    className="mt-6 min-h-[560px] w-full rounded-2xl border border-white/10 bg-white/5 p-5 text-sm leading-6 text-white outline-none transition-all focus:border-primary/40"
                                    placeholder="Saisissez ici les CGU au format Markdown."
                                />
                            </div>

                            <div className="glass-card p-8">
                                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                    <div>
                                        <h4 className="text-xl font-black text-white">Politique de confidentialité</h4>
                                        <p className="mt-2 text-sm leading-relaxed text-slate-400">
                                            Version française de référence affichée dans l'application pour la confidentialité et la protection des données.
                                        </p>
                                        <p className="mt-2 text-xs font-bold uppercase tracking-widest text-slate-500">
                                            Dernière mise à jour : {formatAdminDate(privacyUpdatedAt)}
                                        </p>
                                    </div>
                                    <Button variant="primary" size="md"
                                        onClick={async () => {
                                            setLegalSaving('privacy');
                                            try {
                                                await adminApi.updatePrivacy(privacyContent);
                                                await loadLegalDocuments();
                                                showToast('Politique de confidentialité mise à jour.');
                                            } catch {
                                                showToast("Impossible d'enregistrer la politique de confidentialité.", 'error');
                                            } finally {
                                                setLegalSaving(null);
                                            }
                                        }}
                                        disabled={legalSaving === 'privacy' || !privacyContent.trim()}
                                        className="text-sm uppercase tracking-widest"
                                    >
                                        {legalSaving === 'privacy' ? 'Enregistrement...' : 'Enregistrer la politique'}
                                    </Button>
                                </div>
                                <textarea
                                    value={privacyContent}
                                    onChange={(e) => setPrivacyContent(e.target.value)}
                                    rows={28}
                                    className="mt-6 min-h-[560px] w-full rounded-2xl border border-white/10 bg-white/5 p-5 text-sm leading-6 text-white outline-none transition-all focus:border-primary/40"
                                    placeholder="Saisissez ici la politique de confidentialité au format Markdown."
                                />
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* -- AI USAGE -- */}
            {activeSection === 'ai_usage' && (
                <div className="space-y-8">
                    {!aiUsageStats && !aiUsageLoading && (
                        <div className="text-center py-20">
                            <Brain size={48} className="mx-auto mb-4 text-slate-600" />
                            <p className="text-slate-400 mb-4">Cliquez pour charger les statistiques IA</p>
                            <Button variant="primary" size="lg" onClick={loadAiUsage} className="uppercase tracking-widest">
                                Charger
                            </Button>
                        </div>
                    )}
                    {aiUsageLoading && (
                        <div className="text-center py-20 text-slate-500">Chargement...</div>
                    )}
                    {aiUsageStats && !aiUsageLoading && (() => {
                        const s = aiUsageStats;
                        return (
                            <>
                                {/* KPIs */}
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <KpiCard label="Appels totaux" value={s.total_calls.toLocaleString('fr-FR')} icon={Activity} tone="bg-blue-500" hint="Période sélectionnée" />
                                    <KpiCard label="Coût estimé ($)" value={`$${s.total_cost_usd.toFixed(2)}`} icon={Wallet} tone="bg-amber-500" hint="Période sélectionnée" />
                                    <KpiCard label="Taux d'échec" value={`${s.failure_rate}%`} icon={AlertTriangle} tone={s.failure_rate > 10 ? 'bg-red-500' : 'bg-emerald-500'} hint="Période sélectionnée" />
                                    <KpiCard label="Latence moyenne" value={`${Math.round(s.avg_latency_ms)}ms`} icon={Clock} tone="bg-purple-500" hint="Période sélectionnée" />
                                </div>

                                {/* Daily chart (simple bar representation) */}
                                <div className="glass-card p-6">
                                    <h4 className="text-sm font-black text-white uppercase tracking-widest mb-4">Usage quotidien (30j)</h4>
                                    <div className="flex items-end gap-1 h-32">
                                        {(s.daily || []).slice(-30).map((d: any, i: number) => {
                                            const maxCalls = Math.max(...(s.daily || []).map((dd: any) => dd.calls), 1);
                                            const h = Math.max((d.calls / maxCalls) * 100, 2);
                                            return (
                                                <div key={i} className="flex-1 group relative">
                                                    <div
                                                        className="w-full rounded-t bg-primary/60 hover:bg-primary transition-all"
                                                        style={{ height: `${h}%` }}
                                                        title={`${d.date}: ${d.calls} appels, $${d.cost_usd.toFixed(3)}`}
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <div className="flex justify-between mt-2 text-[10px] text-slate-500">
                                        <span>{s.daily?.[0]?.date || ''}</span>
                                        <span>{s.daily?.[s.daily.length - 1]?.date || ''}</span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                    {/* By feature */}
                                    <div className="glass-card overflow-hidden">
                                        <div className="p-5 border-b border-white/5 bg-white/5">
                                            <div className="flex items-center gap-3">
                                                <Brain size={18} className="text-purple-400" />
                                                <h4 className="text-sm font-black text-white uppercase tracking-widest">Par feature</h4>
                                            </div>
                                        </div>
                                        <div className="divide-y divide-white/5 max-h-[400px] overflow-y-auto custom-scrollbar">
                                            {(s.by_feature || []).map((f: any) => (
                                                <div key={f.feature} className="p-4 flex items-center justify-between gap-3">
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-bold text-white truncate">{f.label}</p>
                                                        <p className="text-[10px] text-slate-500 uppercase tracking-widest">{f.kind} · {f.feature}</p>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <p className="text-sm font-black text-white">{f.calls}</p>
                                                        <p className="text-[10px] text-slate-500">${f.cost_usd.toFixed(3)}</p>
                                                    </div>
                                                    {f.failures > 0 && (
                                                        <span className="text-[10px] font-black text-red-400 bg-red-500/10 px-2 py-0.5 rounded-full">{f.failures} err</span>
                                                    )}
                                                </div>
                                            ))}
                                            {(s.by_feature || []).length === 0 && (
                                                <div className="p-8 text-center text-slate-600 text-sm">Aucune donnée</div>
                                            )}
                                        </div>
                                    </div>

                                    {/* By plan */}
                                    <div className="space-y-6">
                                        <div className="glass-card overflow-hidden">
                                            <div className="p-5 border-b border-white/5 bg-white/5">
                                                <div className="flex items-center gap-3">
                                                    <Crown size={18} className="text-amber-400" />
                                                    <h4 className="text-sm font-black text-white uppercase tracking-widest">Par plan</h4>
                                                </div>
                                            </div>
                                            <div className="divide-y divide-white/5">
                                                {(s.by_plan || []).map((p: any) => (
                                                    <div key={p.plan} className="p-4 flex items-center justify-between">
                                                        <span className="text-sm font-bold text-white capitalize">{p.plan}</span>
                                                        <div className="text-right">
                                                            <p className="text-sm font-black text-white">{p.calls} appels</p>
                                                            <p className="text-[10px] text-slate-500">${p.cost_usd.toFixed(3)}</p>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Quota blocked */}
                                        {(s.quota_blocked || []).length > 0 && (
                                            <div className="glass-card overflow-hidden">
                                                <div className="p-5 border-b border-white/5 bg-red-500/5">
                                                    <div className="flex items-center gap-3">
                                                        <AlertCircle size={18} className="text-red-400" />
                                                        <h4 className="text-sm font-black text-white uppercase tracking-widest">Quotas bloques</h4>
                                                    </div>
                                                </div>
                                                <div className="divide-y divide-white/5">
                                                    {(s.quota_blocked || []).map((q: any, i: number) => (
                                                        <div key={i} className="p-4 flex items-center justify-between">
                                                            <div>
                                                                <p className="text-sm font-bold text-white">{q.feature}</p>
                                                                <p className="text-[10px] text-slate-500 uppercase">{q.plan}</p>
                                                            </div>
                                                            <span className="text-sm font-black text-red-400">{q.count}x</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Top accounts */}
                                <div className="glass-card overflow-hidden">
                                    <div className="p-5 border-b border-white/5 bg-white/5">
                                        <div className="flex items-center gap-3">
                                            <TrendingUp size={18} className="text-emerald-400" />
                                            <h4 className="text-sm font-black text-white uppercase tracking-widest">Top comptes consommateurs</h4>
                                        </div>
                                    </div>
                                    <div className="divide-y divide-white/5 max-h-[300px] overflow-y-auto custom-scrollbar">
                                        {(s.top_accounts || []).map((a: any, i: number) => (
                                            <div key={a.owner_id} className="p-4 flex items-center gap-4">
                                                <span className="text-xs font-black text-slate-500 w-6 text-right">#{i + 1}</span>
                                                <p className="text-sm font-bold text-white flex-1 truncate">{a.owner_id}</p>
                                                <div className="text-right shrink-0">
                                                    <p className="text-sm font-black text-white">{a.calls} appels</p>
                                                    <p className="text-[10px] text-slate-500">${a.cost_usd.toFixed(3)}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Feature registry */}
                                <div className="glass-card overflow-hidden">
                                    <div className="p-5 border-b border-white/5 bg-white/5">
                                        <div className="flex items-center gap-3">
                                            <Zap size={18} className="text-sky-400" />
                                            <h4 className="text-sm font-black text-white uppercase tracking-widest">Registre des features IA</h4>
                                        </div>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="text-left text-[10px] text-slate-500 uppercase tracking-widest border-b border-white/5">
                                                    <th className="p-4">Feature</th>
                                                    <th className="p-4">Type</th>
                                                    <th className="p-4">Période</th>
                                                    <th className="p-4">Plan min</th>
                                                    <th className="p-4">Starter</th>
                                                    <th className="p-4">Pro</th>
                                                    <th className="p-4">Enterprise</th>
                                                    <th className="p-4">Cache</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-white/5">
                                                {Object.entries(s.feature_registry || {}).map(([key, f]: [string, any]) => (
                                                    <tr key={key} className="hover:bg-white/5 transition-all">
                                                        <td className="p-4">
                                                            <p className="font-bold text-white">{f.label}</p>
                                                            <p className="text-[10px] text-slate-500">{key}</p>
                                                        </td>
                                                        <td className="p-4">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${f.kind === 'algo' ? 'bg-emerald-500/10 text-emerald-400' : f.kind === 'hybrid' ? 'bg-amber-500/10 text-amber-400' : 'bg-purple-500/10 text-purple-400'}`}>
                                                                {f.kind}
                                                            </span>
                                                        </td>
                                                        <td className="p-4 text-slate-400">{f.period}</td>
                                                        <td className="p-4 text-slate-400">{f.min_plan || 'starter'}</td>
                                                        <td className="p-4 text-slate-300">{f.limits.starter ?? '-'}</td>
                                                        <td className="p-4 text-slate-300">{f.limits.pro ?? '-'}</td>
                                                        <td className="p-4 text-slate-300">{f.limits.enterprise ?? '-'}</td>
                                                        <td className="p-4 text-slate-400">{f.cache_ttl_s ? `${Math.round(f.cache_ttl_s / 3600)}h` : '-'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </>
                        );
                    })()}
                </div>
            )}

            {/* -- MRR -- */}
            {activeSection === 'mrr' && (
                <div className="space-y-6">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                        <h3 className="text-lg font-black text-white uppercase tracking-widest">MRR — Revenus mensuels</h3>
                        <Button variant="primary" size="md" onClick={loadMrr} disabled={mrrLoading} className="uppercase tracking-widest">
                            {mrrLoading ? 'Chargement...' : 'Actualiser'}
                        </Button>
                    </div>

                    {mrrLoading && <div className="text-center py-20 text-slate-500 text-sm">Chargement...</div>}

                    {!mrrLoading && !mrrStats && (
                        <EmptyState
                            icon={TrendingUp}
                            title="Données non chargées"
                            action={<Button variant="primary" size="lg" onClick={loadMrr} className="uppercase tracking-widest">Charger le MRR</Button>}
                        />
                    )}

                    {mrrStats && !mrrLoading && (() => {
                        const plans = ['starter', 'pro', 'enterprise'];
                        const planColors: Record<string, string> = { starter: 'text-emerald-400', pro: 'text-blue-400', enterprise: 'text-purple-400' };
                        const planBg: Record<string, string> = { starter: 'bg-emerald-500', pro: 'bg-blue-500', enterprise: 'bg-purple-500' };

                        // Current MRR cards
                        const currentMrr = mrrStats.current_mrr_by_plan || {};
                        const totalMrrXof = plans.reduce((sum: number, p: string) => sum + (currentMrr[p]?.XOF || currentMrr[p]?.FCFA || 0), 0);
                        const totalMrrEur = plans.reduce((sum: number, p: string) => sum + (currentMrr[p]?.EUR || 0), 0);

                        // Monthly bar chart data
                        const monthly: any[] = mrrStats.monthly || [];
                        const maxTotal = Math.max(...monthly.map((m: any) => {
                            const t = m.total || {};
                            return (t.XOF || t.FCFA || 0) + (t.EUR || 0) * 655;
                        }), 1);

                        return (
                            <>
                                <p className="text-xs text-slate-500">
                                    Estimation du revenu mensuel récurrent : {mrrStats.paying_accounts ?? 0} {(mrrStats.paying_accounts ?? 0) > 1 ? 'abonnements payants en cours' : 'abonnement payant en cours'}, valorisés au prix de leur plan. Les essais gratuits, les comptes de démonstration, les comptes de l'équipe et les abonnements échus ne sont pas comptés.
                                </p>
                                {/* Current MRR summary */}
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <div className="glass-card p-5">
                                        <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">MRR Total (XOF)</div>
                                        <div className="text-2xl font-black text-white">{totalMrrXof.toLocaleString('fr-FR')} F</div>
                                    </div>
                                    <div className="glass-card p-5">
                                        <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">MRR Total (EUR)</div>
                                        <div className="text-2xl font-black text-white">{totalMrrEur.toFixed(0)} €</div>
                                    </div>
                                    {plans.map(plan => {
                                        const data = currentMrr[plan] || {};
                                        const xof = data.XOF || data.FCFA || 0;
                                        const eur = data.EUR || 0;
                                        return (
                                            <div key={plan} className="glass-card p-5">
                                                <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">{plan}</div>
                                                <div className={`text-xl font-black ${planColors[plan]}`}>
                                                    {xof > 0 ? `${xof.toLocaleString('fr-FR')} F` : eur > 0 ? `${eur.toFixed(0)} €` : '—'}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Monthly bar chart */}
                                {monthly.length === 0 && (
                                    <div className="glass-card p-6 text-sm text-slate-500">Aucun paiement d'abonnement enregistré sur les 12 derniers mois.</div>
                                )}

                                {monthly.length > 0 && (
                                    <div className="glass-card p-6">
                                        <h4 className="text-sm font-black text-white uppercase tracking-widest mb-6">Paiements mensuels (12 mois)</h4>
                                        <div className="flex items-end gap-2 h-40">
                                            {monthly.map((m: any, i: number) => {
                                                const t = m.total || {};
                                                const val = (t.XOF || t.FCFA || 0) + (t.EUR || 0) * 655;
                                                const h = Math.max((val / maxTotal) * 100, val > 0 ? 4 : 0);
                                                return (
                                                    <div key={i} className="flex-1 flex flex-col items-center gap-1 group">
                                                        <div className="w-full relative" style={{ height: '128px' }}>
                                                            <div
                                                                className="absolute bottom-0 w-full rounded-t bg-primary/60 hover:bg-primary transition-all"
                                                                style={{ height: `${h}%` }}
                                                                title={`${m.month}: ${val.toLocaleString('fr-FR')} (équiv. XOF)`}
                                                            />
                                                        </div>
                                                        <span className="text-[9px] text-slate-600 rotate-45 origin-left whitespace-nowrap">{m.month?.slice(5)}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* By plan breakdown table */}
                                {monthly.length > 0 && (
                                    <div className="glass-card overflow-hidden">
                                        <div className="p-5 border-b border-white/5 bg-white/5">
                                            <h4 className="text-sm font-black text-white uppercase tracking-widest">Détail par plan</h4>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="text-left text-[10px] text-slate-500 uppercase tracking-widest border-b border-white/5">
                                                        <th className="p-4">Mois</th>
                                                        {plans.map(p => <th key={p} className={`p-4 ${planColors[p]}`}>{p}</th>)}
                                                        <th className="p-4 text-white">Total</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-white/5">
                                                    {[...monthly].reverse().slice(0, 12).map((m: any) => {
                                                        const byPlan = m.by_plan || {};
                                                        const t = m.total || {};
                                                        const total = Object.values(t as Record<string, number>).reduce((s: number, v) => s + (v as number), 0);
                                                        return (
                                                            <tr key={m.month} className="hover:bg-white/5 transition-all">
                                                                <td className="p-4 text-slate-300 font-mono text-xs">{m.month}</td>
                                                                {plans.map(p => {
                                                                    const pData = byPlan[p] || {};
                                                                    const val = Object.values(pData as Record<string, number>).reduce((s: number, v) => s + (v as number), 0);
                                                                    return <td key={p} className={`p-4 font-semibold ${val > 0 ? planColors[p] : 'text-slate-600'}`}>{val > 0 ? val.toLocaleString('fr-FR') : '—'}</td>;
                                                                })}
                                                                <td className="p-4 font-black text-white">{total > 0 ? total.toLocaleString('fr-FR') : '—'}</td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </>
                        );
                    })()}
                </div>
            )}

            {/* -- RETENTION -- */}
            {activeSection === 'retention' && (
                <div className="space-y-6">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                        <h3 className="text-lg font-black text-white uppercase tracking-widest">Rétention & Croissance</h3>
                        <Button variant="primary" size="md" onClick={loadRetention} disabled={retentionLoading} className="uppercase tracking-widest">
                            {retentionLoading ? 'Chargement...' : 'Actualiser'}
                        </Button>
                    </div>

                    {retentionLoading && <div className="text-center py-20 text-slate-500 text-sm">Chargement...</div>}

                    {!retentionLoading && !retentionStats && (
                        <EmptyState
                            icon={Users}
                            title="Données non chargées"
                            action={<Button variant="primary" size="lg" onClick={loadRetention} className="uppercase tracking-widest">Charger</Button>}
                        />
                    )}

                    {retentionStats && !retentionLoading && (() => {
                        const monthly: any[] = retentionStats.monthly || [];
                        const maxSignups = Math.max(...monthly.map((m: any) => m.signups || 0), 1);
                        const totalSignups = monthly.reduce((s: number, m: any) => s + (m.signups || 0), 0);
                        const totalChurns = monthly.reduce((s: number, m: any) => s + (m.churns || 0), 0);
                        const netGrowth = totalSignups - totalChurns;

                        return (
                            <>
                                {/* KPIs */}
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <KpiCard label="Actifs aujourd'hui" value={retentionStats.total_active_today || 0} icon={Users} tone="bg-primary" hint="Shopkeepers actifs" />
                                    <KpiCard label="Nouveaux (12 mois)" value={totalSignups} icon={TrendingUp} tone="bg-emerald-500" hint="Inscriptions" />
                                    <KpiCard label="Churns (12 mois)" value={totalChurns} icon={AlertTriangle} tone="bg-rose-500" hint="Expirations / annulations" />
                                    <KpiCard label="Croissance nette" value={netGrowth >= 0 ? `+${netGrowth}` : String(netGrowth)} icon={Activity} tone={netGrowth >= 0 ? 'bg-emerald-500' : 'bg-rose-500'} hint="Signups - Churns" />
                                </div>

                                {/* Bar chart signups vs churns */}
                                <div className="glass-card p-6">
                                    <div className="flex items-center gap-6 mb-4">
                                        <h4 className="text-sm font-black text-white uppercase tracking-widest flex-1">Signups vs Churns par mois</h4>
                                        <div className="flex items-center gap-4 text-xs">
                                            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" />Signups</span>
                                            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-rose-500 inline-block" />Churns</span>
                                        </div>
                                    </div>
                                    <div className="flex items-end gap-1.5 h-40">
                                        {monthly.map((m: any, i: number) => {
                                            const signupH = Math.max(((m.signups || 0) / maxSignups) * 100, m.signups > 0 ? 4 : 0);
                                            const churnH = Math.max(((m.churns || 0) / maxSignups) * 100, m.churns > 0 ? 4 : 0);
                                            return (
                                                <div key={i} className="flex-1 flex flex-col items-center gap-0.5">
                                                    <div className="w-full flex gap-0.5" style={{ height: '128px', alignItems: 'flex-end' }}>
                                                        <div className="flex-1 rounded-t bg-emerald-500/60 hover:bg-emerald-500 transition-all" style={{ height: `${signupH}%` }} title={`${m.month} — ${m.signups} signups`} />
                                                        <div className="flex-1 rounded-t bg-rose-500/60 hover:bg-rose-500 transition-all" style={{ height: `${churnH}%` }} title={`${m.month} — ${m.churns} churns`} />
                                                    </div>
                                                    <span className="text-[9px] text-slate-600 rotate-45 origin-left whitespace-nowrap">{m.month?.slice(5)}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Table */}
                                <div className="glass-card overflow-hidden">
                                    <div className="p-5 border-b border-white/5 bg-white/5">
                                        <h4 className="text-sm font-black text-white uppercase tracking-widest">Détail mensuel</h4>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="text-left text-[10px] text-slate-500 uppercase tracking-widest border-b border-white/5">
                                                    <th className="p-4">Mois</th>
                                                    <th className="p-4 text-emerald-400">Signups</th>
                                                    <th className="p-4 text-rose-400">Churns</th>
                                                    <th className="p-4 text-white">Net</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-white/5">
                                                {[...monthly].reverse().map((m: any) => (
                                                    <tr key={m.month} className="hover:bg-white/5 transition-all">
                                                        <td className="p-4 text-slate-300 font-mono text-xs">{m.month}</td>
                                                        <td className="p-4 font-bold text-emerald-400">{m.signups > 0 ? `+${m.signups}` : '—'}</td>
                                                        <td className="p-4 font-bold text-rose-400">{m.churns > 0 ? `-${m.churns}` : '—'}</td>
                                                        <td className={`p-4 font-black ${(m.net || 0) > 0 ? 'text-emerald-400' : (m.net || 0) < 0 ? 'text-rose-400' : 'text-slate-600'}`}>
                                                            {(m.net || 0) > 0 ? `+${m.net}` : (m.net || 0) < 0 ? String(m.net) : '0'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </>
                        );
                    })()}
                </div>
            )}

            {/* -- CATALOG ADOPTION -- */}

            {/* -- MONITORING -- */}
            {activeSection === 'monitoring' && (
                <div className="space-y-6">
                    <AdminAiHealthCard showToast={showToast} />
                    <div className="flex items-center justify-between flex-wrap gap-3">
                        <h3 className="text-lg font-black text-white uppercase tracking-widest">Monitoring & Santé API</h3>
                        <div className="flex items-center gap-3">
                            <select
                                value={apiHealthDays}
                                onChange={e => { const d = Number(e.target.value); setApiHealthDays(d); loadApiHealth(d); }}
                                className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none"
                            >
                                {[1, 7, 14, 30].map(d => <option key={d} value={d}>{d}j</option>)}
                            </select>
                            <Button variant="primary" size="md" onClick={() => loadApiHealth()} disabled={apiHealthLoading} className="text-sm uppercase tracking-widest">
                                {apiHealthLoading ? '...' : 'Actualiser'}
                            </Button>
                        </div>
                    </div>

                    {apiHealthLoading && <div className="text-center py-20 text-slate-500 text-sm">Chargement...</div>}

                    {!apiHealthLoading && !apiHealth && (
                        <EmptyState
                            icon={BarChart2}
                            title="Données non chargées"
                            action={<Button variant="primary" size="lg" onClick={() => loadApiHealth()} className="uppercase tracking-widest">Charger</Button>}
                        />
                    )}

                    {apiHealth && !apiHealthLoading && (() => {
                        const daily = apiHealth.daily_activity || [];
                        const maxDaily = Math.max(...daily.map((d: any) => d.count), 1);
                        return (
                            <>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                    <KpiCard label={`Événements (${apiHealthDays}j)`} value={(apiHealth.total_events || 0).toLocaleString('fr-FR')} icon={Activity} tone="bg-primary" hint="Activité totale" />
                                    <KpiCard label="Modules actifs" value={apiHealth.by_module?.length || 0} icon={BarChart2} tone="bg-blue-500" hint="Sources d'activité" />
                                    <KpiCard label="Endpoints IA tracés" value={apiHealth.ai_latency?.length || 0} icon={Zap} tone="bg-violet-500" hint="Avec latence mesurée" />
                                </div>

                                {/* Daily activity bar chart */}
                                {daily.length > 0 && (
                                    <div className="glass-card p-6">
                                        <h4 className="text-sm font-black text-white uppercase tracking-widest mb-4">Activité quotidienne</h4>
                                        <div className="flex items-end gap-1.5 h-32">
                                            {daily.map((d: any, i: number) => {
                                                const h = Math.max((d.count / maxDaily) * 100, d.count > 0 ? 4 : 0);
                                                return (
                                                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                                                        <div className="w-full relative" style={{ height: '112px' }}>
                                                            <div className="absolute bottom-0 w-full rounded-t bg-primary/60 hover:bg-primary transition-all" style={{ height: `${h}%` }} title={`${d.date}: ${d.count} événements`} />
                                                        </div>
                                                        <span className="text-[9px] text-slate-600 rotate-45 origin-left whitespace-nowrap">{d.date?.slice(5)}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                    {/* By module */}
                                    <div className="glass-card overflow-hidden">
                                        <div className="p-5 border-b border-white/5 bg-white/5">
                                            <h4 className="text-sm font-black text-white uppercase tracking-widest">Activité par module</h4>
                                        </div>
                                        <div className="divide-y divide-white/5 max-h-[350px] overflow-y-auto custom-scrollbar">
                                            {(apiHealth.by_module || []).map((m: any, i: number) => {
                                                const pct = apiHealth.total_events > 0 ? (m.count / apiHealth.total_events) * 100 : 0;
                                                return (
                                                    <div key={i} className="px-5 py-3 flex items-center gap-3">
                                                        <span className="shrink-0 w-24 text-xs font-bold text-slate-300 truncate">{m.module}</span>
                                                        <div className="flex-1 h-2 bg-white/5 rounded-full overflow-hidden">
                                                            <div className="h-full bg-blue-500/60 rounded-full" style={{ width: `${pct}%` }} />
                                                        </div>
                                                        <span className="shrink-0 text-sm font-black text-white w-16 text-right">{m.count.toLocaleString('fr-FR')}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* AI latency */}
                                    <div className="glass-card overflow-hidden">
                                        <div className="p-5 border-b border-white/5 bg-white/5">
                                            <h4 className="text-sm font-black text-white uppercase tracking-widest">Latence endpoints IA</h4>
                                        </div>
                                        {(apiHealth.ai_latency || []).length === 0 ? (
                                            <div className="p-8 text-center text-slate-600 text-xs uppercase tracking-widest">Aucune donnée IA</div>
                                        ) : (
                                            <div className="divide-y divide-white/5 max-h-[350px] overflow-y-auto custom-scrollbar">
                                                {(apiHealth.ai_latency || []).map((a: any, i: number) => (
                                                    <div key={i} className="px-5 py-3 flex items-center gap-3">
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-white truncate">{a.feature}</p>
                                                            <p className="text-[10px] text-slate-500">{a.calls} appels · max {a.max_latency_ms}ms</p>
                                                        </div>
                                                        <div className="text-right shrink-0">
                                                            <span className={`text-sm font-black ${a.avg_latency_ms > 3000 ? 'text-rose-400' : a.avg_latency_ms > 1500 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                                                {a.avg_latency_ms}ms
                                                            </span>
                                                            {a.error_rate > 0 && (
                                                                <p className="text-[10px] text-rose-400">{a.error_rate}% err</p>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </>
                        );
                    })()}
                </div>
            )}

            {/* -- ANOMALIES -- */}
            {activeSection === 'anomalies' && (
                <div className="space-y-6">
                    <div className="flex items-center justify-between">
                        <h3 className="text-lg font-black text-white uppercase tracking-widest">Détection d'anomalies</h3>
                        <span className={`px-3 py-1 rounded-full text-xs font-black ${anomalies.length > 0 ? 'bg-rose-500/10 border border-rose-500/20 text-rose-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'}`}>
                            {anomalies.length} compte{anomalies.length !== 1 ? 's' : ''} signalé{anomalies.length !== 1 ? 's' : ''}
                        </span>
                    </div>

                    {users.length === 0 && (
                        <div className="glass-card p-12 text-center text-slate-500 text-sm">
                            Chargez d'abord les utilisateurs (onglet Utilisateurs) pour détecter les anomalies.
                        </div>
                    )}

                    {users.length > 0 && anomalies.length === 0 && (
                        <div className="glass-card p-16 text-center">
                            <CheckCircle2 size={48} className="mx-auto mb-4 text-emerald-500" />
                            <p className="text-emerald-400 font-black uppercase tracking-widest text-sm">Aucune anomalie détectée</p>
                            <p className="text-slate-500 text-xs mt-2">Tous les comptes semblent normaux.</p>
                        </div>
                    )}

                    {anomalies.length > 0 && (
                        <>
                            {/* Summary by issue type */}
                            {(() => {
                                const counts: Record<string, number> = {};
                                anomalies.forEach(a => a.issues.forEach(issue => { counts[issue] = (counts[issue] || 0) + 1; }));
                                return (
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                        {Object.entries(counts).map(([issue, count]) => (
                                            <div key={issue} className="glass-card p-4 flex items-center gap-3">
                                                <AlertTriangle size={16} className="text-rose-400 shrink-0" />
                                                <div className="min-w-0">
                                                    <div className="text-xs text-slate-400 truncate">{issue}</div>
                                                    <div className="text-xl font-black text-rose-300">{count}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                );
                            })()}

                            <div className="glass-card overflow-hidden">
                                <div className="divide-y divide-white/5">
                                    {anomalies.map(({ user: u, issues }) => (
                                        <div
                                            key={u.user_id}
                                            className="flex items-start gap-4 px-5 py-4 hover:bg-white/5 transition-all cursor-pointer"
                                            onClick={() => void openUserDetail(u)}
                                        >
                                            <div className="w-9 h-9 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-300 font-black shrink-0 text-sm">
                                                {(u.name || '?').charAt(0).toUpperCase()}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-sm font-bold text-white">{u.name || '—'}</span>
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${PLAN_COLORS[u.plan] || PLAN_COLORS.starter}`}>{u.plan || 'starter'}</span>
                                                </div>
                                                <div className="text-xs text-slate-500 truncate">{u.email}</div>
                                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                    {issues.map(issue => (
                                                        <span key={issue} className="px-2 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[10px] font-black">
                                                            {issue}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <div className="text-[10px] text-slate-500">{u.country_code || '—'}</div>
                                                <div className="text-[10px] text-slate-600 mt-1">{formatAdminDate(u.created_at)}</div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* -- ACTIVITY LOGS -- */}
            {activeSection === 'logs' && (
                <div className="space-y-6">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                        <h3 className="text-lg font-black text-white uppercase tracking-widest">Journal d'activité global</h3>
                        <div className="flex items-center gap-3 flex-wrap">
                            <select
                                value={logsModule}
                                onChange={e => { setLogsModule(e.target.value); }}
                                className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-primary/50"
                            >
                                <option value="">Tous les modules</option>
                                {['products', 'sales', 'expenses', 'clients', 'suppliers', 'orders', 'inventory', 'ai', 'auth', 'subscriptions', 'stores', 'staff'].map(m => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </select>
                            <Button variant="primary" size="md"
                                onClick={loadLogs}
                                disabled={logsLoading}
                                className="uppercase tracking-widest"
                            >
                                {logsLoading ? 'Chargement...' : 'Appliquer'}
                            </Button>
                        </div>
                    </div>

                    {logsLoading && (
                        <div className="text-center py-20 text-slate-500 text-sm">Chargement des logs...</div>
                    )}

                    {!logsLoading && logs.length === 0 && (
                        <div className="glass-card p-20 text-center">
                            <Activity size={48} className="mx-auto mb-4 text-slate-600" />
                            <p className="text-slate-500 text-sm uppercase tracking-widest font-black">Aucune activité trouvée</p>
                            <Button variant="primary" size="lg" onClick={loadLogs} className="mt-6 uppercase tracking-widest">
                                Charger les logs
                            </Button>
                        </div>
                    )}

                    {!logsLoading && logs.length > 0 && (
                        <div className="glass-card overflow-hidden">
                            <div className="p-4 border-b border-white/5 bg-white/5 flex items-center justify-between">
                                <span className="text-xs font-black text-slate-400 uppercase tracking-widest">{logs.length} entrées</span>
                                <span className="text-[10px] text-slate-600">Triées par date décroissante</span>
                            </div>
                            <div className="divide-y divide-white/5 max-h-[700px] overflow-y-auto custom-scrollbar">
                                {logs.map((log: any, i: number) => {
                                    const moduleColors: Record<string, string> = {
                                        products: 'text-blue-400 bg-blue-500/10',
                                        sales: 'text-emerald-400 bg-emerald-500/10',
                                        expenses: 'text-rose-400 bg-rose-500/10',
                                        clients: 'text-purple-400 bg-purple-500/10',
                                        suppliers: 'text-amber-400 bg-amber-500/10',
                                        orders: 'text-sky-400 bg-sky-500/10',
                                        inventory: 'text-teal-400 bg-teal-500/10',
                                        ai: 'text-violet-400 bg-violet-500/10',
                                        auth: 'text-slate-400 bg-slate-500/10',
                                        subscriptions: 'text-yellow-400 bg-yellow-500/10',
                                        stores: 'text-indigo-400 bg-indigo-500/10',
                                        staff: 'text-pink-400 bg-pink-500/10',
                                    };
                                    const colorClass = moduleColors[log.module] || 'text-slate-400 bg-slate-500/10';
                                    return (
                                        <div key={i} className="px-5 py-3 flex items-start gap-4 hover:bg-white/5 transition-all">
                                            <span className={`mt-0.5 shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest ${colorClass}`}>
                                                {log.module || '—'}
                                            </span>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm text-white font-semibold truncate">{log.action || log.event || '—'}</p>
                                                {(log.user_name || log.user_email) && (
                                                    <p className="text-[11px] text-slate-300 truncate">{getAdminUserLabel(log)}</p>
                                                )}
                                                {(log.user_name || log.user_email || log.user_id) && (
                                                    <p className="text-[10px] text-slate-500 truncate">{getAdminUserSubLabel(log)}</p>
                                                )}
                                                {log.details && (
                                                    <p className="text-[10px] text-slate-600 truncate mt-0.5">{typeof log.details === 'string' ? log.details : JSON.stringify(log.details)}</p>
                                                )}
                                            </div>
                                            <span className="shrink-0 text-[10px] text-slate-500 whitespace-nowrap">
                                                {formatAdminDate(log.created_at || log.timestamp)}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {activeSection === 'academy' && <AdminAcademyPanel />}
        </div>
    );
}
